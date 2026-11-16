import { MIN_FEE } from '../config/pricing'
import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { query, queryOne } from '../db'
import { requireAuth, requireRole } from '../middleware/auth'
import { requireMerchantMember } from '../middleware/merchant'
import { deliveryCodeLimiter } from '../middleware/rateLimit'
import { BUSINESS_TIMEZONE } from '../config/merchants'
import {
  CheckoutRechazado,
  checkoutMerchant,
  previewCheckout,
  tableroMerchant,
  marcarListo,
  reportarIncidente,
  generarCodigoRecojo,
  verificarCodigoRecojo,
} from '../services/merchantOrders'

import { confirmCourierDestination } from '../services/courierDestination'
import { notifyMerchant } from '../services/notifications'

const router = Router()

// ============================================================
// MANDADITOS SAC - Pedidos de comercio (ciclo 44)
// ============================================================
// Tres audiencias en un archivo, separadas por el prefijo:
//
//   /merchants/:id/checkout        el CLIENTE paga su carrito
//   /orders/:id/pickup-code        el REPARTIDOR pide el código que muestra al recoger
//   /merchant/:merchantId/...      el PANEL del comercio: tablero y cocina
//
// El checkout es un POST y no un PUT a un pedido existente porque el pedido
// nace en cocina — no hay borrador que editar. Nace con `payment_status`
// 'pending': el cobro va después por `POST /payments/checkout` y lo confirma
// Mercado Pago. Y el código de recojo
// lo genera el panel al marcar LISTO: el repartidor no puede pedirlo él, o un
// repartidor sin pedido podría generar códigos de locales ajenos.
//
// El negocio vive en `services/merchantOrders.ts`; acá solo se traduce su
// `CheckoutRechazado` a un 409 con `code` — la app distingue motivos como
// `menu_changed` o `fuera_de_radio` y los pinta en ámbar, no en rojo.

// ============================================================
// CHECKOUT — lo que paga el cliente
// ============================================================

const checkoutSchema = z.object({
  deliveryAddress: z.string().trim().min(5).max(300).optional(),
  deliveryLat: z.number().min(-90).max(90).optional(),
  deliveryLng: z.number().min(-180).max(180).optional(),
  // Sin EFECTIVO: la comida se prepaga. Un comercio no recibe pedidos sin
  // pagar —ni en el tablero ni por aviso—, así que un pedido en efectivo se
  // quedaría muerto sin llegar nunca a la cocina. El reparto sí se paga en la
  // puerta, pero eso no pasa por acá.
  // Sin PLIN: Mercado Pago no lo ofrece en Perú (ciclo 81).
  paymentMethod: z.enum(['YAPE', 'TARJETA']),
  expectedFoodTotal: z.number().finite().min(0).optional(),
  // La versión que vio el carrito. Si la carta cambió, 409 con el diff.
  menuVersion: z.number().int().min(1),
  // Plan 84: la carta desde la que pidió. Sin ella, se deduce como antes.
  menuListId: z.string().uuid().optional(),
  items: z
    .array(
      z.object({
        itemId: z.string().uuid(),
        quantity: z.number().int().min(1).max(99),
        note: z.string().trim().max(300).optional(),
        options: z
          .array(z.object({ groupId: z.string().uuid(), optionId: z.string().uuid() }))
          .max(30)
          .optional(),
      }),
    )
    .min(1)
    .max(50),
})

/**
 * Pagar el carrito de un comercio.
 *
 * El servidor calcula SIEMPRE los precios: el body lleva `{itemId, quantity,
 * note, options}` y ningún importe. Un carrito que mandara precios sería un
 * cliente modificado cobrando a S/0.10 — los montos salen de la carta actual.
 *
 * El comercio se valida dentro del checkout (activo, abierto, sin pausa), con
 * la misma lógica que el catálogo: esta ruta no duplica esa comprobación.
 */
const destinationSchema = z.object({
  deliveryFee: z.number().finite().min(MIN_FEE),
  deliveryAddress: z.string().trim().min(5).max(300),
  deliveryLat: z.number().finite().min(-90).max(90),
  deliveryLng: z.number().finite().min(-180).max(180),
})
router.post('/orders/:id/courier-delivery', requireAuth, async (req: Request, res: Response) => {
  const parsed = destinationSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json({error:'Confirma una dirección válida en el mapa.'}); return }
  try { res.json(await confirmCourierDestination(String(req.params.id),req.user!.userId,parsed.data)) }
  catch(error) {
    if(error instanceof CheckoutRechazado) { res.status(409).json({error:error.message,code:error.codigo}); return }
    console.error('[Courier] destination:',error)
    res.status(500).json({error:'No pudimos confirmar el destino.'})
  }
})

router.post('/merchants/:id/checkout-preview', requireAuth, async (req: Request, res: Response) => {
  const parsed = checkoutSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Carrito inválido' }); return }
  try {
    res.json(await previewCheckout({ merchantId: String(req.params.id), ...parsed.data }, req.user!.userId))
  } catch (err) {
    if (err instanceof CheckoutRechazado) {
      res.status(409).json({ error: err.message, code: err.codigo, ...(err.detalle ?? {}) }); return
    }
    console.error('[MerchantOrders] preview error:', err)
    res.status(500).json({ error: 'No pudimos calcular el pedido' })
  }
})

router.post('/merchants/:id/checkout', requireAuth, async (req: Request, res: Response) => {
  const merchantId = typeof req.params.id === 'string' ? req.params.id : undefined
  if (!merchantId) {
    res.status(400).json({ error: 'Falta el comercio' })
    return
  }
  const parsed = checkoutSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Carrito inválido' })
    return
  }

  try {
    const resultado = await checkoutMerchant({ merchantId, ...parsed.data }, req.user!.userId)
    res.status(201).json(resultado)
  } catch (err) {
    if (err instanceof CheckoutRechazado) {
      res.status(409).json({ error: err.message, code: err.codigo, ...(err.detalle ?? {}) })
      return
    }
    console.error('[MerchantOrders] checkout error:', err)
    res.status(500).json({ error: 'No pudimos registrar el pedido' })
  }
})

// ============================================================
// CÓDIGO DE RECOJO — lo muestra el repartidor, lo ingresa el local
// ============================================================

/**
 * El repartidor asignado pide su código para mostrárselo al local. Se devuelve
 * una sola vez (solo se guarda el hash); pedir otro invalida el anterior.
 */
router.post(
  '/orders/:id/pickup-code',
  requireAuth,
  requireRole('DRIVER'),
  async (req: Request, res: Response) => {
    try {
      const r = await generarCodigoRecojo(String(req.params.id), req.user!.userId)
      if (!r.ok) {
        const mensajes = {
          no_encontrado: 'Pedido no encontrado',
          no_es_tuyo: 'Este pedido no es tuyo',
          ya_recogido: 'El local ya te entregó este pedido',
          mal_estado: 'El código de recojo es para cuando llegas al local a recoger',
        } as const
        res.status(r.error === 'no_es_tuyo' ? 403 : 409).json({ error: mensajes[r.error!], code: r.error })
        return
      }
      res.status(201).json({ code: r.pickupCode, expiresAt: r.expiresAt })
    } catch (err) {
      console.error('[MerchantOrders] pickup-code error:', err)
      res.status(500).json({ error: 'No pudimos generar el código' })
    }
  },
)

// ============================================================
// PANEL — la cocina. Una línea protege todo lo de abajo.
// ============================================================
router.use('/merchant/:merchantId', requireAuth, requireMerchantMember)

// ============================================================
// CALIFICACIONES DEL COMERCIO
// ============================================================

const reviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(500).optional(),
})

/**
 * El cliente califica el LOCAL de un pedido de comercio (2026-11-15).
 *
 * Antes esta ruta colgaba de `/merchant/:merchantId/...`, detrás de
 * `requireMerchantMember`: un cliente nunca pasaba (404) y además tomaba el
 * comercio de la URL. Ahora cuelga del pedido y el comercio sale del pedido.
 * Solo el dueño, una vez (UNIQUE en `merchant_reviews.order_id`) y con el pedido
 * entregado. La del repartidor es aparte (`POST /orders/:id/review`).
 */
router.post('/orders/:id/merchant-review', requireAuth, async (req: Request, res: Response) => {
  const parsed = reviewSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Calificación inválida (rating 1-5, comment opcional ≤500)' })
    return
  }
  try {
    const pedido = await queryOne<{ id: string; client_id: string; order_kind: string; status: string; merchant_id: string | null }>(
      `SELECT id, client_id, order_kind, status, merchant_id FROM orders WHERE id = $1`,
      [req.params.id],
    )
    if (!pedido || pedido.client_id !== req.user!.userId) {
      res.status(404).json({ error: 'Pedido no encontrado' })
      return
    }
    if (pedido.order_kind !== 'MERCHANT' || !pedido.merchant_id) {
      res.status(409).json({ error: 'Este pedido no es de un comercio', code: 'not_merchant' })
      return
    }
    if (!['DELIVERED', 'COMPLETED_CONFIRMED'].includes(pedido.status)) {
      res.status(409).json({ error: 'Podrás calificar al local cuando recibas tu pedido', code: 'not_completed' })
      return
    }
    const fila = await queryOne<{ id: string }>(
      `INSERT INTO merchant_reviews (order_id, merchant_id, client_id, rating, comment)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (order_id) DO NOTHING
       RETURNING id`,
      [pedido.id, pedido.merchant_id, req.user!.userId, parsed.data.rating, parsed.data.comment || null],
    )
    if (!fila) {
      res.status(409).json({ error: 'Ya calificaste este pedido', code: 'review_exists' })
      return
    }
    res.status(201).json({ ok: true })
    notifyMerchant(
      pedido.merchant_id,
      `Nueva calificación: ${'★'.repeat(parsed.data.rating)}${'☆'.repeat(5 - parsed.data.rating)}`,
      parsed.data.comment ? parsed.data.comment.slice(0, 120) : 'Un cliente calificó su pedido.',
      { type: 'merchant_review', orderId: pedido.id },
    ).catch(() => {})
  } catch (err) {
    console.error('[MerchantOrders] review error:', err)
    res.status(500).json({ error: 'No pudimos registrar tu calificación' })
  }
})

/** Qué le falta calificar al cliente en este pedido (repartidor y local). */
router.get('/orders/:id/reviews-status', requireAuth, async (req: Request, res: Response) => {
  try {
    const f = await queryOne<{ client_id: string; order_kind: string | null; merchant: string | null; driver: boolean; local: boolean }>(
      `SELECT o.client_id, o.order_kind, m.name AS merchant,
              EXISTS (SELECT 1 FROM driver_reviews r WHERE r.order_id = o.id) AS driver,
              EXISTS (SELECT 1 FROM merchant_reviews r WHERE r.order_id = o.id) AS local
         FROM orders o LEFT JOIN merchants m ON m.id = o.merchant_id
        WHERE o.id = $1`,
      [req.params.id],
    )
    if (!f || f.client_id !== req.user!.userId) {
      res.status(404).json({ error: 'Pedido no encontrado' })
      return
    }
    res.json({
      driverReviewed: f.driver,
      merchantReviewed: f.order_kind === 'MERCHANT' ? f.local : null,
      merchantName: f.merchant,
    })
  } catch (err) {
    console.error('[MerchantOrders] reviews-status:', err)
    res.status(500).json({ error: 'No pudimos consultar tus calificaciones' })
  }
})

/**
 * Calificaciones de un comercio, paginadas.
 *
 * Solo primer nombre + inicial del apellido (PII protegido).
 */
router.get('/merchant/:merchantId/reviews', async (req: Request, res: Response) => {
  const page = Math.max(1, Number(req.query.page) || 1)
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20))
  const offset = (page - 1) * limit

  try {
    const totalRow = await queryOne<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM merchant_reviews
        WHERE merchant_id = $1`,
      [req.params.merchantId],
    )
    const total = Number(totalRow?.count ?? 0)

    const filas = await query<{
      rating: number
      comment: string | null
      created_at: string
      first_name: string
      last_name: string
    }>(
      `SELECT r.rating, r.comment, r.created_at,
              u.first_name, u.last_name
         FROM merchant_reviews r
         JOIN users u ON u.id = r.client_id
        WHERE r.merchant_id = $1
        ORDER BY r.created_at DESC
        LIMIT $2 OFFSET $3`,
      [req.params.merchantId, limit, offset],
    )

    res.json({
      reviews: filas.map((f) => ({
        rating: f.rating,
        comment: f.comment,
        createdAt: f.created_at,
        clientName: `${f.first_name} ${f.last_name.charAt(0)}.`,
      })),
      total,
      page,
      pages: Math.ceil(total / limit),
    })
  } catch (err) {
    console.error('[MerchantOrders] reviews list error:', err)
    res.status(500).json({ error: 'No pudimos cargar las calificaciones' })
  }
})

/**
 * El tablero de la cocina.
 *
 * Los vivos (PREPARING y READY) siempre; los cerrados, los de las últimas 24
 * horas, para que la pantalla no se llene de historia. Sin PII del cliente: la
 * cocina no necesita saber quién pidió ni dónde vive.
 */
router.get('/merchant/:merchantId/orders', async (req: Request, res: Response) => {
  try {
    const filas = await tableroMerchant(req.merchant!.id)
    res.json({
      orders: filas.map((f) => ({
        orderId: f.order_id,
        status: f.status,
        prepMinutes: f.prep_minutes,
        readyEtaAt: f.ready_eta_at,
        readyAt: f.ready_at,
        // 2026-11-12: pedido rápido. El panel no le pide "marcar listo": solo
        // embolsar y esperar al repartidor.
        readyAuto: f.ready_auto,
        pickedUpAt: f.picked_up_at,
        merchantNote: f.merchant_note,
        // El hash no sale: es inútil para el panel y no se puede revertir.
        // `hasPickupCode`: el repartidor ya abrió su código.
        hasPickupCode: f.pickup_code_hash !== null,
        pickupCodeExpiresAt: f.pickup_code_expires_at,
        pickupCodeVerifiedAt: f.pickup_code_verified_at,
        createdAt: f.created_at,
        items: f.lineas ?? '',
        requiresAgeCheck: f.requiere_edad,
        // ASSIGNED = ya hay repartidor yendo: el local le pide su código.
        orderStatus: f.order_status,
        driverName: f.repartidor_nombre,
        driverPlate: f.repartidor_placa,
      })),
    })
  } catch (err) {
    console.error('[MerchantOrders] tablero error:', err)
    res.status(500).json({ error: 'No pudimos cargar el tablero' })
  }
})

/**
 * Ajustar el tiempo de preparación prometido mientras el pedido está en cocina.
 *
 * Solo en PREPARING: una vez listo, la promesa ya se hizo y el dato que
 * importa es `ready_at` real contra lo que se prometió. Lo puede hacer quien
 * atiende, no solo el dueño — es un dato de operación, no de contrato.
 */
router.put('/merchant/:merchantId/orders/:orderId/prep-time', async (req: Request, res: Response) => {
  const parsed = z
    .object({ prepMinutes: z.number().int().min(1).max(180) })
    .safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'El tiempo de preparación va de 1 a 180 minutos' })
    return
  }
  try {
    const fila = await queryOne<{ order_id: string }>(
      `UPDATE merchant_orders
          SET prep_minutes = $3::smallint, ready_eta_at = now() + make_interval(mins => $4)
        WHERE order_id = $1 AND merchant_id = $2 AND status = 'PREPARING'
        RETURNING order_id`,
      [req.params.orderId, req.merchant!.id, parsed.data.prepMinutes, parsed.data.prepMinutes],
    )
    if (!fila) {
      res.status(409).json({ error: 'Solo se ajusta un pedido en preparación', code: 'mal_estado' })
      return
    }
    res.json({ ok: true })
  } catch (err) {
    console.error('[MerchantOrders] prep-time error:', err)
    res.status(500).json({ error: 'No pudimos ajustar el tiempo de preparación' })
  }
})

/**
 * Marcar LISTO. Es el acto de publicación: el pedido sale a la bolsa de los
 * repartidores y se genera el código de recojo, que se devuelve UNA vez — es
 * lo único que el panel puede enseñar al repartidor que llegue.
 */
router.post('/merchant/:merchantId/orders/:orderId/ready', async (req: Request, res: Response) => {
  try {
    const r = await marcarListo(req.merchant!.id, String(req.params.orderId), req.user!.userId)
    if (!r.ok) {
      const mensaje =
        r.error === 'mal_estado' ? 'Este pedido ya no está en preparación' : 'Pedido no encontrado'
      res.status(409).json({ error: mensaje, code: r.error })
      return
    }
    res.json({ ok: true })
  } catch (err) {
    if (err instanceof CheckoutRechazado) {
      res.status(409).json({ error: err.message, code: err.codigo })
      return
    }
    console.error('[MerchantOrders] ready error:', err)
    res.status(500).json({ error: 'No pudimos marcar el pedido como listo' })
  }
})

/**
 * La válvula: el local no puede cumplir.
 *
 * `SIN_STOCK` y `OTRO` dejan el pedido en FAILED si aún estaba en preparación;
 * tras LISTO —o con `CIERRE_IMPREVISTO`, que además apaga el local— se
 * cancela con motivo `INCIDENTE_LOCAL`. Con `OTRO` el motivo es obligatorio:
 * un incidente sin explicación no sirve ni para el reclamo ni para la
 * fiabilidad del comercio.
 */
const incidenteSchema = z
  .object({
    kind: z.enum(['SIN_STOCK', 'CIERRE_IMPREVISTO', 'OTRO']),
    notes: z.string().trim().max(500).optional(),
  })
  .superRefine((d, ctx) => {
    if (d.kind === 'OTRO' && (!d.notes || d.notes.length < 10)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['notes'],
        message: 'Con "Otro" el motivo es obligatorio y de al menos 10 caracteres',
      })
    }
  })

router.post('/merchant/:merchantId/orders/:orderId/incident', async (req: Request, res: Response) => {
  const parsed = incidenteSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Incidente inválido' })
    return
  }
  try {
    const r = await reportarIncidente(
      req.merchant!.id,
      String(req.params.orderId),
      parsed.data.kind,
      parsed.data.notes ?? null,
      req.user!.userId,
    )
    if (!r.ok) {
      const mensaje =
        r.error === 'mal_estado'
          ? 'Este pedido ya no se puede marcar como incidente'
          : 'Pedido no encontrado'
      res.status(409).json({ error: mensaje, code: r.error })
      return
    }
    res.json({ ok: true })
  } catch (err) {
    console.error('[MerchantOrders] incidente error:', err)
    res.status(500).json({ error: 'No pudimos registrar el incidente' })
  }
})

/**
 * El local ingresa el código que le muestra el repartidor y le entrega la
 * comida. Con 5 intentos por minuto (mismo límite que el de entrega) los 6
 * dígitos no se fuerzan.
 */
router.post(
  '/merchant/:merchantId/orders/:orderId/pickup-code/verify',
  deliveryCodeLimiter,
  async (req: Request, res: Response) => {
    try {
      const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body)
      const r = await verificarCodigoRecojo(String(req.params.orderId), req.merchant!.id, code)
      if (!r.ok) {
        const mensajes = {
          no_encontrado: 'Pedido no encontrado',
          mal_estado: 'Este pedido no está esperando a su repartidor',
          sin_codigo: 'El repartidor todavía no generó su código. Pídele que lo abra en su app.',
          vencido: 'El código venció. Pídele al repartidor que genere otro.',
          incorrecto: 'Código incorrecto. Revisa el que te muestra el repartidor.',
        } as const
        res.status(409).json({ error: mensajes[r.error!], code: r.error })
        return
      }
      res.json({ ok: true })
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: 'El código son 6 dígitos' })
        return
      }
      console.error('[MerchantOrders] pickup-code verify error:', err)
      res.status(500).json({ error: 'No pudimos verificar el código' })
    }
  },
)

// ============================================================
// Ventas del comercio (cierre de caja e historial)
// ============================================================
//
// La plata vive en `merchant_charges`: una fila por pedido, con el subtotal de
// la carta, el descuento aplicado y lo que de verdad se cobró. No se recalcula
// nada acá —el panel estimaba a precio de carta y eso nunca cuadra con un
// ticket— y tampoco se toca la comisión: hoy `commission_rate` es 0 para todos
// los comercios, así que lo cobrado es lo que le queda al local.
//
// El día se corta en la zona horaria del negocio, no en UTC: un pedido de las
// 22:00 del lunes en Lima es UTC del martes, y un cierre de caja que lo pone
// en otro día no sirve para cuadrar.
//
// Se cuenta por `paid_at` y no por la fecha del pedido: lo que cierra la caja
// es cuándo entró el dinero. Lo que sigue PENDING se devuelve aparte para que
// el comercio sepa qué tiene por cobrar sin mezclarlo con lo cobrado.

const rangoSchema = z.object({
  desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
})

const DIAS_POR_DEFECTO = 30

router.get('/merchant/:merchantId/sales', async (req: Request, res: Response) => {
  const parsed = rangoSchema.safeParse(req.query)
  if (!parsed.success) {
    res.status(400).json({ error: 'Las fechas van en formato AAAA-MM-DD' })
    return
  }
  const { desde, hasta } = parsed.data

  try {
    const filas = await query<{
      fecha: string
      pedidos: string
      ventas: string
      descuentos: string
      subtotal: string
      pendientes: string
      monto_pendiente: string
    }>(
      `WITH rango AS (
         SELECT
           COALESCE($2::date, (now() AT TIME ZONE $4)::date - ($5::int - 1)) AS desde,
           COALESCE($3::date, (now() AT TIME ZONE $4)::date)                 AS hasta
       )
       SELECT
         (COALESCE(mc.paid_at, mc.created_at) AT TIME ZONE $4)::date::text AS fecha,
         count(*) FILTER (WHERE mc.status = 'PAID')::text                  AS pedidos,
         COALESCE(sum(mc.charged_amount)   FILTER (WHERE mc.status = 'PAID'), 0)::text AS ventas,
         COALESCE(sum(mc.discount_amount)  FILTER (WHERE mc.status = 'PAID'), 0)::text AS descuentos,
         COALESCE(sum(mc.items_subtotal)   FILTER (WHERE mc.status = 'PAID'), 0)::text AS subtotal,
         count(*) FILTER (WHERE mc.status = 'PENDING')::text               AS pendientes,
         COALESCE(sum(mc.charged_amount)   FILTER (WHERE mc.status = 'PENDING'), 0)::text AS monto_pendiente
         FROM merchant_charges mc
         JOIN merchant_orders mo ON mo.order_id = mc.order_id
        CROSS JOIN rango r
        WHERE mo.merchant_id = $1
          AND mc.status IN ('PAID','PENDING')
          AND (COALESCE(mc.paid_at, mc.created_at) AT TIME ZONE $4)::date BETWEEN r.desde AND r.hasta
        GROUP BY 1
        ORDER BY 1 DESC`,
      [req.merchant!.id, desde ?? null, hasta ?? null, BUSINESS_TIMEZONE, DIAS_POR_DEFECTO],
    )

    const dias = filas.map((f) => {
      const pedidos = Number(f.pedidos)
      const ventas = Number(f.ventas)
      return {
        fecha: f.fecha,
        pedidos,
        ventas,
        descuentos: Number(f.descuentos),
        subtotal: Number(f.subtotal),
        ticketPromedio: pedidos > 0 ? Number((ventas / pedidos).toFixed(2)) : 0,
        pendientes: Number(f.pendientes),
        montoPendiente: Number(f.monto_pendiente),
      }
    })

    const sumar = (campo: 'pedidos' | 'ventas' | 'descuentos' | 'subtotal' | 'pendientes' | 'montoPendiente') =>
      dias.reduce((a, d) => a + d[campo], 0)

    const pedidos = sumar('pedidos')
    const ventas = Number(sumar('ventas').toFixed(2))

    const topFilas = await query<{
      name: string
      cantidad: string
      total: string
    }>(
      `WITH rango AS (
         SELECT
           COALESCE($2::date, (now() AT TIME ZONE $4)::date - ($5::int - 1)) AS desde,
           COALESCE($3::date, (now() AT TIME ZONE $4)::date)                 AS hasta
       )
       SELECT
         i.name_snapshot AS name,
         sum(i.quantity)::text AS cantidad,
         sum(i.line_total)::text AS total
       FROM merchant_order_items i
       JOIN merchant_orders mo ON mo.order_id = i.order_id
       JOIN merchant_charges mc ON mc.order_id = i.order_id
       CROSS JOIN rango r
       WHERE mo.merchant_id = $1
         AND mc.status = 'PAID'
         AND (COALESCE(mc.paid_at, mc.created_at) AT TIME ZONE $4)::date BETWEEN r.desde AND r.hasta
       GROUP BY i.name_snapshot
       ORDER BY sum(i.quantity) DESC
       LIMIT 5`,
      [req.merchant!.id, desde ?? null, hasta ?? null, BUSINESS_TIMEZONE, DIAS_POR_DEFECTO],
    )

    const topPlatos = topFilas.map((f) => ({
      name: f.name,
      cantidad: Number(f.cantidad),
      total: Number(Number(f.total).toFixed(2)),
    }))

    res.json({
      timezone: BUSINESS_TIMEZONE,
      dias,
      total: {
        pedidos,
        ventas,
        descuentos: Number(sumar('descuentos').toFixed(2)),
        subtotal: Number(sumar('subtotal').toFixed(2)),
        ticketPromedio: pedidos > 0 ? Number((ventas / pedidos).toFixed(2)) : 0,
        pendientes: sumar('pendientes'),
        montoPendiente: Number(sumar('montoPendiente').toFixed(2)),
      },
      topPlatos,
    })
  } catch (err) {
    console.error('[MerchantOrders] ventas:', err)
    res.status(500).json({ error: 'No pudimos cargar tus ventas' })
  }
})

/** El detalle de un día: qué se vendió, a qué hora y por cuánto. */
router.get('/merchant/:merchantId/sales/:fecha', async (req: Request, res: Response) => {
  const fecha = String(req.params.fecha)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    res.status(400).json({ error: 'La fecha va en formato AAAA-MM-DD' })
    return
  }

  try {
    const filas = await query<{
      order_id: string
      cobrado_at: string
      status: string
      method: string
      items_subtotal: string
      discount_amount: string
      charged_amount: string
      lineas: string | null
    }>(
      `SELECT mc.order_id,
              COALESCE(mc.paid_at, mc.created_at) AS cobrado_at,
              mc.status, mc.method,
              mc.items_subtotal, mc.discount_amount, mc.charged_amount,
              (SELECT string_agg(i.quantity || 'x ' || i.name_snapshot, ', ' ORDER BY i.name_snapshot)
                 FROM merchant_order_items i WHERE i.order_id = mc.order_id) AS lineas
         FROM merchant_charges mc
         JOIN merchant_orders mo ON mo.order_id = mc.order_id
        WHERE mo.merchant_id = $1
          AND mc.status IN ('PAID','PENDING')
          AND (COALESCE(mc.paid_at, mc.created_at) AT TIME ZONE $3)::date = $2::date
        ORDER BY cobrado_at DESC`,
      [req.merchant!.id, fecha, BUSINESS_TIMEZONE],
    )

    res.json({
      fecha,
      timezone: BUSINESS_TIMEZONE,
      pedidos: filas.map((f) => ({
        orderId: f.order_id,
        cobradoAt: f.cobrado_at,
        status: f.status,
        method: f.method,
        itemsSubtotal: Number(f.items_subtotal),
        descuento: Number(f.discount_amount),
        cobrado: Number(f.charged_amount),
        items: f.lineas ?? '',
      })),
    })
  } catch (err) {
    console.error('[MerchantOrders] detalle de ventas:', err)
    res.status(500).json({ error: 'No pudimos cargar el detalle del día' })
  }
})

export default router
