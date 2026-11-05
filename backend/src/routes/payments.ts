// ============================================================
// Rutas de pago — la comida de Courier con Mercado Pago Split 1:1
// ============================================================
// GET  /payments/config?orderId=   → llave pública del comercio del pedido
// POST /payments/checkout          → Yape (cobro inmediato) o tarjeta (Checkout Pro)
// GET  /payments/:orderId/status   → estado; concilia con Mercado Pago si sigue pendiente
// POST /webhooks/mercadopago       → avisos de pagos y de (des)autorizaciones
// GET  /pagos/retorno              → vuelta del Checkout Pro a la app
//
// Todo cobro se crea con el token DEL COMERCIO: el dinero entra a su cuenta de
// Mercado Pago y nunca a la de Mandaditos. Culqi quedó descartado porque no
// tiene split y cobrar ventas ajenas con una sola cuenta incumple su contrato.

import { Router, Request, Response } from 'express'
import { createHmac, timingSafeEqual } from 'crypto'
import { requireAuth } from '../middleware/auth'
import { queryOne, query } from '../db'
import { aplicarPago, conciliarPedido } from '../services/cobroComercio'
import { mpConfig, publicApiUrl, isMercadoPagoConfigured } from '../config/mercadopago'
import { credencialesDeCobro, verificarCuentasPorAviso } from '../services/merchantPaymentAccounts'
import { crearPagoYape, crearPreferencia, obtenerPago, MercadoPagoError } from '../services/mercadoPago'
import { registrarEventoWebhook } from '../services/merchantPayments'
import { codigoDePago, CONFIRMAR_PAGO_MINUTOS } from '../services/pagoManual'
import { marcarInicioDePago, promoReservadaHasta } from '../services/promoPlazo'

const router = Router()

/** Los dos medios que se cobran en la app. Plin no existe en Mercado Pago Perú. */
const METODOS = ['YAPE', 'TARJETA'] as const
type Metodo = (typeof METODOS)[number]

interface PedidoCobrable {
  id: string
  order_kind: string
  payment_status: string | null
  item_description: string | null
  client_id: string
  merchant_id: string | null
  merchant_name: string | null
  food_total: string | null
  charge_status: string | null
  provider_ref: string | null
  email: string
  provider: string | null
  proof_uploaded_at: Date | null
  confirm_deadline_at: Date | null
  payment_qr_file_name: string | null
  payment_qr_holder: string | null
  payment_qr_phone: string | null
}

async function leerPedido(orderId: string): Promise<PedidoCobrable | null> {
  return queryOne<PedidoCobrable>(
    `SELECT o.id, o.order_kind, o.payment_status, o.item_description, o.client_id,
            o.merchant_id, m.name AS merchant_name,
            mc.charged_amount AS food_total, mc.status AS charge_status, mc.provider_ref,
            u.email, mc.provider, mc.proof_uploaded_at, mc.confirm_deadline_at,
            m.payment_qr_file_name, m.payment_qr_holder, m.payment_qr_phone
       FROM orders o
       JOIN users u ON u.id = o.client_id
       LEFT JOIN merchants m ON m.id = o.merchant_id
       LEFT JOIN merchant_charges mc ON mc.order_id = o.id
      WHERE o.id = $1`,
    [orderId],
  )
}

/**
 * Mercado Pago pide una descripción corta y la del pedido es el resumen del
 * carrito, que con tres platos ya es larga. Se titula con el comercio, que es
 * lo que el cliente reconoce en su estado de cuenta.
 */
function tituloDelCobro(p: PedidoCobrable): string {
  const base = p.merchant_name ? `Pedido en ${p.merchant_name}` : 'Pedido Mandaditos'
  return base.length <= 60 ? base : `${base.slice(0, 59)}…`
}

function notificationUrl(merchantId: string): string {
  // El comercio viaja en la URL: el aviso solo trae el id del pago, y para
  // consultarlo hace falta el token de quien lo cobró.
  return `${publicApiUrl()}/webhooks/mercadopago?m=${encodeURIComponent(merchantId)}`
}

// ============================================================
// GET /payments/config?orderId=
// ============================================================
// La llave pública con la que la app genera el token de Yape. Es la DEL
// COMERCIO del pedido, no una de Mandaditos: el token tiene que pertenecer a la
// cuenta que va a cobrar.

router.get('/payments/config', requireAuth, async (req: Request, res: Response) => {
  try {
    const orderId = typeof req.query.orderId === 'string' ? req.query.orderId : ''
    if (!orderId) {
      res.status(400).json({ error: 'Falta orderId.' })
      return
    }
    const pedido = await leerPedido(orderId)
    if (!pedido || pedido.client_id !== req.user!.userId || !pedido.merchant_id) {
      res.status(404).json({ error: 'Orden no encontrada.' })
      return
    }
    // Ciclo 81: el comercio cobra con su propio QR de Yape. Se entrega lo que el
    // cliente necesita para pagarle directo; la captura va por `manual-proof`.
    if (pedido.provider === 'QR_MANUAL') {
      if (!pedido.payment_qr_file_name) {
        res.status(409).json({ error: 'Este comercio todavía no recibe pagos en la app.', code: 'comercio_sin_cobro' })
        return
      }
      const base = publicApiUrl() || `${req.protocol}://${req.get('host')}`
      // Plan 92: abrir el QR antes del plazo cuenta como empezar a pagar y da
      // la gracia para subir la captura. Se lee el monto DESPUÉS: si la promo
      // ya venció, el QR muestra el precio completo.
      const promoHasta = pedido.payment_status === 'paid' ? null : await marcarInicioDePago(pedido.id)
      const vigente = (await leerPedido(pedido.id)) ?? pedido
      res.json({
        provider: 'QR_MANUAL',
        promoPayUntil: promoHasta?.toISOString() ?? null,
        qrUrl: `${base}/merchant-images/${pedido.payment_qr_file_name}`,
        holder: pedido.payment_qr_holder,
        phone: pedido.payment_qr_phone,
        amount: Number(vigente.food_total),
        code: codigoDePago(pedido.id),
        confirmMinutes: CONFIRMAR_PAGO_MINUTOS,
      })
      return
    }
    const cred = isMercadoPagoConfigured() ? await credencialesDeCobro(pedido.merchant_id) : null
    if (!cred) {
      res.status(409).json({ error: 'Este comercio todavía no recibe pagos en la app.', code: 'comercio_sin_cobro' })
      return
    }
    res.json({
      provider: 'MERCADOPAGO',
      publicKey: cred.publicKey,
      methods: METODOS,
      promoPayUntil: (await promoReservadaHasta(pedido.id))?.toISOString() ?? null,
    })
  } catch (err) {
    console.error('[payments/config]', err)
    res.status(500).json({ error: 'No se pudo preparar el pago.' })
  }
})

// ============================================================
// POST /payments/checkout
// ============================================================
// { orderId, method: 'YAPE', yapeToken }  → { status: 'paid' | 'pending', paymentId }
// { orderId, method: 'TARJETA' }          → { status: 'pending', checkoutUrl }
//
// SOLO pedidos de comercio. Un mandado se acuerda y se paga fuera de la app.
// Se cobra SOLO la comida (`merchant_charges`); la tarifa de reparto se paga en
// la puerta.

router.post('/payments/checkout', requireAuth, async (req: Request, res: Response) => {
  try {
    if (!isMercadoPagoConfigured()) {
      res.status(503).json({ error: 'Pasarela de pagos no configurada.' })
      return
    }

    const { orderId, method, yapeToken, expectedAmount } = req.body as {
      orderId?: string
      method?: string
      yapeToken?: string
      /** Lo que la app le está mostrando al cliente. Sin él (app vieja) no se compara. */
      expectedAmount?: number
    }
    if (!orderId || !method || !METODOS.includes(method as Metodo)) {
      res.status(400).json({ error: `Faltan orderId y method (${METODOS.join(' o ')}).` })
      return
    }

    const pedido = await leerPedido(orderId)
    if (!pedido) {
      res.status(404).json({ error: 'Orden no encontrada.' })
      return
    }
    if (pedido.client_id !== req.user!.userId) {
      res.status(403).json({ error: 'No autorizado.' })
      return
    }
    if (pedido.order_kind !== 'MERCHANT' || !pedido.merchant_id) {
      res.status(409).json({ error: 'Los mandados se pagan fuera de la app.', code: 'pago_externo' })
      return
    }
    if (pedido.payment_status === 'paid' || pedido.charge_status === 'PAID') {
      res.status(409).json({ error: 'Este pedido ya está pagado.', code: 'ya_pagado' })
      return
    }
    if (pedido.provider === 'QR_MANUAL') {
      res.status(409).json({
        error: 'Este local cobra con su QR de Yape: paga y sube la captura.',
        code: 'cobro_manual',
      })
      return
    }

    // Plan 92: pedir el cobro antes del plazo abre la gracia de la promo. Va
    // antes de leer el monto, y el monto se relee: si la promo venció justo
    // ahora, se cobra (o se rechaza) con el precio vigente, nunca con el viejo.
    const promoHasta = await marcarInicioDePago(orderId)
    const vigente = (await leerPedido(orderId)) ?? pedido
    const monto = Number(vigente.food_total)
    if (
      typeof expectedAmount === 'number' &&
      Number.isFinite(expectedAmount) &&
      Math.abs(expectedAmount - monto) > 0.005
    ) {
      // Nunca se cobra un monto distinto del que el cliente está viendo: si la
      // promo venció entre medio, primero tiene que ver el precio nuevo.
      res.status(409).json({
        error: `La promoción venció. Tu pedido ahora cuesta S/ ${monto.toFixed(2)}.`,
        code: 'monto_cambio',
        amount: monto,
      })
      return
    }
    if (!Number.isFinite(monto) || monto <= 0) {
      res.status(409).json({ error: 'El pedido no tiene un importe que cobrar.' })
      return
    }

    const cred = await credencialesDeCobro(pedido.merchant_id)
    if (!cred) {
      res.status(409).json({ error: 'Este comercio todavía no recibe pagos en la app.', code: 'comercio_sin_cobro' })
      return
    }

    // Un intento anterior fallido deja la fila en FAILED; el nuevo la reabre.
    await query(
      `UPDATE merchant_charges SET status = 'PENDING', method = $2, provider = 'MERCADOPAGO'
        WHERE order_id = $1 AND status IN ('PENDING','FAILED')`,
      [orderId, method],
    )

    if (method === 'YAPE') {
      if (!yapeToken) {
        res.status(400).json({ error: 'Falta el código de Yape.' })
        return
      }
      const pago = await crearPagoYape(cred.accessToken, {
        yapeToken,
        amount: monto,
        description: tituloDelCobro(pedido),
        payerEmail: pedido.email,
        externalReference: orderId,
        notificationUrl: notificationUrl(pedido.merchant_id),
      })
      const resultado = await aplicarPago(orderId, pago, cred.mpUserId)
      if (resultado === 'failed') {
        res.status(402).json({ error: mensajeDeRechazo(pago.status_detail), code: 'pago_rechazado' })
        return
      }
      res.json({ status: resultado === 'paid' ? 'paid' : 'pending', paymentId: String(pago.id) })
      return
    }

    // TARJETA: Checkout Pro. La app abre la página de Mercado Pago y vuelve por
    // `/pagos/retorno`; la confirmación llega por webhook o por la conciliación.
    const pref = await crearPreferencia(cred.accessToken, {
      title: tituloDelCobro(pedido),
      amount: monto,
      payerEmail: pedido.email,
      externalReference: orderId,
      notificationUrl: notificationUrl(pedido.merchant_id),
      returnUrl: `${publicApiUrl()}/pagos/retorno?orderId=${encodeURIComponent(orderId)}`,
      // Plan 92: con la promo reservada, el link vence cuando vence la reserva.
      // Así Mercado Pago no deja pagar el precio con promo después.
      expiresAt: new Date(
        Math.min(Date.now() + mpConfig.checkoutTtlMinutes * 60_000, promoHasta?.getTime() ?? Infinity),
      ),
    })
    res.json({
      status: 'pending',
      checkoutUrl: mpConfig.testMode ? pref.sandbox_init_point : pref.init_point,
    })
  } catch (err) {
    console.error('[payments/checkout]', err)
    if (err instanceof MercadoPagoError && err.status >= 400 && err.status < 500) {
      // Un token de Yape vencido o mal escrito es lo más común acá.
      res.status(402).json({
        error: 'Mercado Pago no aceptó el pago. Revisa los datos e inténtalo otra vez.',
        code: 'pago_rechazado',
      })
      return
    }
    res.status(500).json({ error: 'No se pudo iniciar el pago.' })
  }
})

/** `status_detail` de Mercado Pago → texto para el comprador. */
function mensajeDeRechazo(detalle: string | undefined): string {
  switch (detalle) {
    case 'cc_rejected_insufficient_amount':
      return 'No tienes saldo suficiente.'
    case 'cc_amount_rate_limit_exceeded':
      return 'Superaste el límite de tu Yape. Prueba con otro medio de pago.'
    case 'cc_rejected_bad_filled_security_code':
    case 'cc_rejected_form_error':
      return 'El código de aprobación no es correcto o ya venció. Genera otro en tu app de Yape.'
    case 'cc_rejected_max_attempts':
      return 'Demasiados intentos. Espera un momento antes de volver a probar.'
    case 'cc_rejected_call_for_authorize':
      return 'Tu banco necesita autorizar este pago. Comunícate con él o prueba con otro medio.'
    default:
      return 'El pago fue rechazado. Prueba con otro medio de pago.'
  }
}

// ============================================================
// GET /payments/:orderId/status
// ============================================================
// Lo consulta el polling de la app. Si el pedido sigue pendiente, pregunta a
// Mercado Pago (`conciliarPedido`, como mucho una vez cada 5 s por pedido).

router.get('/payments/:orderId/status', requireAuth, async (req: Request, res: Response) => {
  try {
    const orderId = String(req.params.orderId)
    let pedido = await leerPedido(orderId)
    if (!pedido) {
      res.status(404).json({ error: 'Orden no encontrada.' })
      return
    }
    if (pedido.client_id !== req.user!.userId) {
      res.status(403).json({ error: 'No autorizado.' })
      return
    }

    if (
      pedido.order_kind === 'MERCHANT' &&
      pedido.payment_status !== 'paid' &&
      pedido.provider !== 'QR_MANUAL' &&
      pedido.merchant_id
    ) {
      await conciliarPedido(pedido.id, pedido.merchant_id).catch((err) =>
        console.error('[payments/status] conciliar:', err.message),
      )
      pedido = (await leerPedido(orderId)) ?? pedido
    }

    const promoHasta = await promoReservadaHasta(orderId)
    res.json({
      orderId,
      paymentStatus: pedido.payment_status,
      // Plan 92: hasta cuándo se mantiene la promo si no se paga (null = no
      // hay promo reservada, o ya venció o ya se pagó).
      promoPayUntil: promoHasta?.toISOString() ?? null,
      payment: pedido.charge_status
        ? {
            status: pedido.charge_status,
            amount: Number(pedido.food_total),
            providerId: pedido.provider_ref,
            provider: pedido.provider,
            // QR manual: desde cuándo espera y hasta cuándo puede confirmar el local.
            proofUploadedAt: pedido.proof_uploaded_at?.toISOString() ?? null,
            confirmDeadline: pedido.confirm_deadline_at?.toISOString() ?? null,
          }
        : null,
    })
  } catch (err) {
    console.error('[payments/status]', err)
    res.status(500).json({ error: 'Error al consultar estado.' })
  }
})

// ============================================================
// POST /webhooks/mercadopago?m=<merchantId>
// ============================================================
// Mercado Pago avisa que algo cambió; no dice qué. Por eso el aviso no se cree:
// se valida la firma si viene, y el pago se LEE de la API con el token del
// comercio. Un aviso falso, como mucho, provoca una consulta.

/**
 * Firma `x-signature: ts=…,v1=…` sobre el manifiesto
 * `id:<data.id>;request-id:<x-request-id>;ts:<ts>;` con HMAC-SHA256 y la clave
 * secreta de la aplicación. Los campos que no vienen se omiten del manifiesto.
 */
export function firmaValida(
  header: string | undefined,
  requestId: string | undefined,
  dataId: string | undefined,
  secret: string,
): boolean {
  if (!header || !secret) return false
  const partes: Record<string, string> = {}
  for (const p of header.split(',')) {
    const [k, ...v] = p.split('=')
    if (k) partes[k.trim()] = v.join('=').trim()
  }
  if (!partes.ts || !partes.v1) return false
  const manifiesto =
    (dataId ? `id:${dataId.toLowerCase()};` : '') +
    (requestId ? `request-id:${requestId};` : '') +
    `ts:${partes.ts};`
  const esperado = createHmac('sha256', secret).update(manifiesto).digest('hex')
  const a = Buffer.from(esperado)
  const b = Buffer.from(partes.v1)
  return a.length === b.length && timingSafeEqual(a, b)
}

router.post('/webhooks/mercadopago', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, any>
  const tipo = String(body.type ?? body.topic ?? req.query.type ?? req.query.topic ?? '')
  const dataId =
    (typeof req.query['data.id'] === 'string' ? req.query['data.id'] : undefined) ??
    (body.data?.id != null ? String(body.data.id) : undefined)

  // Una firma presente y mala es un aviso falsificado. Sin firma (avisos por
  // `notification_url` que no la traen) se sigue, porque nada se aplica sin
  // leer el pago de la API.
  const header = req.get('x-signature')
  if (header && mpConfig.webhookSecret && !firmaValida(header, req.get('x-request-id'), dataId, mpConfig.webhookSecret)) {
    console.error('[webhook-mp] Firma inválida')
    res.status(401).json({ error: 'Unauthorized' })
    return
  }

  // Mercado Pago espera la respuesta en 22 s y reintenta si no llega. Se
  // contesta primero y se procesa después: la consulta a su API no tiene por
  // qué comerse ese plazo.
  res.status(200).json({ received: true })

  try {
    const eventId = String(body.id ?? `${tipo}:${dataId ?? 'sin-id'}:${body.action ?? ''}`)
    const esNuevo = await registrarEventoWebhook('MERCADOPAGO', eventId, body)
    if (!esNuevo) return

    if (tipo === 'mp-connect') {
      // Autorizar ya se registra en el callback del OAuth; lo que importa acá es
      // detectar a quien la QUITÓ. Los ids del aviso son solo pistas: la forma
      // no está documentada, y se verifica cada token contra Mercado Pago.
      if (String(body.action ?? '').endsWith('.authorized')) return
      const pistas = [body.user_id, body.data?.user_id, body.data?.id]
        .filter((v) => v != null)
        .map(String)
      const n = await verificarCuentasPorAviso(pistas)
      console.log(`[webhook-mp] mp-connect ${body.action ?? ''}: ${n} cuenta(s) revocada(s)`)
      return
    }

    if (tipo !== 'payment' || !dataId) return

    const merchantId = typeof req.query.m === 'string' ? req.query.m : ''
    if (!merchantId) {
      console.warn(`[webhook-mp] Pago ${dataId} sin comercio en la URL; lo resolverá la conciliación`)
      return
    }
    const cred = await credencialesDeCobro(merchantId)
    if (!cred) return

    const pago = await obtenerPago(cred.accessToken, dataId)
    const orderId = pago.external_reference
    if (!orderId) return

    // El comercio de la URL lo puso este servidor, pero se comprueba igual que el
    // pedido sea suyo antes de tocar nada.
    const pedido = await queryOne<{ merchant_id: string | null }>(
      `SELECT merchant_id FROM orders WHERE id = $1`,
      [orderId],
    )
    if (pedido?.merchant_id !== merchantId) return

    const resultado = await aplicarPago(orderId, pago, cred.mpUserId)
    console.log(`[webhook-mp] Pago ${pago.id} ${pago.status} → pedido ${orderId}: ${resultado}`)
  } catch (err) {
    console.error('[webhook-mp]', err)
  }
})

// ============================================================
// GET /pagos/retorno?orderId=
// ============================================================
// Mercado Pago vuelve acá al terminar el Checkout Pro. Se reenvía a la app por
// su esquema; el navegador del sistema lo detecta y se cierra solo. La
// confirmación NO sale de los parámetros que trae la URL —se pueden escribir a
// mano—: la app consulta el estado al volver.

router.get('/pagos/retorno', (req: Request, res: Response) => {
  const orderId = typeof req.query.orderId === 'string' ? req.query.orderId : ''
  const destino = `mandaditos://pago?orderId=${encodeURIComponent(orderId)}`
  // 302 y no solo meta-refresh: Chrome deja saltar a un esquema propio cuando
  // viene de una redirección iniciada por el usuario, y a veces frena el
  // refresh automático. La página queda de respaldo con el enlace.
  res
    .status(302)
    .location(destino)
    .type('html')
    .send(
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
        `<meta http-equiv="refresh" content="0;url=${destino}"><title>Volviendo a Mandaditos</title>` +
        `<body style="font-family:sans-serif;text-align:center;padding:3rem 1rem">` +
        `<p>Volviendo a Mandaditos…</p><p><a href="${destino}">Toca aquí si no vuelves solo</a></p></body>`,
    )
})

export default router
