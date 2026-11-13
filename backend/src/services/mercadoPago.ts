// ============================================================
// Cliente de la API de Mercado Pago
// ============================================================
// Solo HTTP, sin SDK: son cinco llamadas y el SDK arrastraría su propio
// cliente y sus tipos. Toda llamada de cobro va con el access token DEL
// COMERCIO (Split 1:1); el de la aplicación solo canjea y renueva tokens.

import { createHash, randomBytes } from 'crypto'
import { mpConfig } from '../config/mercadopago'

// ── Tipos (solo lo que se usa) ──

export interface MpOAuthToken {
  access_token: string
  refresh_token: string
  public_key: string
  user_id: number | string
  /** Segundos. 15552000 = 180 días. */
  expires_in: number
  /**
   * No siempre viene: en el canje con `test_token` del sandbox de Perú llegó
   * sin este campo (2026-10-21). Ver `normalizarToken`.
   */
  live_mode?: boolean
  scope?: string
}

/** approved | pending | in_process | authorized | rejected | cancelled | refunded | charged_back */
export type MpPaymentStatus = string

export interface MpPayment {
  id: number
  status: MpPaymentStatus
  status_detail: string
  transaction_amount: number
  currency_id: string
  external_reference: string | null
  collector_id: number | null
  payment_method_id: string
  date_approved: string | null
  /** Lo que Mercado Pago descuenta al vendedor (`fee_payer: 'collector'`). */
  fee_details?: { type: string; amount: number; fee_payer: string }[]
  transaction_details?: { net_received_amount?: number }
}

export interface MpPreference {
  id: string
  init_point: string
  sandbox_init_point: string
}

/**
 * Mercado Pago respondió con error. `cause` trae el detalle por campo; el
 * `message` va a los logs, nunca al cliente tal cual.
 */
export class MercadoPagoError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    readonly detail: unknown,
  ) {
    super(`Mercado Pago ${status} ${code ?? ''}: ${JSON.stringify(detail).slice(0, 500)}`)
  }
}

async function llamar<T>(
  method: 'GET' | 'POST',
  path: string,
  opts: { token?: string; body?: unknown; idempotencyKey?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`
  if (opts.idempotencyKey) headers['X-Idempotency-Key'] = opts.idempotencyKey

  const res = await fetch(`${mpConfig.apiBase}${path}`, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    signal: AbortSignal.timeout(mpConfig.timeout),
  })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    const code = (data.error as string) ?? (data.code as string) ?? null
    throw new MercadoPagoError(res.status, code, data.cause ?? data.message ?? data)
  }
  return data as T
}

// ── OAuth ──

/** PKCE S256: el verifier se guarda en el servidor, el challenge viaja en la URL. */
export function nuevoPkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString('base64url') // 64 caracteres
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  return { verifier, challenge }
}

export function urlDeAutorizacion(state: string, codeChallenge: string): string {
  const params = new URLSearchParams({
    client_id: mpConfig.clientId,
    response_type: 'code',
    platform_id: 'mp',
    state,
    redirect_uri: mpConfig.redirectUri,
  })
  if (mpConfig.pkce) {
    params.set('code_challenge', codeChallenge)
    params.set('code_challenge_method', 'S256')
  }
  return `${mpConfig.authorizeUrl}?${params.toString()}`
}

/**
 * Lo que se guarda sí o sí. Si falta un campo imprescindible se falla con los
 * NOMBRES de lo que llegó —nunca los valores, que son secretos—, para poder
 * diagnosticar sin volcar tokens al log.
 */
function normalizarToken(t: MpOAuthToken): MpOAuthToken & { live_mode: boolean } {
  const faltan = (['access_token', 'refresh_token', 'public_key', 'user_id', 'expires_in'] as const).filter(
    (k) => t[k] === undefined || t[k] === null || t[k] === '',
  )
  if (faltan.length) {
    throw new Error(`Respuesta de OAuth incompleta: faltan ${faltan.join(', ')} (llegó: ${Object.keys(t).join(', ')})`)
  }
  // Sin `live_mode`, lo dice el modo en que corre el servidor.
  return { ...t, live_mode: t.live_mode ?? !mpConfig.testMode }
}

export async function canjearCodigo(code: string, codeVerifier: string): Promise<MpOAuthToken & { live_mode: boolean }> {
  return normalizarToken(await canjearCodigoCrudo(code, codeVerifier))
}

function canjearCodigoCrudo(code: string, codeVerifier: string): Promise<MpOAuthToken> {
  return llamar<MpOAuthToken>('POST', '/oauth/token', {
    body: {
      client_id: mpConfig.clientId,
      client_secret: mpConfig.clientSecret,
      grant_type: 'authorization_code',
      code,
      redirect_uri: mpConfig.redirectUri,
      ...(mpConfig.pkce ? { code_verifier: codeVerifier } : {}),
      // En sandbox el comercio de prueba recibe credenciales de prueba.
      ...(mpConfig.testMode ? { test_token: 'true' } : {}),
    },
  })
}

/** Devuelve un access token Y un refresh token nuevos: hay que guardar los dos. */
export async function renovarToken(refreshToken: string): Promise<MpOAuthToken & { live_mode: boolean }> {
  return normalizarToken(
    await llamar<MpOAuthToken>('POST', '/oauth/token', {
      body: {
        client_id: mpConfig.clientId,
        client_secret: mpConfig.clientSecret,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      },
    }),
  )
}

// ── Pagos (siempre con el token del comercio) ──

/**
 * Cobro con Yape (Checkout API). Yape es débito: vuelve `approved` o
 * `rejected` en la misma respuesta, sin esperar webhook.
 */
export function crearPagoYape(
  sellerToken: string,
  p: {
    yapeToken: string
    amount: number
    description: string
    payerEmail: string
    externalReference: string
    notificationUrl: string
  },
): Promise<MpPayment> {
  return llamar<MpPayment>('POST', '/v1/payments', {
    token: sellerToken,
    // El token de Yape es de un solo uso: reintentar la MISMA petición (corte de
    // red) no debe crear un segundo pago, y una petición nueva trae otro token.
    idempotencyKey: `yape-${p.externalReference}-${p.yapeToken}`,
    body: {
      token: p.yapeToken,
      transaction_amount: p.amount,
      installments: 1,
      payment_method_id: 'yape',
      description: p.description,
      payer: { email: p.payerEmail },
      external_reference: p.externalReference,
      notification_url: p.notificationUrl,
      binary_mode: true,
    },
  })
}

/**
 * Preferencia de Checkout Pro para pagar con tarjeta en la página de Mercado
 * Pago. La tarjeta nunca pasa por la app ni por este servidor: fuera de PCI.
 */
export function crearPreferencia(
  sellerToken: string,
  p: {
    title: string
    amount: number
    payerEmail: string
    externalReference: string
    notificationUrl: string
    returnUrl: string
    expiresAt: Date
  },
): Promise<MpPreference> {
  return llamar<MpPreference>('POST', '/checkout/preferences', {
    token: sellerToken,
    body: {
      items: [
        {
          id: p.externalReference,
          title: p.title,
          quantity: 1,
          unit_price: p.amount,
          currency_id: mpConfig.currency,
        },
      ],
      payer: { email: p.payerEmail },
      external_reference: p.externalReference,
      notification_url: p.notificationUrl,
      back_urls: { success: p.returnUrl, failure: p.returnUrl, pending: p.returnUrl },
      auto_return: 'approved',
      // Comida: o se cobra o no. Sin `binary_mode` un pago puede quedar
      // `in_process` horas, y el pedido esperando con él.
      binary_mode: true,
      // Solo tarjeta y saldo de Mercado Pago, en una cuota. Los medios en
      // efectivo (agentes, bancos) se pagan días después: el pedido ya no existe.
      payment_methods: {
        excluded_payment_types: [{ id: 'ticket' }, { id: 'atm' }, { id: 'bank_transfer' }],
        installments: 1,
      },
      expires: true,
      expiration_date_to: p.expiresAt.toISOString(),
      statement_descriptor: 'MANDADITOS',
    },
  })
}

export function obtenerPago(sellerToken: string, paymentId: string | number): Promise<MpPayment> {
  return llamar<MpPayment>('GET', `/v1/payments/${encodeURIComponent(String(paymentId))}`, {
    token: sellerToken,
  })
}

/** Los pagos de un pedido, el más nuevo primero. Para Checkout Pro, que no da el id de antemano. */
export async function buscarPagosDelPedido(
  sellerToken: string,
  externalReference: string,
): Promise<MpPayment[]> {
  const q = new URLSearchParams({
    external_reference: externalReference,
    sort: 'date_created',
    criteria: 'desc',
  })
  const res = await llamar<{ results?: MpPayment[] }>('GET', `/v1/payments/search?${q}`, {
    token: sellerToken,
  })
  return res.results ?? []
}

export interface MpRefund {
  id: number
  payment_id: number
  amount: number
  /** approved | in_process | rejected | cancelled */
  status: string
}

/**
 * Devuelve un pago, entero (sin `amount`) o en parte. Sale de la cuenta del
 * comercio, que fue quien cobró. Mercado Pago exige la clave de idempotencia:
 * reintentar el mismo reembolso no puede devolver dos veces.
 */
export function crearReembolso(
  sellerToken: string,
  paymentId: string | number,
  idempotencyKey: string,
  amount?: number,
): Promise<MpRefund> {
  return llamar<MpRefund>('POST', `/v1/payments/${encodeURIComponent(String(paymentId))}/refunds`, {
    token: sellerToken,
    idempotencyKey,
    body: amount === undefined ? {} : { amount },
  })
}

/**
 * ¿Sigue vivo el token del comercio? `false` si Mercado Pago lo rechaza (el
 * comercio revocó la autorización, cambió su contraseña, o el token se lavó por
 * fraude); cualquier otro fallo —red, 5xx— se lanza, porque no dice nada del
 * token.
 */
export async function tokenVigente(sellerToken: string): Promise<boolean> {
  try {
    await llamar<{ id: number }>('GET', '/users/me', { token: sellerToken })
    return true
  } catch (err) {
    if (err instanceof MercadoPagoError && (err.status === 401 || err.status === 403)) return false
    throw err
  }
}
