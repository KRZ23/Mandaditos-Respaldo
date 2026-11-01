import { randomBytes } from 'crypto'
import bcrypt from 'bcrypt'
import { queryOne, withTransaction } from '../db'
import { createResetToken, INVITE_TTL_MS } from './resetPassword'
import { enlacePanelComercio, sendMerchantInvitationEmail } from './correoInvitacion'

// ============================================================
// MANDADITOS SAC - Invitación del dueño de un comercio
// ============================================================
// El dueño de un comercio crea su propia contraseña con un enlace, como el
// repartidor del ciclo 85. El admin no la conoce nunca: la que escribía en la
// app llegaba alterada o mal tecleada, y el primer comercio dado de alta así
// ("HELADERIA ATREVIDO", 2026-10-30) recibió 401 en el panel.

/** Mismo coste que el registro y el reset. */
const SALT_ROUNDS = 12

/** Una contraseña que nadie conoce: la cuenta solo se abre con el enlace. */
export function hashInaccesible(): Promise<string> {
  return bcrypt.hash(randomBytes(32).toString('hex'), SALT_ROUNDS)
}

export interface InvitacionComercio {
  /** null sin `MERCHANT_PANEL_URL`: el correo lleva solo el código. */
  link: string | null
  code: string
  expiresAt: string
  emailSent: boolean
}

/**
 * Crea el enlace (72 h, un solo uso) y manda el correo de bienvenida.
 *
 * `createResetToken` borra los enlaces sin usar de la cuenta, así que uno
 * nuevo mata el anterior. El token es una credencial: va al correo y a la
 * respuesta del admin, nunca a la auditoría.
 */
export async function emitirInvitacionComercio(u: {
  id: string
  email: string
  first_name: string
  merchant_name: string
}): Promise<InvitacionComercio> {
  const { token, expiresAt } = await createResetToken(u.id, INVITE_TTL_MS)
  const emailSent = await sendMerchantInvitationEmail({
    to: u.email,
    firstName: u.first_name,
    merchantName: u.merchant_name,
    token,
    expiresAt,
  })
  return {
    link: enlacePanelComercio(token),
    code: token,
    expiresAt: expiresAt.toISOString(),
    emailSent,
  }
}

/**
 * Plan 90: el comercio se vinculó a una cuenta que solo entra con Google, y el
 * panel web pide contraseña. Se le manda el mismo correo de bienvenida para que
 * la cree.
 *
 * A diferencia de `emitirInvitacionComercio`, el enlace NO se devuelve: va solo
 * a su buzón. Es la cuenta de una persona que ya existía, y si el admin tuviera
 * el enlace podría ponerle contraseña y quedarse con ella.
 */
export async function pedirContrasenaPanel(u: {
  id: string
  email: string
  first_name: string
  merchant_name: string
}): Promise<{ emailSent: boolean }> {
  const { token, expiresAt } = await createResetToken(u.id, INVITE_TTL_MS)
  const emailSent = await sendMerchantInvitationEmail({
    to: u.email,
    firstName: u.first_name,
    merchantName: u.merchant_name,
    token,
    expiresAt,
  })
  return { emailSent }
}

export interface DuenoComercio {
  id: string
  email: string
  first_name: string
  merchant_name: string
  invited_at: Date | null
  activated_at: Date | null
}

/** El dueño (OWNER) de un comercio, si la cuenta sigue viva. */
export function buscarDuenoComercio(merchantId: string): Promise<DuenoComercio | null> {
  return queryOne<DuenoComercio>(
    `SELECT u.id, u.email, u.first_name, m.name AS merchant_name,
            u.invited_at, u.activated_at
       FROM merchants m
       JOIN merchant_users mu ON mu.merchant_id = m.id AND mu.merchant_role = 'OWNER'
       JOIN users u ON u.id = mu.user_id
      WHERE m.id = $1 AND u.role = 'MERCHANT' AND u.deleted_at IS NULL
      ORDER BY u.created_at
      LIMIT 1`,
    [merchantId],
  )
}

/**
 * Para cuentas creadas ANTES de que el alta mandara el enlace: la contraseña
 * que escribió el admin deja de valer y la cuenta pasa a "invitación
 * pendiente", así que el enlace es la única forma de entrar.
 *
 * Solo si el dueño no eligió ya su contraseña (`activated_at`): una vez
 * activa, la cuenta se recupera con "Olvidé mi contraseña", que va a su propio
 * correo. Sube `token_version` y revoca los refresh: si alguien abrió sesión
 * con la contraseña del admin, se le cierra.
 */
export async function anularClaveDelAdmin(userId: string): Promise<boolean> {
  const hash = await hashInaccesible()
  return withTransaction(async (client) => {
    const r = await client.query(
      `UPDATE users
          SET password_hash = $2,
              token_version = token_version + 1,
              invited_at = COALESCE(invited_at, now())
        WHERE id = $1 AND role = 'MERCHANT' AND deleted_at IS NULL
          AND activated_at IS NULL`,
      [userId, hash],
    )
    if (r.rowCount !== 1) return false
    await client.query(
      'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
      [userId],
    )
    return true
  })
}
