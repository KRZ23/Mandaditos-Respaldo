// ============================================================
// Rutas de pago — checkout y webhook de Culqi
// ============================================================
// POST /payments/checkout  → inicia el pago (tarjeta o QR)
// POST /webhooks/culqi     → recibe notificaciones de Culqi
// GET  /payments/:orderId/status → estado del pago

import { Router, Request, Response } from 'express'
import { requireAuth } from '../middleware/auth'
import { queryOne, query } from '../db'
import {
  createCharge,
  createOrder,
  registrarPago,
  confirmarPago,
  marcarPagoFallido,
  actualizarEstadoPedido,
  culqiOperationForMethod,
} from '../services/culqiService'
import { culqiConfig, isCulqiConfigured } from '../config/culqi'
import { registrarEventoWebhook } from '../services/merchantPayments'
import { anunciarPedidoPagado } from '../services/merchantOrders'

const router = Router()

/**
 * Ata la fila de `merchant_charges` al cargo recién emitido en Culqi.
 *
 * La fila nace en el checkout con el importe y sin `provider_ref`, porque en
 * ese momento todavía no existe nada en la pasarela. Acá se completa, y el
 * webhook la pasa a PAID.
 */
async function enlazarCargoDeComida(
  orderId: string,
  providerRef: string,
  method: string,
): Promise<void> {
  await query(
    `UPDATE merchant_charges
        SET provider_ref = $2, method = $3, provider = 'CULQI'
      WHERE order_id = $1 AND status = 'PENDING'`,
    [orderId, providerRef, method],
  )
}

/** El webhook confirmó: la comida está cobrada y el comercio ya tiene su parte. */
async function marcarComidaPagada(providerRef: string): Promise<void> {
  await query(
    `UPDATE merchant_charges
        SET status = 'PAID', paid_at = now()
      WHERE provider_ref = $1 AND status = 'PENDING'`,
    [providerRef],
  )
}

/** El cobro de la comida se cayó. La fila queda para poder reintentar. */
async function marcarComidaFallida(providerRef: string): Promise<void> {
  await query(
    `UPDATE merchant_charges
        SET status = 'FAILED'
      WHERE provider_ref = $1 AND status = 'PENDING'`,
    [providerRef],
  )
}

// ============================================================
// POST /payments/checkout
// ============================================================
// Inicia el pago según el método elegido.
//
// SOLO para pedidos de comercio (`order_kind = 'MERCHANT'`). Un mandado se
// acuerda y se cobra fuera de la app: su fila de `payments` es el registro
// contable de lo que el repartidor cobró en mano, no un cobro con pasarela.
//
// Request:
//   { orderId: string, method: 'TARJETA' | 'YAPE' | 'PLIN' | 'EFECTIVO',
//     token?: string }  // token de CulqiJS (tarjeta o Yape directo)
//
// Response:
//   TARJETA: { chargeId, status }
//   YAPE:    { chargeId, status } (directo) o { qrCode, checkoutUrl } (QR)
//   PLIN:    { qrCode, checkoutUrl }
//   EFECTIVO: { status: 'pending', message: 'Pago acordado fuera de la app' }

router.post('/payments/checkout', requireAuth, async (req: Request, res: Response) => {
  try {
    if (!isCulqiConfigured()) {
      res.status(503).json({ error: 'Pasarela de pagos no configurada.' })
      return
    }

    const { orderId, method, token } = req.body as {
      orderId?: string
      method?: string
      token?: string
    }

    if (!orderId || !method) {
      res.status(400).json({ error: 'Faltan orderId y method.' })
      return
    }

    // Validar método de pago
    const validMethods = ['TARJETA', 'YAPE', 'PLIN', 'EFECTIVO']
    if (!validMethods.includes(method)) {
      res.status(400).json({ error: `Método inválido. Usa: ${validMethods.join(', ')}` })
      return
    }

    // Lo que se cobra es la COMIDA, y solo la comida: `merchant_charges`
    // (ciclo 44). La tarifa de reparto vive en `payments` y se paga en la
    // puerta — cobrarla acá haría que la plataforma le debiera dinero al
    // repartidor, que es justo lo que el split evita.
    const order = await queryOne<{
      id: string
      order_kind: string
      payment_status: string
      item_description: string | null
      client_id: string
      food_total: string | null
      charge_status: string | null
    }>(
      `SELECT o.id, o.order_kind, o.payment_status, o.item_description, o.client_id,
              mc.charged_amount AS food_total, mc.status AS charge_status
         FROM orders o
         LEFT JOIN merchant_charges mc ON mc.order_id = o.id
        WHERE o.id = $1`,
      [orderId],
    )

    if (!order) {
      res.status(404).json({ error: 'Orden no encontrada.' })
      return
    }

    // Verificar que el usuario es el dueño
    if (!req.user || order.client_id !== req.user.userId) {
      res.status(403).json({ error: 'No autorizado.' })
      return
    }

    // La pasarela es del módulo Courier. Un mandado que llegue acá es una app
    // vieja o un cliente modificado: se rechaza en vez de abrir un cobro que
    // el negocio no contempla.
    if (order.order_kind !== 'MERCHANT') {
      res.status(409).json({
        error: 'Los mandados se pagan fuera de la app.',
        code: 'pago_externo',
      })
      return
    }

    // Verificar que no esté ya pagada
    if (order.payment_status === 'paid') {
      res.status(409).json({ error: 'La orden ya fue pagada.' })
      return
    }

    if (order.charge_status === 'PAID') {
      res.status(409).json({ error: 'La comida de este pedido ya fue pagada.' })
      return
    }

    const amountInSoles = Number(order.food_total)
    if (!Number.isFinite(amountInSoles) || amountInSoles <= 0) {
      res.status(409).json({ error: 'La orden no tiene un importe que cobrar.' })
      return
    }
    const amountInCents = Math.round(amountInSoles * 100)
    const description = order.item_description || 'Mandadito'

    // ¿Qué operación Culqi necesitamos?
    let operation = culqiOperationForMethod(method as any, amountInSoles)

    // Yape directo exige un token de la SDK de Yape, que la app no genera: solo
    // tokenizamos tarjetas. Sin token, Yape se cobra por QR, que es el mismo
    // método para el cliente y no depende de esa SDK.
    if (operation === 'charge' && !token && method !== 'TARJETA') {
      if (amountInSoles > culqiConfig.maxWalletAmount) {
        res.status(409).json({
          error: `Yape por QR admite hasta S/ ${culqiConfig.maxWalletAmount}. Paga con tarjeta.`,
          code: 'monto_fuera_de_rango',
        })
        return
      }
      operation = 'order'
    }

    if (operation === 'order' && amountInSoles < culqiConfig.minWalletAmount) {
      res.status(409).json({
        error: `El pago con billetera empieza en S/ ${culqiConfig.minWalletAmount}.`,
        code: 'monto_fuera_de_rango',
      })
      return
    }

    if (operation === null) {
      // EFECTIVO: solo registra el método, el cobro es externo
      await query(
        `UPDATE orders SET payment_method = $1 WHERE id = $2`,
        [method, orderId],
      )
      res.json({
        status: 'pending',
        message: 'Pago acordado fuera de la app.',
        method,
      })
      return
    }

    if (operation === 'charge') {
      // CARGO DIRECTO (tarjeta o Yape directo)
      if (!token) {
        res.status(400).json({ error: 'Se requiere token de CulqiJS.' })
        return
      }

      const charge = await createCharge({
        amount: amountInCents,
        sourceId: token,
        description,
        metadata: { orderId, method },
      })

      // Registrar en DB
      const payment = await registrarPago({
        orderId,
        providerChargeId: charge.id,
        amount: amountInCents,
        method: method as any,
      })
      await enlazarCargoDeComida(orderId, charge.id, method)

      // Si el cargo fue aprobado inmediatamente (tarjeta sin 3DS)
      if (charge.paid) {
        await confirmarPago(charge.id)
        await marcarComidaPagada(charge.id)
        await actualizarEstadoPedido(orderId, 'paid')
        // Recién ahora el pedido llega a la cocina.
        await anunciarPedidoPagado(orderId)
      }

      res.json({
        chargeId: charge.id,
        status: charge.paid ? 'paid' : 'pending',
        paymentId: payment.id,
        outcome: charge.outcome,
      })
      return
    }

    if (operation === 'order') {
      // ORDEN DE PAGO (QR para Yape/Plin)
      const order_result = await createOrder({
        amount: amountInCents,
        description,
        clientReference: orderId,
        expirationMinutes: 30,
      })

      // Registrar en DB
      const payment = await registrarPago({
        orderId,
        providerChargeId: order_result.id,
        amount: amountInCents,
        method: method as any,
      })
      await enlazarCargoDeComida(orderId, order_result.id, method)

      res.json({
        orderId: order_result.id,
        qrCode: order_result.qr_code,
        checkoutUrl: order_result.checkout_url,
        expiresAt: order_result.expiration_date
          ? new Date(order_result.expiration_date).toISOString()
          : null,
        paymentId: payment.id,
        status: 'pending',
      })
      return
    }
  } catch (err) {
    console.error('[payments/checkout]', err)
    res.status(500).json({ error: 'No se pudo iniciar el pago.' })
  }
})

// ============================================================
// POST /webhooks/culqi
// ============================================================
// Recibe notificaciones de Culqi. Verifica Basic Auth.
//
// Culqi usa Basic Authentication para webhooks:
//   Authorization: Basic base64(username:password)
//
// Eventos importantes:
//   - charge.creation.succeeded → pago aprobado
//   - charge.creation.failed → pago rechazado
//   - order.status.changed → orden QR pagada o expirada

router.post('/webhooks/culqi', async (req: Request, res: Response) => {
  try {
    // Verificar Basic Authentication
    const authHeader = req.headers.authorization as string
    if (!authHeader || !authHeader.startsWith('Basic ')) {
      console.error('[webhook-culqi] Authorization header faltante')
      res.status(401).json({ error: 'Unauthorized' })
      return
    }

    const webhookUser = process.env.CULQI_WEBHOOK_USER ?? ''
    const webhookPass = process.env.CULQI_WEBHOOK_PASS ?? ''

    if (!webhookUser || !webhookPass) {
      console.error('[webhook-culqi] CULQI_WEBHOOK_USER/CULQI_WEBHOOK_PASS no configurados')
      res.status(500).json({ error: 'Webhook auth not configured' })
      return
    }

    const encoded = authHeader.slice(6) // Remove "Basic "
    const decoded = Buffer.from(encoded, 'base64').toString()
    const [username, password] = decoded.split(':')

    if (username !== webhookUser || password !== webhookPass) {
      console.error('[webhook-culqi] Credenciales inválidas')
      res.status(401).json({ error: 'Unauthorized' })
      return
    }

    const event = req.body
    const eventType = event?.type
    const eventData = event?.data?.object

    console.log(`[webhook-culqi] Evento: ${eventType}`, eventData?.id)

    if (!eventType || !eventData) {
      res.status(400).json({ error: 'Invalid event payload' })
      return
    }

    // Guardar ANTES de procesar, como pide el ciclo 44: si el handler se cae a
    // mitad, el evento crudo queda en `payment_events` y se puede reprocesar
    // sin pedirle nada a la pasarela.
    //
    // Y de paso da la idempotencia: las pasarelas reintentan, y el mismo evento
    // puede llegar dos veces. Hasta hoy lo salvaba que `confirmarPago` filtra
    // por `status = 'PENDING'`, pero cualquier efecto que se añada al handler
    // —un push, un asiento contable— se ejecutaría por duplicado.
    //
    // La clave es el id del evento si Culqi lo manda; si no, el del objeto más
    // el tipo, que identifica igual de bien "este cargo, este desenlace".
    const eventId = String(event?.id ?? `${eventType}:${eventData?.id ?? 'sin-id'}`)
    const esNuevo = await registrarEventoWebhook('CULQI', eventId, event)
    if (!esNuevo) {
      console.log(`[webhook-culqi] Evento repetido, ignorado: ${eventId}`)
      res.json({ received: true, duplicate: true })
      return
    }

    // Prosegún el tipo de evento
    switch (eventType) {
      case 'charge.creation.succeeded': {
        const chargeId = eventData.id
        const orderId = eventData.metadata?.orderId

        if (orderId) {
          await confirmarPago(chargeId)
          await marcarComidaPagada(chargeId)
          await actualizarEstadoPedido(orderId, 'paid')
          // La cocina se entera acá y no antes: sin pago no hay pedido.
          await anunciarPedidoPagado(orderId)
          console.log(`[webhook-culqi] Pago confirmado: ${chargeId} → orden ${orderId}`)
        }
        break
      }

      case 'charge.creation.failed': {
        const chargeId = eventData.id
        const orderId = eventData.metadata?.orderId

        await marcarPagoFallido(chargeId, eventData.outcome?.merchant_message)
        await marcarComidaFallida(chargeId)

        if (orderId) {
          await actualizarEstadoPedido(orderId, 'payment_failed')
          console.log(`[webhook-culqi] Pago fallido: ${chargeId} → orden ${orderId}`)
        }
        break
      }

      case 'order.status.changed': {
        const culqiOrderId = eventData.id
        const orderRef = eventData.client_reference
        const orderStatus = eventData.status

        if (orderRef && orderStatus === 'paid') {
          // Buscar el payment por provider_charge_id
          const payment = await queryOne<{ id: string }>(
            `SELECT id FROM payments WHERE provider_payment_id = $1`,
            [culqiOrderId],
          )

          if (payment) {
            await confirmarPago(culqiOrderId)
            await marcarComidaPagada(culqiOrderId)
            await actualizarEstadoPedido(orderRef, 'paid')
            await anunciarPedidoPagado(orderRef)
            console.log(`[webhook-culqi] Orden QR pagada: ${culqiOrderId} → orden ${orderRef}`)
          }
        } else if (orderRef && orderStatus === 'expired') {
          await marcarPagoFallido(culqiOrderId, 'QR expirado')
          await marcarComidaFallida(culqiOrderId)
          console.log(`[webhook-culqi] Orden QR expirada: ${culqiOrderId}`)
        }
        break
      }

      default:
        console.log(`[webhook-culqi] Evento no manejado: ${eventType}`)
    }

    // Siempre responder 200 a Culqi para confirmar recepción
    res.json({ received: true })
  } catch (err) {
    console.error('[webhook-culqi]', err)
    res.status(400).json({ error: 'Webhook processing error' })
  }
})

// ============================================================
// GET /payments/:orderId/status
// ============================================================
// Consulta el estado de un pago. Útil para polling desde la app.

router.get('/payments/:orderId/status', requireAuth, async (req: Request, res: Response) => {
  try {
    const { orderId } = req.params

    const order = await queryOne<{
      id: string
      payment_status: string
      client_id: string
    }>(
      `SELECT id, payment_status, client_id FROM orders WHERE id = $1`,
      [orderId],
    )

    if (!order) {
      res.status(404).json({ error: 'Orden no encontrada.' })
      return
    }

    if (!req.user || order.client_id !== req.user.userId) {
      res.status(403).json({ error: 'No autorizado.' })
      return
    }

    // Buscar el último pago asociado
    const payment = await queryOne<{
      id: string
      status: string
      total_amount: string
      provider_payment_id: string
    }>(
      `SELECT id, status, total_amount, provider_payment_id
       FROM payments WHERE order_id = $1
       ORDER BY created_at DESC LIMIT 1`,
      [orderId],
    )

    res.json({
      orderId,
      paymentStatus: order.payment_status,
      payment: payment
        ? {
            id: payment.id,
            status: payment.status,
            amount: Number(payment.total_amount),
            providerId: payment.provider_payment_id,
          }
        : null,
    })
  } catch (err) {
    console.error('[payments/status]', err)
    res.status(500).json({ error: 'Error al consultar estado.' })
  }
})

export default router
