// ============================================================
// Cuentas de cobro de los comercios (Mercado Pago Split 1:1)
// ============================================================
// Conectar, guardar, renovar y desconectar. Los tokens entran y salen de la
// base solo por acá, siempre cifrados con `secretBox`.

import { randomBytes } from 'crypto'
import { query, queryOne } from '../db'
import { mpConfig } from '../config/mercadopago'
import { abrir, sellar } from './secretBox'
import { notifyAdmins, notifyMerchant } from './notifications'
import {
  canjearCodigo,
  nuevoPkce,
  renovarToken,
  tokenVigente,
  urlDeAutorizacion,
  MercadoPagoError,
  type MpOAuthToken,
} from './mercadoPago'

/** Lo que el panel puede saber de la cuenta conectada. Nunca un token. */
export interface EstadoCuentaDeCobro {
  connected: boolean
  status: 'CONNECTED' | 'REVOKED' | null
  mpUserId: string | null
  liveMode: boolean | null
  expiresAt: string | null
  /** Se autorizó con una aplicación que ya no es la vigente: hay que reconectar. */
  needsReconnect: boolean
  lastError: string | null
}

interface FilaCuenta {
  merchant_id: string
  mp_client_id: string
  mp_user_id: string
  public_key: string
  access_token_enc: string
  refresh_token_enc: string
  expires_at: Date
  live_mode: boolean
  status: 'CONNECTED' | 'REVOKED'
  last_error: string | null
}

/** Las credenciales con las que se cobra a nombre del comercio. */
export interface CredencialesDeCobro {
  accessToken: string
  publicKey: string
  mpUserId: string
}

const STATE_TTL_MINUTES = 10

// ── Conectar ──

/** Abre un intento de conexión y devuelve a dónde mandar al dueño del comercio. */
export async function iniciarConexion(merchantId: string, userId: string): Promise<string> {
  const state = randomBytes(24).toString('base64url')
  const { verifier, challenge } = nuevoPkce()

  // De paso se barren los intentos vencidos: la tabla no necesita otro barrido.
  await query(`DELETE FROM mp_oauth_states WHERE expires_at < now()`)
  await query(
    `INSERT INTO mp_oauth_states (state, merchant_id, user_id, code_verifier, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(mins => $5))`,
    [state, merchantId, userId, verifier, STATE_TTL_MINUTES],
  )
  return urlDeAutorizacion(state, challenge)
}

/**
 * Vuelta del OAuth: canjea el `code` y guarda la cuenta.
 *
 * El `state` se consume con DELETE ... RETURNING: un mismo redirect abierto dos
 * veces no canjea dos veces, y un `state` inventado no encuentra fila.
 */
export async function completarConexion(
  state: string,
  code: string,
): Promise<{ merchantId: string }> {
  const intento = await queryOne<{ merchant_id: string; user_id: string; code_verifier: string }>(
    `DELETE FROM mp_oauth_states
      WHERE state = $1 AND expires_at > now()
      RETURNING merchant_id, user_id, code_verifier`,
    [state],
  )
  if (!intento) throw new ConexionInvalida('El enlace de conexión venció o ya se usó.')

  const token = await canjearCodigo(code, intento.code_verifier)
  await guardarToken(intento.merchant_id, token, intento.user_id)
  return { merchantId: intento.merchant_id }
}

export class ConexionInvalida extends Error {}

async function guardarToken(merchantId: string, t: MpOAuthToken, userId: string | null) {
  await query(
    `INSERT INTO merchant_payment_accounts
       (merchant_id, mp_client_id, mp_user_id, public_key, access_token_enc, refresh_token_enc,
        expires_at, live_mode, status, last_error, connected_by, connected_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(secs => $7), $8, 'CONNECTED', NULL, $9, now(), now())
     ON CONFLICT (merchant_id) DO UPDATE SET
       mp_client_id = EXCLUDED.mp_client_id,
       mp_user_id = EXCLUDED.mp_user_id,
       public_key = EXCLUDED.public_key,
       access_token_enc = EXCLUDED.access_token_enc,
       refresh_token_enc = EXCLUDED.refresh_token_enc,
       expires_at = EXCLUDED.expires_at,
       live_mode = EXCLUDED.live_mode,
       status = 'CONNECTED',
       last_error = NULL,
       connected_by = EXCLUDED.connected_by,
       connected_at = now(),
       updated_at = now()`,
    [
      merchantId,
      mpConfig.clientId,
      String(t.user_id),
      t.public_key,
      sellar(t.access_token),
      sellar(t.refresh_token),
      t.expires_in,
      t.live_mode,
      userId,
    ],
  )
}

// ── Consultar ──

export async function estadoDeCuenta(merchantId: string): Promise<EstadoCuentaDeCobro> {
  const fila = await queryOne<FilaCuenta>(
    `SELECT * FROM merchant_payment_accounts WHERE merchant_id = $1`,
    [merchantId],
  )
  if (!fila) {
    return {
      connected: false,
      status: null,
      mpUserId: null,
      liveMode: null,
      expiresAt: null,
      needsReconnect: false,
      lastError: null,
    }
  }
  const vigente = fila.status === 'CONNECTED' && fila.expires_at.getTime() > Date.now()
  return {
    connected: vigente,
    status: fila.status,
    mpUserId: fila.mp_user_id,
    liveMode: fila.live_mode,
    expiresAt: fila.expires_at.toISOString(),
    needsReconnect: !vigente || fila.mp_client_id !== mpConfig.clientId,
    lastError: fila.last_error,
  }
}

/**
 * ¿Puede cobrar este comercio? Lo pregunta el checkout ANTES de crear el
 * pedido: sin cuenta conectada no hay a dónde mandar el dinero, y un pedido que
 * no se puede pagar no tiene que existir.
 */
export async function puedeCobrar(merchantId: string): Promise<boolean> {
  const fila = await queryOne<{ ok: boolean }>(
    `SELECT (status = 'CONNECTED' AND expires_at > now()) AS ok
       FROM merchant_payment_accounts WHERE merchant_id = $1`,
    [merchantId],
  )
  return fila?.ok === true
}

/**
 * Las credenciales para cobrar. Si el token vence en menos de un día se renueva
 * en el momento, por si el barrido no llegó (proceso caído, refresh fallido).
 */
export async function credencialesDeCobro(merchantId: string): Promise<CredencialesDeCobro | null> {
  let fila = await queryOne<FilaCuenta>(
    `SELECT * FROM merchant_payment_accounts WHERE merchant_id = $1 AND status = 'CONNECTED'`,
    [merchantId],
  )
  if (!fila) return null

  if (fila.expires_at.getTime() - Date.now() < 24 * 3600_000) {
    await renovarCuenta(fila)
    fila = await queryOne<FilaCuenta>(
      `SELECT * FROM merchant_payment_accounts WHERE merchant_id = $1 AND status = 'CONNECTED'`,
      [merchantId],
    )
    if (!fila || fila.expires_at.getTime() <= Date.now()) return null
  }

  return {
    accessToken: abrir(fila.access_token_enc),
    publicKey: fila.public_key,
    mpUserId: fila.mp_user_id,
  }
}

// ── Aviso de cuenta desconectada (2026-11-15) ──

/**
 * Sin cuenta conectada el local desaparece de Courier (`sin_cobro`). Antes nadie
 * se enteraba: el comercio dejaba de recibir pedidos sin saber por qué.
 */
async function avisarCuentaRevocada(merchantId: string): Promise<void> {
  const m = await queryOne<{ name: string }>('SELECT name FROM merchants WHERE id = $1', [merchantId])
  const nombre = m?.name ?? 'Tu local'
  const opciones = { clave: `mp_revoked:${merchantId}`, cadaMinutos: 24 * 60 }
  await notifyMerchant(
    merchantId,
    'Mercado Pago se desconectó',
    `${nombre} dejó de aparecer en la app: no podemos cobrar a tu cuenta. Vuelve a conectarla desde el panel.`,
    { type: 'merchant_payment_disconnected' },
    opciones,
  )
  await notifyAdmins(
    'Comercio sin cobro',
    `${nombre} perdió la conexión con Mercado Pago y ya no aparece en Courier.`,
    { type: 'admin_merchant_payment_disconnected', merchantId },
    opciones,
  )
}

// ── Renovar ──

/**
 * Renueva una cuenta. Un 400/401 de Mercado Pago es definitivo —el comercio
 * revocó, cambió su contraseña, o el refresh token ya no vale— y la marca
 * REVOKED. Cualquier otro fallo (red, 5xx) solo se anota: el siguiente barrido
 * lo reintenta.
 */
async function renovarCuenta(fila: FilaCuenta): Promise<boolean> {
  try {
    const t = await renovarToken(abrir(fila.refresh_token_enc))
    await query(
      `UPDATE merchant_payment_accounts
          SET access_token_enc = $2, refresh_token_enc = $3, public_key = $4,
              expires_at = now() + make_interval(secs => $5), live_mode = $6,
              last_error = NULL, refreshed_at = now(), updated_at = now()
        WHERE merchant_id = $1`,
      [fila.merchant_id, sellar(t.access_token), sellar(t.refresh_token), t.public_key, t.expires_in, t.live_mode],
    )
    return true
  } catch (err) {
    const definitivo = err instanceof MercadoPagoError && (err.status === 400 || err.status === 401)
    await query(
      `UPDATE merchant_payment_accounts
          SET last_error = $2, status = CASE WHEN $3 THEN 'REVOKED' ELSE status END, updated_at = now()
        WHERE merchant_id = $1`,
      [fila.merchant_id, String((err as Error).message).slice(0, 500), definitivo],
    )
    console.error(`[MpCuentas] No se pudo renovar el token de ${fila.merchant_id}:`, (err as Error).message)
    if (definitivo) await avisarCuentaRevocada(fila.merchant_id).catch(() => {})
    return false
  }
}

/** Renueva las que vencen dentro de `refreshBeforeDays`. Lo corre el barrido. */
export async function renovarProximasAVencer(): Promise<number> {
  const filas = await query<FilaCuenta>(
    `SELECT * FROM merchant_payment_accounts
      WHERE status = 'CONNECTED'
        AND expires_at < now() + make_interval(days => $1)`,
    [mpConfig.refreshBeforeDays],
  )
  let renovadas = 0
  for (const fila of filas) {
    if (await renovarCuenta(fila)) renovadas++
  }
  return renovadas
}

const SWEEP_INTERVAL_MS = 6 * 3600_000

/**
 * Cada 6 horas y al arrancar. Con 30 días de margen sobre 180 de vida, un
 * barrido que falle durante días sigue sin dejar a nadie sin cobrar.
 */
export function startMpTokenSweep(): NodeJS.Timeout {
  const correr = () =>
    renovarProximasAVencer()
      .then((n) => n > 0 && console.log(`[MpCuentas] ${n} token(s) renovado(s)`))
      .catch((err) => console.error('[MpCuentas] barrido:', err))
  correr()
  return setInterval(correr, SWEEP_INTERVAL_MS)
}

// ── Desconectar ──

/**
 * Aviso `mp-connect`: un comercio autorizó o desautorizó la aplicación.
 *
 * Mercado Pago no documenta la forma de este aviso, así que no se decide nada
 * por sus campos: se toman los ids que traiga como PISTA de a quién mirar y se
 * le pregunta a Mercado Pago por cada token (`tokenVigente`). Si ningún id
 * coincide con una cuenta, se revisan todas las conectadas — son pocas, y es
 * mejor que dejar cobrando a una cuenta que ya no autoriza.
 *
 * @returns cuántas cuentas quedaron REVOKED.
 */
export async function verificarCuentasPorAviso(pistas: string[]): Promise<number> {
  let filas = pistas.length
    ? await query<FilaCuenta>(
        `SELECT * FROM merchant_payment_accounts WHERE status = 'CONNECTED' AND mp_user_id = ANY($1)`,
        [pistas],
      )
    : []
  if (filas.length === 0) {
    filas = await query<FilaCuenta>(
      `SELECT * FROM merchant_payment_accounts WHERE status = 'CONNECTED' ORDER BY updated_at LIMIT 200`,
    )
  }

  let revocadas = 0
  for (const fila of filas) {
    try {
      if (await tokenVigente(abrir(fila.access_token_enc))) continue
      await query(
        `UPDATE merchant_payment_accounts
            SET status = 'REVOKED', last_error = 'Autorización revocada desde Mercado Pago', updated_at = now()
          WHERE merchant_id = $1 AND status = 'CONNECTED'`,
        [fila.merchant_id],
      )
      revocadas++
      await avisarCuentaRevocada(fila.merchant_id).catch(() => {})
    } catch (err) {
      console.error(`[MpCuentas] No se pudo verificar la cuenta de ${fila.merchant_id}:`, (err as Error).message)
    }
  }
  return revocadas
}

/**
 * Desconectar desde el panel. Se borra la fila —con ella, los tokens— en vez
 * de marcarla: un token que no se va a usar no tiene por qué seguir guardado.
 * La autorización en Mercado Pago la revoca el comercio desde su cuenta; acá
 * se le dice cómo.
 */
export async function desconectar(merchantId: string): Promise<void> {
  await query(`DELETE FROM merchant_payment_accounts WHERE merchant_id = $1`, [merchantId])
}
