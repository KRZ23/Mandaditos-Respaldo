// ============================================================
// Servicio de Culqi — charges, orders, refunds
// ============================================================
// Docs: https://apidocs.culqi.com
// SDK unofficial: culqi-nodejs (npm install culqi-nodejs)
//
// Flujo tarjeta:
//   1. Frontend tokeniza con CulqiJS → token ID
//   2. Backend crea cargo con token → charge
//   3. Webhook confirma → actualiza payment_status
//
// Flujo Yape/Plin QR:
//   1. Backend crea orden → QR code
//   2. Frontend muestra QR al cliente
//   3. Cliente paga con Yape/Plin
//   4. Webhook notifica → actualiza payment_status

import { culqiConfig, culqiHeaders } from '../config/culqi'
import { query, queryOne } from '../db'

// ============================================================
// Types
// ============================================================

export interface CulqiCharge {
  id: string
  amount: number
  currency_code: string
  email: string | null
  description: string | null
  source: {
    id: string
    type: string
    card_number?: string
    last_four?: string
  }
  outcome: {
    code: string
    merchant_message: string
    type: string
  }
  metadata: Record<string, unknown>
  creation_date: number
  paid: boolean
}

export interface CulqiOrder {
  id: string
  amount: number
  currency: string
  description: string | null
  client_reference: string | null
  qr_code: string | null
  checkout_url: string | null
  status: string
  expiration_date: number | null
  creation_date: number
}

export interface CulqiRefund {
  id: string
  charge_id: string
  amount: number
  reason: string
  status: string
  creation_date: number
}

export type PaymentMethod = 'TARJETA' | 'YAPE' | 'PLIN' | 'EFECTIVO'

// ============================================================
// API calls
// ============================================================

/**
 * Crear un cargo (tarjeta o Yape directo).
 *
 * Para tarjeta: el frontend tokeniza con CulqiJS y envía el token ID.
 * Para Yape directo: el frontend genera un token Yape (teléfono + código).
 *
 * @param params.amount - Monto en céntimos (S/ 5.00 = 500)
 * @param params.email - Email del cliente (requerido por Culqi)
 * @param params.sourceId - Token ID de CulqiJS
 * @param params.description - Descripción del cargo
 * @param params.metadata - Metadata adicional (orderId, etc.)
 */
export async function createCharge(params: {
  amount: number
  email?: string
  sourceId: string
  description?: string
  metadata?: Record<string, string>
}): Promise<CulqiCharge> {
  const body = {
    amount: params.amount,
    currency_code: culqiConfig.currency,
    source_id: params.sourceId,
    email: params.email ?? null,
    description: params.description ?? null,
    metadata: params.metadata ?? {},
  }

  const res = await fetch(`${culqiConfig.apiBase}/charges`, {
    method: 'POST',
    headers: culqiHeaders(),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(culqiConfig.timeout),
  })

  const data = await res.json() as Record<string, unknown>

  if (!res.ok) {
    const errMsg = (data?.user_message as string) ?? (data?.merchant_message as string) ?? JSON.stringify(data)
    throw new Error(`Culqi charge error ${res.status}: ${errMsg}`)
  }

  return data as unknown as CulqiCharge
}

/**
 * Consultar un cargo por ID.
 */
export async function getCharge(chargeId: string): Promise<CulqiCharge> {
  const res = await fetch(`${culqiConfig.apiBase}/charges/${chargeId}`, {
    method: 'GET',
    headers: culqiHeaders(),
    signal: AbortSignal.timeout(culqiConfig.timeout),
  })

  const data = await res.json()

  if (!res.ok) {
    throw new Error(`Culqi getCharge error ${res.status}: ${JSON.stringify(data)}`)
  }

  return data as CulqiCharge
}

/**
 * Crear una orden de pago (para QR Yape/Plin, PagoEfectivo).
 *
 * El QR se genera del lado de Culqi y se muestra al cliente.
 * El pago se confirma por webhook.
 *
 * @param params.amount - Monto en céntimos
 * @param params.description - Descripción de la orden
 * @param params.clientReference - Referencia del pedido (order_id)
 * @param params.expirationMinutes - Minutos hasta que expire el QR (default: 30)
 */
export async function createOrder(params: {
  amount: number
  description?: string
  clientReference: string
  expirationMinutes?: number
}): Promise<CulqiOrder> {
  const body = {
    amount: params.amount,
    currency: culqiConfig.currency,
    description: params.description ?? 'Mandadito',
    client_reference: params.clientReference,
    expiration_minutes: params.expirationMinutes ?? 30,
  }

  const res = await fetch(`${culqiConfig.apiBase}/orders`, {
    method: 'POST',
    headers: culqiHeaders(),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(culqiConfig.timeout),
  })

  const data = await res.json() as Record<string, unknown>

  if (!res.ok) {
    const errMsg = (data?.user_message as string) ?? (data?.merchant_message as string) ?? JSON.stringify(data)
    throw new Error(`Culqi order error ${res.status}: ${errMsg}`)
  }

  return data as unknown as CulqiOrder
}

/**
 * Consultar una orden por ID.
 */
export async function getOrder(orderId: string): Promise<CulqiOrder> {
  const res = await fetch(`${culqiConfig.apiBase}/orders/${orderId}`, {
    method: 'GET',
    headers: culqiHeaders(),
    signal: AbortSignal.timeout(culqiConfig.timeout),
  })

  const data = await res.json()

  if (!res.ok) {
    throw new Error(`Culqi getOrder error ${res.status}: ${JSON.stringify(data)}`)
  }

  return data as CulqiOrder
}

/**
 * Crear un reembolso (devolución).
 *
 * @param params.amount - Monto a reembolsar en céntimos
 * @param params.chargeId - ID del cargo a reembolsar
 * @param params.reason - Razón: 'duplicado' | 'fraudulento' | 'solicitud_comprador'
 */
export async function createRefund(params: {
  amount: number
  chargeId: string
  reason: 'duplicado' | 'fraudulento' | 'solicitud_comprador'
}): Promise<CulqiRefund> {
  const body = {
    amount: params.amount,
    charge_id: params.chargeId,
    reason: params.reason,
  }

  const res = await fetch(`${culqiConfig.apiBase}/refunds`, {
    method: 'POST',
    headers: culqiHeaders(),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(culqiConfig.timeout),
  })

  const data = await res.json() as Record<string, unknown>

  if (!res.ok) {
    const errMsg = (data?.user_message as string) ?? (data?.merchant_message as string) ?? JSON.stringify(data)
    throw new Error(`Culqi refund error ${res.status}: ${errMsg}`)
  }

  return data as unknown as CulqiRefund
}

// ============================================================
// Helpers para la DB
// ============================================================

/**
 * Registrar un cargo en la tabla payments.
 *
 * El pedido YA trae su fila de `payments` —la crea el checkout del mandado
 * (`priceOrder`) y el del comercio (carrito + envío)— con la comisión y lo que
 * gana el repartidor. Así que el cargo se cuelga de esa fila en vez de insertar
 * otra: dos filas por pedido hacían que el `LEFT JOIN payments` de las ganancias
 * del repartidor contara la entrega dos veces, y que el estado del pago leyera
 * una fila distinta de la que liquida.
 *
 * Solo se adopta una fila sin `provider_payment_id`: un intento anterior
 * que falló ya tiene el suyo y no se pisa.
 */
export async function registrarPago(params: {
  orderId: string
  providerChargeId: string
  amount: number
  method: PaymentMethod
}): Promise<{ id: string }> {
  const amountInSoles = params.amount / 100 // Convertir de céntimos

  const adoptada = await queryOne<{ id: string }>(
    `UPDATE payments
        SET provider_payment_id = $2, provider = 'CULQI', status = 'PENDING', total_amount = $3
      WHERE order_id = $1 AND provider_payment_id IS NULL
      RETURNING id`,
    [params.orderId, params.providerChargeId, amountInSoles],
  )

  if (adoptada) return adoptada

  const result = await queryOne<{ id: string }>(
    `INSERT INTO payments (order_id, provider_payment_id, provider, status, total_amount)
     VALUES ($1, $2, 'CULQI', 'PENDING', $3)
     RETURNING id`,
    [params.orderId, params.providerChargeId, amountInSoles],
  )

  if (!result) throw new Error('Failed to register payment')

  return result
}

/**
 * Confirmar un pago (llamado desde el webhook).
 */
export async function confirmarPago(
  providerChargeId: string,
): Promise<boolean> {
  const result = await query<{ id: string }>(
    `UPDATE payments
     SET status = 'COMPLETED', captured_at = now()
     WHERE provider_payment_id = $1 AND status = 'PENDING'
     RETURNING id`,
    [providerChargeId],
  )

  return result.length > 0
}

/**
 * Marcar un pago como fallido.
 */
export async function marcarPagoFallido(
  providerChargeId: string,
  reason?: string,
): Promise<boolean> {
  const result = await query<{ id: string }>(
    `UPDATE payments
     SET status = 'FAILED'
     WHERE provider_payment_id = $1 AND status = 'PENDING'
     RETURNING id`,
    [providerChargeId],
  )

  return result.length > 0
}

/**
 * Actualizar payment_status en orders.
 */
export async function actualizarEstadoPedido(
  orderId: string,
  paymentStatus: string,
): Promise<void> {
  await query(
    `UPDATE orders SET payment_status = $1 WHERE id = $2`,
    [paymentStatus, orderId],
  )
}

// ============================================================
// Convenience: método de negocio → tipo de operación Culqi
// ============================================================

/**
 * ¿Qué tipo de operación Culqi se usa para cada método de pago?
 *
 * TARJETA → cargo directo con token de CulqiJS
 * YAPE → cargo directo con token Yape (o QR si es monto alto)
 * PLIN → orden de pago QR (Plin no tiene token directo en Culqi)
 * EFECTIVO → sin operación Culqi (se cobra fuera de la app)
 */
export function culqiOperationForMethod(
  method: PaymentMethod,
  amountInSoles: number,
): 'charge' | 'order' | null {
  switch (method) {
    case 'TARJETA':
      return 'charge'
    case 'YAPE':
      // Yape directo tiene tope de S/ 2000; QR tiene tope de S/ 500
      return amountInSoles <= culqiConfig.maxYapeDirectAmount ? 'charge' : 'order'
    case 'PLIN':
      // Plin solo QR en Culqi
      return 'order'
    case 'EFECTIVO':
      return null // Se cobra fuera de la app
  }
}
