import { randomBytes, createHash } from 'crypto'
import { query, queryOne } from '../db'

/**
 * 30 días de vida para un token de refresco. Se renueva solo: cada uso emite
 * uno nuevo, así que basta con abrir la app al menos una vez al mes.
 */
export const REFRESH_TTL_SEGUNDOS = 30 * 24 * 60 * 60

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

export interface RefreshSession {
  id: string
  email: string
  role: string
  token_version: number
  account_status: string
}

/**
 * Emite un token de refresco y devuelve el token en claro — el único momento en
 * que existe; a la tabla solo va su hash.
 */
export async function createRefreshToken(userId: string): Promise<string> {
  const raw = randomBytes(32).toString('hex')
  const user = await queryOne<{ token_version: number }>(
    'SELECT token_version FROM users WHERE id = $1',
    [userId],
  )
  // El vencimiento lo calcula la base con su propio reloj, no el proceso con
  // `Date.now()`. `consumeRefreshToken` lo compara con `now()`, así que
  // escribirlo desde acá enfrentaba dos relojes en la misma fila: con la API
  // adelantada la sesión moría antes de los 30 días, y con la API atrasada
  // duraba de más. La constante sigue mandando, solo que viaja como segundos.
  await query(
    `INSERT INTO refresh_tokens (user_id, token_hash, token_version, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(secs => $4))`,
    [userId, sha256(raw), user?.token_version ?? 0, REFRESH_TTL_SEGUNDOS],
  )
  return raw
}

/**
 * Consume un token de refresco y devuelve la sesión, o `null` si no vale.
 *
 * La rotación es una sola sentencia: el `UPDATE` revoca el token en el mismo
 * instante en que se lee — un token reutilizado ya no existe y vuelve `null`.
 * La comparación de `token_version` mata en el consumo los refresh emitidos
 * antes de un reset de contraseña o de una suspensión.
 */
/**
 * Revoca un token de refresco al cerrar sesión (ciclo 80).
 *
 * Antes el logout solo borraba los tokens del teléfono: un refresh copiado
 * seguía sirviendo hasta 30 días. No dice si el token existía: quien llama no
 * tiene por qué saberlo, y la respuesta es la misma en los dos casos.
 */
/** Revoca el refresh y devuelve de quién era (`null` si no existía o ya estaba revocado). */
export async function revokeRefreshToken(raw: string): Promise<string | null> {
  const fila = await queryOne<{ user_id: string }>(
    'UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL RETURNING user_id',
    [sha256(raw)],
  )
  return fila?.user_id ?? null
}

export async function consumeRefreshToken(raw: string): Promise<RefreshSession | null> {
  const row = await queryOne<RefreshSession>(
    `UPDATE refresh_tokens rt SET revoked_at = now()
     FROM users u
     WHERE rt.token_hash = $1
       AND rt.revoked_at IS NULL
       AND rt.expires_at > now()
       AND u.id = rt.user_id
       AND rt.token_version = u.token_version
     RETURNING u.id, u.email, u.role, u.token_version, u.account_status`,
    [sha256(raw)],
  )
  return row ?? null
}
