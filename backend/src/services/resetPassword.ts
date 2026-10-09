import { createHash, randomBytes } from 'crypto'
import bcrypt from 'bcryptjs'
import { withTransaction } from '../db'

// ============================================================
// MANDADITOS SAC - Recuperación de contraseña (ciclo 31)
// ============================================================

/** 30 minutos de vida para un token de recuperación. */
const RESET_TTL_MS = 30 * 60 * 1000

/** Mismo coste que el registro: un token robado no vuelve a contraseñas débiles. */
const SALT_ROUNDS = 12

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/** El token es 32 bytes aleatorios en hex: no hay espacio para adivinarlo. */
export function generateResetToken(): string {
  return randomBytes(32).toString('hex')
}

interface ResetRow {
  id: string
  user_id: string
  expires_at: Date
  used_at: Date | null
}

/**
 * Guarda un token sin consumir y devuelve el token en claro (el único momento
 * en que existe: va al correo y no se persiste).
 *
 * Se descartan tokens anteriores del mismo usuario: pedir dos veces deja vivo
 * solo el último. Menos tokens huérfanos y menos vías para confundir.
 */
export async function createResetToken(userId: string): Promise<string> {
  const token = generateResetToken()
  const tokenHash = hashToken(token)

  await withTransaction(async (client) => {
    await client.query('DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL', [userId])
    await client.query(
      `INSERT INTO password_resets (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [userId, tokenHash, new Date(Date.now() + RESET_TTL_MS)],
    )
  })

  return token
}

export class InvalidResetTokenError extends Error {}

/**
 * Cambia la contraseña si el token es válido, y de paso invalida los JWT viejos.
 *
 * Todo en una transacción: si falla una pieza, ni la contraseña cambia ni el
 * token se gasta. Devuelve el id del usuario que resetea.
 */
export async function resetPassword(token: string, newPassword: string): Promise<string> {
  const tokenHash = hashToken(token)

  return withTransaction(async (client) => {
    const row = await client.query<ResetRow>(
      `SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token_hash = $1`,
      [tokenHash],
    )
    const reset = row.rows[0]

    if (!reset || reset.used_at || new Date(reset.expires_at).getTime() < Date.now()) {
      throw new InvalidResetTokenError()
    }

    const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS)
    // Ciclo 76: completar un reset demuestra el buzón —el enlace llegó ahí—,
    // así que una cuenta sin verificar queda verificada en la misma
    // transacción. Las exentas no se tocan.
    const updated = await client.query(
      `UPDATE users
         SET password_hash = $2, token_version = token_version + 1,
             email_verified_at = CASE
               WHEN email_verification_required AND email_verified_at IS NULL THEN now()
               ELSE email_verified_at END
       WHERE id = $1
       RETURNING id`,
      [reset.user_id, passwordHash],
    )
    if (!updated.rows[0]) throw new InvalidResetTokenError()

    // El token se gasta al final, condicionado a que nadie lo haya gastado ya:
    // dos resets concurrentes con el mismo token dejan el UPDATE del ganador y
    // el perdedor revierte su cambio de contraseña con el ROLLBACK.
    const spent = await client.query(
      'UPDATE password_resets SET used_at = now() WHERE id = $1 AND used_at IS NULL',
      [reset.id],
    )
    if (spent.rowCount !== 1) throw new InvalidResetTokenError()

    return reset.user_id
  })
}
