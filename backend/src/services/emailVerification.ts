// ============================================================
// Verificación de correo por código (ciclo 76, fase B)
// ============================================================
// Seis dígitos que llegan al buzón. Las reglas salen de plan/76 §B2:
//
//   - Guardado como HMAC-SHA256 con un secreto del servidor, nunca en claro.
//   - 10 minutos de vida.
//   - 5 intentos por código; al quinto fallo el código muere.
//   - Un envío cada 2 minutos como mucho (también frena el spam a un buzón ajeno).
//   - Comparación con `timingSafeEqual`, y el contador sube ANTES de comparar.
//
// Con 5 intentos por código y un código nuevo cada 2 minutos como mucho,
// adivinar tiene 5 en un millón por código, y el limitador de IP corta antes.

import { createHmac, randomInt, timingSafeEqual } from 'crypto'
import { query, queryOne, withTransaction } from '../db'
import { sendVerificationCodeEmail } from './mailer'

export const VIDA_CODIGO_MIN = 10
export const MAX_INTENTOS = 5
export const REENVIO_SEGUNDOS = 120

/**
 * Clave del HMAC, derivada de `JWT_SECRET` para no sumar otro secreto que
 * configurar. Derivada y no el mismo: si esta clave se filtrara, no firma
 * tokens. Rotar `JWT_SECRET` invalida los códigos vigentes, que duran 10
 * minutos: un costo aceptable.
 */
const CLAVE = createHmac('sha256', process.env.JWT_SECRET ?? '')
  .update('mandaditos:verificacion-de-correo:v1')
  .digest()

function hmac(codigo: string): string {
  return createHmac('sha256', CLAVE).update(codigo).digest('hex')
}

/**
 * Manda un código nuevo, salvo que el anterior se haya mandado hace menos de
 * dos minutos: en ese caso no manda nada y el código anterior sigue valiendo.
 *
 * @returns cuántos segundos faltan para poder pedir otro.
 */
export async function emitirCodigo(userId: string, email: string): Promise<number> {
  const previo = await queryOne<{ espera: number }>(
    `SELECT GREATEST(0, ceil(extract(epoch FROM last_sent_at + make_interval(secs => $2) - now())))::int AS espera
       FROM email_verifications WHERE user_id = $1`,
    [userId, REENVIO_SEGUNDOS],
  )
  if (previo && previo.espera > 0) return previo.espera

  const codigo = String(randomInt(0, 1_000_000)).padStart(6, '0')
  await query(
    `INSERT INTO email_verifications (user_id, code_hash, expires_at, attempts, last_sent_at)
     VALUES ($1, $2, now() + make_interval(mins => $3), 0, now())
     ON CONFLICT (user_id) DO UPDATE
        SET code_hash = EXCLUDED.code_hash,
            expires_at = EXCLUDED.expires_at,
            attempts = 0,
            last_sent_at = EXCLUDED.last_sent_at`,
    [userId, hmac(codigo), VIDA_CODIGO_MIN],
  )
  await sendVerificationCodeEmail(email, codigo)
  return REENVIO_SEGUNDOS
}

/** Cuenta que todavía tiene que verificar, por correo. `null` si no hay. */
export async function cuentaSinVerificar(email: string): Promise<{ id: string; email: string } | null> {
  return queryOne<{ id: string; email: string }>(
    `SELECT id, email FROM users
      WHERE lower(email) = $1
        AND email_verification_required
        AND email_verified_at IS NULL
        AND deleted_at IS NULL`,
    [email],
  )
}

/**
 * Comprueba el código y, si es el correcto, marca la cuenta verificada.
 *
 * El intento se cuenta ANTES de comparar, en un UPDATE condicionado a
 * `attempts < 5`: si se comparara primero, dos peticiones simultáneas podrían
 * probar más de cinco. Correo inexistente, código vencido, sin intentos o
 * equivocado devuelven lo mismo, `null`, para no revelar nada.
 *
 * @returns el id del usuario verificado.
 */
export async function verificarCodigo(email: string, codigo: string): Promise<string | null> {
  const cuenta = await cuentaSinVerificar(email)
  if (!cuenta) return null

  const fila = await queryOne<{ code_hash: string }>(
    `UPDATE email_verifications
        SET attempts = attempts + 1
      WHERE user_id = $1
        AND attempts < $2
        AND expires_at > now()
      RETURNING code_hash`,
    [cuenta.id, MAX_INTENTOS],
  )
  if (!fila) return null

  const esperado = Buffer.from(fila.code_hash, 'hex')
  const recibido = Buffer.from(hmac(codigo), 'hex')
  if (esperado.length !== recibido.length || !timingSafeEqual(esperado, recibido)) return null

  // La verificación y el borrado del código juntos: un código usado no vuelve
  // a servir aunque la segunda escritura fallara.
  return withTransaction(async (client) => {
    await client.query('DELETE FROM email_verifications WHERE user_id = $1', [cuenta.id])
    await client.query('UPDATE users SET email_verified_at = now() WHERE id = $1', [cuenta.id])
    return cuenta.id
  })
}

// ── Barrido de cuentas abandonadas ──

const DIAS_SIN_VERIFICAR = 7
const BARRIDO_MS = 60 * 60 * 1000

/**
 * Borra las cuentas que nunca verificaron su correo en 7 días.
 *
 * Nunca tuvieron sesión, así que no hay pedidos ni pagos colgando. Liberan el
 * correo —si alguien lo tipeó mal, el dueño real puede registrarse— y no se
 * guardan datos personales sin propósito (Ley 29733). Se borran de a una: si
 * alguna tuviera algo referenciado que no se esperaba, falla esa y las demás
 * siguen.
 */
export async function purgarCuentasSinVerificar(): Promise<number> {
  const candidatas = await query<{ id: string }>(
    `SELECT id FROM users
      WHERE email_verification_required
        AND email_verified_at IS NULL
        AND deleted_at IS NULL
        AND created_at < now() - make_interval(days => $1)`,
    [DIAS_SIN_VERIFICAR],
  )
  let borradas = 0
  for (const { id } of candidatas) {
    try {
      await query('DELETE FROM users WHERE id = $1 AND email_verified_at IS NULL', [id])
      borradas++
    } catch (err) {
      console.error(`[Verificación] no se pudo borrar la cuenta sin verificar ${id}:`, err)
    }
  }
  if (borradas > 0) console.log(`[Verificación] ${borradas} cuenta(s) sin verificar borrada(s)`)
  return borradas
}

export function startUnverifiedSweep(): NodeJS.Timeout {
  const correr = () =>
    purgarCuentasSinVerificar().catch((err) => console.error('[Verificación] barrido:', err))
  correr()
  return setInterval(correr, BARRIDO_MS)
}
