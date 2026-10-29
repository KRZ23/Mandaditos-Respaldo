import { createHash, randomBytes } from 'crypto'
import bcrypt from 'bcrypt'
import { queryOne, withTransaction } from '../db'

// ============================================================
// MANDADITOS SAC - Recuperación de contraseña (ciclo 31)
// ============================================================

/** 30 minutos de vida para un token de recuperación. */
const RESET_TTL_MS = 30 * 60 * 1000

/**
 * 72 horas para una invitación de repartidor (ciclo 85).
 *
 * Los 30 minutos del reset sirven para quien lo pidió y está mirando el
 * correo. Una invitación la manda otra persona, muchas veces por WhatsApp, y se
 * abre cuando se abre.
 */
export const INVITE_TTL_MS = 72 * 60 * 60 * 1000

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
export async function createResetToken(
  userId: string,
  ttlMs: number = RESET_TTL_MS,
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateResetToken()
  const tokenHash = hashToken(token)
  const expiresAt = new Date(Date.now() + ttlMs)

  await withTransaction(async (client) => {
    await client.query('DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL', [userId])
    await client.query(
      `INSERT INTO password_resets (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [userId, tokenHash, expiresAt],
    )
  })

  return { token, expiresAt }
}

/** Lo que la página de `/activar-cuenta` necesita saber de un enlace vivo. */
export interface EnlaceVigente {
  email: string
  firstName: string
  /** Cuenta creada por el panel que todavía no tiene contraseña propia. */
  invitacionPendiente: boolean
}

/**
 * Mira un token SIN gastarlo (ciclo 85).
 *
 * Es lo que sirve el GET de la página: WhatsApp y los clientes de correo piden
 * la URL para armar la vista previa, y si mirarlo lo consumiera, el enlace
 * llegaría muerto a la persona. Devuelve `null` si no existe, se usó o venció.
 */
export async function buscarEnlaceVigente(token: string): Promise<EnlaceVigente | null> {
  const row = await queryOne<{
    email: string
    first_name: string
    invited_at: Date | null
    activated_at: Date | null
    expires_at: Date
    used_at: Date | null
  }>(
    `SELECT u.email, u.first_name, u.invited_at, u.activated_at, r.expires_at, r.used_at
       FROM password_resets r
       JOIN users u ON u.id = r.user_id
      WHERE r.token_hash = $1 AND u.deleted_at IS NULL`,
    [hashToken(token)],
  )
  if (!row || row.used_at || new Date(row.expires_at).getTime() < Date.now()) return null
  return {
    email: row.email,
    firstName: row.first_name,
    invitacionPendiente: row.invited_at !== null && row.activated_at === null,
  }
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
    //
    // Ciclo 85: y una invitación pendiente queda activada. Cuenta por cualquier
    // vía —el enlace de la invitación, "olvidé mi contraseña" o la pantalla de
    // la app—: las tres prueban que la persona llegó al enlace. Desde ese
    // momento el panel ya no puede pedirle uno nuevo.
    const updated = await client.query(
      `UPDATE users
         SET password_hash = $2, token_version = token_version + 1,
             email_verified_at = CASE
               WHEN email_verification_required AND email_verified_at IS NULL THEN now()
               ELSE email_verified_at END,
             activated_at = CASE
               WHEN invited_at IS NOT NULL AND activated_at IS NULL THEN now()
               ELSE activated_at END
       WHERE id = $1 AND deleted_at IS NULL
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
