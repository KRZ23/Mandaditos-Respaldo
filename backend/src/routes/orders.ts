import { sqlReservadoParaOtro } from '../services/sugerencias'
import { Router, Request, Response } from 'express'
import multer from 'multer'
import path from 'path'
import { z } from 'zod'
import { query, queryOne } from '../db'
import { requireAuth, requireRole } from '../middleware/auth'
import { recorrido } from './pricing'
import { haversineM } from '../services/geofence'
import { notifyUser, notifyUsers } from '../services/notifications'
import type { DbOrder } from '../types/db'
import { mapOrder, type OrderRow } from '../services/orderMapper'
import { marcarRecogido } from '../services/merchantOrders'
import { getIo, DRIVERS_ROOM } from '../ws/io'
import { DELIVERY_TO_ORDER_STATUS, estadoPrevioValido } from '../config/deliveryStatus'
import {
  canTransition,
  canClientCancel,
  tieneEncargoEnMano,
  CLIENT_SETTABLE_STATUSES,
  type OrderStatus,
} from '../config/orderStatus'
import { MIN_FEE, priceOrder, roundFee } from '../config/pricing'
import {
  DELIVERY_MODES,
  DEFAULT_DELIVERY_MODE,
  DEFAULT_RECIPIENT_TYPE,
  DRIVER_NOTES_MAX,
  ERRAND_CATEGORIES,
  RECIPIENT_TYPES,
  normalizePeruPhone,
} from '../config/errandDetails'
import {
  NEARBY_RADIUS_KM,
  MIN_SAMPLE_FOR_AVERAGE,
  SLOW_WAIT_SECONDS,
  SLOW_WAIT_BUMP,
  DRIVER_STALE_MINUTES,
  blurCoordinate,
} from '../config/nearby'
import { findNearbyDrivers } from '../services/nearby'
import { enforceGeofence } from '../services/geofence'
import { completarEntrega } from '../services/cierreEntrega'
import {
  DELIVERY_CODE_TTL_MINUTES,
  generateDeliveryCode,
  hashDeliveryCode,
  SQL_CODIGO_ENTREGA_ACTIVO,
  SQL_CODIGO_ENTREGA_PENDIENTE,
} from '../config/deliveryCode'
import { deliveryCodeLimiter, orderCreateLimiter } from '../middleware/rateLimit'
import { PUBLISH_DELAY_SECONDS } from '../config/orderLifetime'
import { puedeCrearMandado, mensajeDeBloqueo } from '../services/clientLimits'
import {
  UPLOADS_DIR,
  RECEIPT_MAX_BYTES,
  RECEIPT_MIME_TO_EXT,
  generateReceiptFilename,
  resolveReceiptPath,
  verificarArchivoSubido,
} from '../config/uploads'
import { borrarPedidoSiNoTieneDinero } from '../services/orderRemoval'
import { TERMS_VERSION } from '../config/legal'
import { sinBloqueoConCliente } from '../services/blocks'
import { sqlVisibleParaFlota } from '../config/merchants'
import { cancelarComercioSinPagar } from '../services/cobroComercio'
import { cancelarCourierPagado } from '../services/cancelarCourier'
import { dentroDeZonaServicio, MENSAJE_FUERA_DE_ZONA } from '../config/zonaServicio'

const router = Router()

// ── Multer: subida de la foto del encargo (endurecido en el ciclo 28) ──
//
// Lo que cambió y por qué:
//
//   · El nombre del archivo ya NO se deriva del que mandó el cliente. Antes la
//     extensión salía de `path.extname(file.originalname)`, o sea de una cadena
//     que controla quien sube.
//   · El nombre es aleatorio de 16 bytes, no `<timestamp>_<6 chars>`. El
//     anterior se podía adivinar, que con `/uploads` abierto era todo lo que
//     hacía falta para ver la foto de otro.
//   · El tipo se comprueba contra una lista cerrada. El filtro anterior usaba
//     `/jpeg|jpg|png|webp/.test(mimetype)` sin anclas: `image/jpeg-loquesea`
//     pasaba.
const storage = multer.diskStorage({
  destination: UPLOADS_DIR,
  filename: (_req, file, cb) => {
    const filename = generateReceiptFilename(file.mimetype)
    if (!filename) {
      cb(new Error('Tipo de imagen no permitido'), '')
      return
    }
    cb(null, filename)
  },
})
const upload = multer({
  storage,
  limits: { fileSize: RECEIPT_MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    cb(null, file.mimetype in RECEIPT_MIME_TO_EXT)
  },
})


/** 2026-11-09: por qué cancela el cliente. Ver `cancelNotas` en PUT /orders/:id/status. */
const CANCEL_MOTIVOS_CLIENTE = [
  'YA_NO_LO_NECESITO',
  'TARDA_MUCHO',
  'ERROR_EN_DATOS',
  'LO_RESOLVI_DE_OTRA_FORMA',
  'PROBLEMA_CON_REPARTIDOR',
  'OTRO',
] as const
const CANCEL_MOTIVO_TEXTO: Record<(typeof CANCEL_MOTIVOS_CLIENTE)[number], string> = {
  YA_NO_LO_NECESITO: 'Ya no lo necesito',
  TARDA_MUCHO: 'Tarda demasiado',
  ERROR_EN_DATOS: 'Me equivoqué en los datos',
  LO_RESOLVI_DE_OTRA_FORMA: 'Lo resolví de otra forma',
  PROBLEMA_CON_REPARTIDOR: 'Problema con el repartidor',
  OTRO: 'Otro motivo',
}
/**
 * 2026-12-01: el motivo que se le cuenta al repartidor cuando el cliente cancela.
 * Solo los que no hablan de él: "Problema con el repartidor" se queda para el
 * admin (decírselo al repartidor invita a la discusión) y el texto libre nunca
 * sale, porque lo escribió el cliente sin saber que el otro lo leería.
 */
function motivoParaRepartidor(motivo: (typeof CANCEL_MOTIVOS_CLIENTE)[number] | undefined): string | undefined {
  if (!motivo || motivo === 'PROBLEMA_CON_REPARTIDOR' || motivo === 'OTRO') return undefined
  return CANCEL_MOTIVO_TEXTO[motivo]
}
// La cancelación voluntaria de Courier usa decisiones personales del cliente.
const CANCEL_MOTIVOS_COURIER: readonly (typeof CANCEL_MOTIVOS_CLIENTE)[number][] = [
  'YA_NO_LO_NECESITO', 'ERROR_EN_DATOS', 'LO_RESOLVI_DE_OTRA_FORMA', 'OTRO',
]

const ORDER_COLUMNS = `o.*, d.status as delivery_status, d.driver_id,
        (d.assigned_at AT TIME ZONE 'UTC') as delivery_assigned_at,
        d.stale_warned_at as delivery_stale_warned_at, d.stale_release_at as delivery_stale_release_at,
        d.arrive_by as delivery_arrive_by,
        u.photo_file_name as driver_photo_file_name,
        u.first_name as driver_first_name, u.last_name as driver_last_name,
        cu.first_name as client_first_name, cu.last_name as client_last_name,
        m.name as merchant_name, m.immediate_dispatch as merchant_immediate_dispatch`

router.get('/orders', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = req.user!
    const rows = await query<OrderRow>(
      `SELECT ${ORDER_COLUMNS}, mo.status as merchant_status,
              m.logo_file_name as merchant_logo, mc.charged_amount as food_amount,
              -- Plan 100: el reembolso como lo ve el cliente (el peor estado manda).
              (SELECT CASE WHEN bool_or(r.status = 'FAILED') THEN 'FAILED'
                           WHEN bool_or(r.status IN ('PENDING','SENT')) THEN 'PENDING'
                           ELSE 'DONE' END
                 FROM refunds r WHERE r.order_id = o.id) as refund_status,
              (SELECT count(*)::int FROM merchant_chat_messages x
                WHERE x.order_id = o.id AND x.sender_side = 'MERCHANT' AND x.read_by_client_at IS NULL) as merchant_chat_unread
       FROM orders o
       LEFT JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
       LEFT JOIN users u ON u.id = d.driver_id
       JOIN users cu ON cu.id = o.client_id
       LEFT JOIN merchants m ON m.id = o.merchant_id
       -- El estado real de la cocina: sin él la lista de Courier dejaba el
       -- pedido en "En preparación" aunque el local ya lo hubiera marcado listo,
       -- y escondía el botón para confirmar destino y elegir repartidor.
       LEFT JOIN merchant_orders mo ON mo.order_id = o.id
       -- Lo que pagó por la comida, para el historial de Courier. Solo el
       -- dueño llega acá: la consulta filtra por client_id.
       LEFT JOIN merchant_charges mc ON mc.order_id = o.id
       WHERE o.client_id = $1
       ORDER BY o.created_at DESC`,
      [user.userId]
    )

    // Con `viewer`: la consulta ya filtra por `client_id`, así que quien mira
    // es el dueño de todos estos pedidos y tiene que ver los teléfonos que él
    // mismo escribió.
    res.json(rows.map((r) => mapOrder(r, user)))
  } catch (err) {
    console.error('[Orders] list error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// La bolsa de trabajo de los repartidores. Sin `requireRole` cualquier cliente
// con sesión podía listar los pedidos pendientes de todos los demás, con sus
// direcciones de recojo y entrega. Solo la pantalla del repartidor la consume.
router.get('/orders/available', requireAuth, requireRole('DRIVER'), async (req: Request, res: Response) => {
  try {
    // `published_at <= now()` es la ventana de gracia del ciclo 38: un mandado
    // recién creado todavía no existe para la flota. Sin este filtro, un
    // repartidor que abriera la lista dentro de esos segundos vería —y podría
    // ofertar— algo que se supone que nadie ha visto.
    //
    // El orden por tarifa lo hace la app (ciclo 30), que además tiene la
    // posición del repartidor para desempatar por distancia.
    const rows = await query<OrderRow>(
      // El nombre del comercio venía fijo en NULL, así que el repartidor
      // decidía si ofertar sin saber de qué local recoge. Es un negocio, no un
      // dato personal, y la dirección de recojo ya viaja en esta misma
      // respuesta: ocultarlo solo le quitaba contexto para decidir.
      // Ciclo 63: `merchant_status` dice si el comercio todavía está
      // preparando. Con despacho inmediato el pedido sale a la flota al
      // confirmarse, así que el repartidor puede aceptarlo antes de que esté
      // embolsado; sin este dato llegaría al local, pediría el código y no lo
      // habría, y lo leería como un fallo de la app.
      `SELECT o.*, NULL::varchar as delivery_status, NULL::uuid as driver_id,
              NULL::varchar as driver_first_name, NULL::varchar as driver_last_name,
              NULL::varchar as client_first_name, NULL::varchar as client_last_name,
              m.name as merchant_name, m.immediate_dispatch as merchant_immediate_dispatch, mo.status as merchant_status
       FROM orders o
       LEFT JOIN merchants m ON m.id = o.merchant_id
       LEFT JOIN merchant_orders mo ON mo.order_id = o.id
       WHERE o.status = 'PENDING_ASSIGNMENT'
         AND o.published_at <= now()
         -- Ciclo 81: un pedido de comercio sin pagar no existe para la flota.
         AND ${sqlVisibleParaFlota('o')}
         -- Ciclo 79: nada de clientes con los que hay un bloqueo, en ningún sentido.
         AND ${sinBloqueoConCliente('o', '$1')}
         -- Plan 93: lo que está sugerido a otro repartidor no se le muestra.
         AND NOT ${sqlReservadoParaOtro('o', '$1')}
       -- Plan 93: los urgentes (traspasos sin dueño) primero, el más viejo antes.
       ORDER BY (o.urgent_at IS NULL), o.urgent_at ASC, o.created_at DESC`,
      [req.user!.userId],
    )
    res.json(rows.map((r) => mapOrder(r)))
  } catch (err) {
    console.error('[Orders] available error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/orders/driver/earnings', requireAuth, requireRole('DRIVER'), async (req: Request, res: Response) => {
  try {
    const rows = await query<{ id: string; item_description: string; delivered_at: string | null; created_at: string; driver_earnings: number | null; order_kind: string | null; merchant_name: string | null }>(
      `SELECT o.id, o.item_description, d.delivered_at, o.created_at, p.driver_earnings,
              o.order_kind, m.name AS merchant_name
       FROM deliveries d
       JOIN orders o ON o.id = d.order_id
       LEFT JOIN payments p ON p.order_id = o.id
       LEFT JOIN merchants m ON m.id = o.merchant_id
       WHERE d.driver_id = $1 AND o.status = 'COMPLETED_CONFIRMED'
         AND d.released_at IS NULL
       ORDER BY d.delivered_at DESC NULLS LAST`,
      [req.user!.userId]
    )
    res.json(rows.map((r) => ({
      id: r.id,
      description: r.item_description,
      date: r.delivered_at ?? r.created_at,
      earnings: Number(r.driver_earnings ?? 0),
      // 2026-11-12: para la lista de la pantalla de ganancias.
      orderKind: r.order_kind ?? 'ERRAND',
      merchantName: r.merchant_name,
    })))
  } catch (err) {
    console.error('[Orders] driver earnings error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// 2026-11-09: historial del repartidor. Los mandados que ENTREGÓ él (la fila
// viva de `deliveries`: en un relevo, quien soltó no lo cuenta), entregados o ya
// confirmados, con lo justo para reconocerlos. Sin teléfonos ni apellido del
// cliente: terminado el mandado, dejan de hacer falta.
router.get('/orders/driver/history', requireAuth, requireRole('DRIVER'), async (req: Request, res: Response) => {
  try {
    const { before } = z.object({ before: z.string().datetime().optional() }).parse(req.query)
    const rows = await query<{
      id: string
      order_kind: string
      status: string
      item_description: string | null
      item_category: string | null
      pickup_address: string | null
      delivery_address: string | null
      delivery_fee: string
      delivered_at: Date | null
      client_first_name: string | null
      merchant_name: string | null
      rating: number | null
      comment: string | null
    }>(
      `SELECT o.id, o.order_kind, o.status, o.item_description, o.item_category,
              o.pickup_address, o.delivery_address, o.delivery_fee,
              (d.delivered_at AT TIME ZONE 'UTC') AS delivered_at,
              cu.first_name AS client_first_name, m.name AS merchant_name,
              r.rating, r.comment
         FROM deliveries d
         JOIN orders o ON o.id = d.order_id
         JOIN users cu ON cu.id = o.client_id
         LEFT JOIN merchants m ON m.id = o.merchant_id
         LEFT JOIN driver_reviews r ON r.order_id = o.id
        WHERE d.driver_id = $1
          AND d.released_at IS NULL
          AND o.status IN ('DELIVERED', 'COMPLETED_CONFIRMED')
          AND ($2::timestamptz IS NULL OR (d.delivered_at AT TIME ZONE 'UTC') < $2::timestamptz)
        ORDER BY d.delivered_at DESC NULLS LAST
        LIMIT 30`,
      [req.user!.userId, before ?? null],
    )
    res.json(
      rows.map((r) => ({
        id: r.id,
        orderKind: r.order_kind,
        status: r.status,
        description: r.item_description,
        category: r.item_category,
        pickupAddress: r.pickup_address,
        deliveryAddress: r.delivery_address,
        fee: Number(r.delivery_fee),
        deliveredAt: r.delivered_at ? new Date(r.delivered_at).toISOString() : null,
        clientName: r.client_first_name,
        merchantName: r.merchant_name,
        rating: r.rating,
        comment: r.comment,
      })),
    )
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Orders] driver history error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * Un mandado del historial del repartidor, con todo lo que pasó (2026-11-12):
 * el viaje de A a B, cuándo llegó a cada punto, a quién se lo llevó y lo que
 * le dejó de calificación. Solo de la entrega que fue SUYA y terminó: quien lo
 * soltó a medias no lo ve acá.
 *
 * Del cliente va el primer nombre y la inicial, como en el perfil público: el
 * teléfono y el nombre completo ya no le hacen falta con el mandado cerrado.
 */
router.get('/orders/driver/history/:id', requireAuth, requireRole('DRIVER'), async (req: Request, res: Response) => {
  try {
    const id = z.string().uuid().parse(req.params.id)
    const r = await queryOne<{
      id: string
      order_kind: string
      status: string
      item_description: string | null
      item_category: string | null
      pickup_address: string | null
      pickup_lat: string | null
      pickup_lng: string | null
      delivery_address: string | null
      delivery_lat: string | null
      delivery_lng: string | null
      delivery_fee: string
      route_km: string | null
      route_min: string | null
      delivery_mode: string | null
      payment_method: string | null
      assigned_at: Date | null
      arrived_at: Date | null
      picked_up_at: Date | null
      delivered_at: Date | null
      client_first_name: string | null
      client_last_name: string | null
      client_photo: string | null
      client_id: string
      merchant_name: string | null
      rating: number | null
      comment: string | null
      reviewed_at: Date | null
    }>(
      `SELECT o.id, o.order_kind, o.status, o.item_description, o.item_category,
              o.pickup_address, o.pickup_lat, o.pickup_lng,
              o.delivery_address, o.delivery_lat, o.delivery_lng,
              o.delivery_fee, o.route_km, o.route_min, o.delivery_mode, o.payment_method,
              (d.assigned_at AT TIME ZONE 'UTC') AS assigned_at,
              (d.arrived_at AT TIME ZONE 'UTC') AS arrived_at,
              (d.picked_up_at AT TIME ZONE 'UTC') AS picked_up_at,
              (d.delivered_at AT TIME ZONE 'UTC') AS delivered_at,
              cu.id AS client_id, cu.first_name AS client_first_name, cu.last_name AS client_last_name,
              cu.photo_file_name AS client_photo,
              m.name AS merchant_name,
              r.rating, r.comment, (r.created_at AT TIME ZONE 'UTC') AS reviewed_at
         FROM deliveries d
         JOIN orders o ON o.id = d.order_id
         JOIN users cu ON cu.id = o.client_id
         LEFT JOIN merchants m ON m.id = o.merchant_id
         LEFT JOIN driver_reviews r ON r.order_id = o.id
        WHERE d.order_id = $1
          AND d.driver_id = $2
          AND d.released_at IS NULL
          AND o.status IN ('DELIVERED', 'COMPLETED_CONFIRMED')`,
      [id, req.user!.userId],
    )
    if (!r) {
      res.status(404).json({ error: 'Mandado no encontrado' })
      return
    }
    const num = (v: string | null) => (v == null ? null : Number(v))
    const iso = (v: Date | null) => (v ? new Date(v).toISOString() : null)
    res.json({
      id: r.id,
      orderKind: r.order_kind,
      status: r.status,
      description: r.item_description,
      category: r.item_category,
      pickupAddress: r.pickup_address,
      pickupLat: num(r.pickup_lat),
      pickupLng: num(r.pickup_lng),
      deliveryAddress: r.delivery_address,
      deliveryLat: num(r.delivery_lat),
      deliveryLng: num(r.delivery_lng),
      fee: Number(r.delivery_fee),
      routeKm: num(r.route_km),
      routeMin: num(r.route_min),
      deliveryMode: r.delivery_mode,
      paymentMethod: r.payment_method,
      assignedAt: iso(r.assigned_at),
      arrivedAt: iso(r.arrived_at),
      pickedUpAt: iso(r.picked_up_at),
      deliveredAt: iso(r.delivered_at),
      client: {
        id: r.client_id,
        name: [r.client_first_name, r.client_last_name ? `${r.client_last_name.charAt(0)}.` : null].filter(Boolean).join(' '),
        photoFileName: r.client_photo,
      },
      merchantName: r.merchant_name,
      review: r.rating ? { rating: r.rating, comment: r.comment, createdAt: iso(r.reviewed_at) } : null,
    })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Pedido inválido' })
      return
    }
    console.error('[Orders] driver history detail error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/orders/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const row = await queryOne<OrderRow>(
      `SELECT ${ORDER_COLUMNS}
       FROM orders o
       LEFT JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
       LEFT JOIN users u ON u.id = d.driver_id
       JOIN users cu ON cu.id = o.client_id
       LEFT JOIN merchants m ON m.id = o.merchant_id
       WHERE o.id = $1`,
      [req.params.id]
    )

    if (!row) {
      res.status(404).json({ error: 'Order not found' })
      return
    }

    // El cliente dueño lo ve siempre; el repartidor solo si lo tiene asignado
    // o si aún está sin asignar (para ver el detalle antes de aceptarlo).
    const user = req.user!
    const isOwner = row.client_id === user.userId
    const isAssignedDriver = row.driver_id === user.userId
    const isUnassigned = row.status === 'PENDING_ASSIGNMENT'
    const canView =
      user.role === 'PLATFORM_ADMIN' ||
      isOwner ||
      (user.role === 'DRIVER' && (isAssignedDriver || isUnassigned))

    if (!canView) {
      res.status(403).json({ error: 'Not your order' })
      return
    }

    const order = mapOrder(row, req.user)
    if (row.order_kind === 'MERCHANT') {
      // El detalle de la comida: qué se pidió y qué se pagó. Sin esto el
      // seguimiento de Courier solo mostraba la descripción corta. El monto y
      // el medio de pago son del cliente: el repartidor ve qué recoger, no
      // cuánto costó.
      const [items, cobro] = await Promise.all([
        query<{
          name_snapshot: string
          quantity: number
          unit_price_snapshot: string
          line_total: string
          note: string | null
          options_snapshot: unknown
        }>(
          `SELECT name_snapshot, quantity, unit_price_snapshot, line_total, note, options_snapshot
             FROM merchant_order_items WHERE order_id = $1 ORDER BY id`,
          [req.params.id],
        ),
        queryOne<{
          charged_amount: string
          method: string | null
          provider: string | null
          merchant_note: string | null
          recojo_verificado: boolean
          merchant_status: string
        }>(
          `SELECT mc.charged_amount, mc.method, mc.provider, mo.merchant_note, mo.status AS merchant_status,
                  (mo.pickup_code_verified_at IS NOT NULL) AS recojo_verificado
             FROM merchant_orders mo
             LEFT JOIN merchant_charges mc ON mc.order_id = mo.order_id
            WHERE mo.order_id = $1`,
          [req.params.id],
        ),
      ])
      const veMontos = isOwner || user.role === 'PLATFORM_ADMIN'
      Object.assign(order, {
        merchantItems: items.map((i) => ({
          name: i.name_snapshot,
          quantity: i.quantity,
          note: i.note,
          options: i.options_snapshot,
          unitPrice: veMontos ? Number(i.unit_price_snapshot) : undefined,
          lineTotal: veMontos ? Number(i.line_total) : undefined,
        })),
        merchantStatus: cobro?.merchant_status ?? null,
        merchantNote: cobro?.merchant_note ?? null,
        // El local ya ingresó el código de recojo y le entregó la comida.
        pickupCodeVerified: cobro?.recojo_verificado ?? false,
        foodAmount: veMontos && cobro?.charged_amount != null ? Number(cobro.charged_amount) : undefined,
        foodPaymentMethod: veMontos ? (cobro?.method ?? null) : undefined,
        foodPaymentProvider: veMontos ? (cobro?.provider ?? null) : undefined,
      })
    }
    res.json(order)
  } catch (err) {
    console.error('[Orders] get error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

const createSchema = z.object({
  itemDescription: z.string().min(1),
  pickupAddress: z.string().min(1),
  pickupLat: z.number().optional(),
  pickupLng: z.number().optional(),
  deliveryAddress: z.string().min(1),
  deliveryLat: z.number().optional(),
  deliveryLng: z.number().optional(),
  // Ciclo 19: el presupuesto del producto ya no existe. Se sigue aceptando —y
  // se ignora— para que una app vieja no coma un 400 durante la transición.
  estimatedBudget: z.number().positive().max(100).optional(),
  deliveryFee: z.number().min(MIN_FEE),
  /** Ciclo 73: kilómetros de la ruta que la app dibujó. El servidor los acota. */
  routeKm: z.number().positive().max(200).optional(),
  paymentMethod: z.enum(['YAPE', 'PLIN', 'TARJETA', 'EFECTIVO']).default('EFECTIVO'),
  // ── Detalles de la solicitud (ciclo 23) ──
  // Todos opcionales: pedir un mandado sin detallar nada tiene que seguir
  // funcionando, y una app vieja no puede empezar a comer 400.
  deliveryMode: z.enum(DELIVERY_MODES).default(DEFAULT_DELIVERY_MODE),
  itemCategory: z.enum(ERRAND_CATEGORIES).optional(),
  // El teléfono se valida acá y no en la base: un número mal escrito no sirve
  // para llamar, y descubrirlo cuando el repartidor está en la puerta es tarde.
  senderPhone: z.string().optional(),
  recipientPhone: z.string().optional(),
  driverNotes: z.string().max(DRIVER_NOTES_MAX).optional(),
  // ── Para quién es el mandado (ciclo 26) ──
  recipientType: z.enum(RECIPIENT_TYPES).default(DEFAULT_RECIPIENT_TYPE),
  recipientName: z.string().max(100).optional(),
})
  // D2/D5 del ciclo 26: declarar que el mandado es para otra persona sin decir
  // para quién ni cómo avisarle deja al repartidor en la puerta adivinando, que
  // es exactamente el problema que este ciclo resuelve.
  .superRefine((data, ctx) => {
    if (data.recipientType !== 'OTHER') return
    if (!data.recipientName?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['recipientName'],
        message: 'Falta el nombre de quien recibe el mandado',
      })
    }
    if (!data.recipientPhone?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['recipientPhone'],
        message: 'Falta el teléfono de quien recibe el mandado',
      })
    }
  })

// Solo un cliente pide mandados (2026-10-07). Sin `requireRole` lo podía crear
// cualquier sesión: un repartidor creaba su propio mandado, ofertaba, se
// aceptaba y quedaba asignado a sí mismo —y podía calificarse—. Lo encontró la
// validación del APF2 (docs/apf2/5-validacion.md, D-04).
router.post('/orders', requireAuth, requireRole('CLIENT'), orderCreateLimiter, async (req: Request, res: Response) => {
  try {
    const data = createSchema.parse(req.body)
    const fee = roundFee(data.deliveryFee)

    // Solo Paita y alrededores. La app ya no deja confirmar un punto fuera, pero
    // una versión vieja o una llamada directa sí: aquí es donde se frena de verdad.
    // Sin coordenadas no hay qué comprobar; la dirección escrita sale de un
    // buscador que ya está limitado a la zona.
    const puntos = [
      [data.pickupLat, data.pickupLng],
      [data.deliveryLat, data.deliveryLng],
    ] as const
    if (puntos.some(([lat, lng]) => lat != null && lng != null && !dentroDeZonaServicio(lat, lng))) {
      res.status(422).json({ error: MENSAJE_FUERA_DE_ZONA, code: 'fuera_de_zona' })
      return
    }
    if (
      data.pickupLat != null && data.pickupLng != null &&
      data.deliveryLat != null && data.deliveryLng != null &&
      haversineM(
        { lat: data.pickupLat, lng: data.pickupLng },
        { lat: data.deliveryLat, lng: data.deliveryLng },
      ) < 30
    ) {
      res.status(422).json({
        error: 'El punto de recojo y el de entrega deben ser distintos. Mueve el pin de entrega.',
        code: 'puntos_iguales',
      })
      return
    }

    // Antes de escribir nada: cuántos mandados vivos tiene ya y si arrastra un
    // castigo por cancelar demasiado (ciclo 38). El limiter de la ruta es el
    // techo duro; esto es lo que mira el comportamiento.
    const limite = await puedeCrearMandado(req.user!.userId)
    if (!limite.ok) {
      // `code` y no `reason`: es la convención del resto de la API —el cliente
      // ya lo propaga tal cual en `ApiError`— y sin eso la app no puede
      // distinguir este 429 de cualquier otro fallo.
      res.status(429).json({
        error: mensajeDeBloqueo(limite),
        code: limite.motivo,
        retryAfterMinutes: limite.esperaMinutos,
        // Plan 91: con `too_many_active`, cuál mandado ocupa el lugar.
        orderId: limite.orderId,
      })
      return
    }

    // Ciclo 70. Se calcula acá y no se acepta del cliente: es el número con el
    // que se auditará si la tarifa fue justa, y el que el cliente ya vio en el
    // badge — se lo devolvió este mismo servidor desde `/pricing/quote`.
    const tramo =
      data.pickupLat != null && data.pickupLng != null &&
      data.deliveryLat != null && data.deliveryLng != null
        ? recorrido(
            { lat: Number(data.pickupLat), lng: Number(data.pickupLng) },
            { lat: Number(data.deliveryLat), lng: Number(data.deliveryLng) },
            data.routeKm,
          )
        : null

    // Un número que no se puede marcar no vale la pena guardarlo, y guardarlo
    // igual haría creer al repartidor que tiene con quién comunicarse.
    const phones: Record<'senderPhone' | 'recipientPhone', string | null> = {
      senderPhone: null,
      recipientPhone: null,
    }
    for (const field of ['senderPhone', 'recipientPhone'] as const) {
      const raw = data[field]?.trim()
      if (!raw) continue
      const normalized = normalizePeruPhone(raw)
      if (!normalized) {
        res.status(400).json({ error: 'Teléfono inválido: debe ser un móvil peruano de 9 dígitos' })
        return
      }
      phones[field] = normalized
    }

    // `estimated_budget` queda fuera del INSERT: la columna sigue existiendo
    // (se borra en `14_drop_columnas_compra.sql`) pero los pedidos nuevos la
    // dejan en NULL.
    const row = await queryOne<DbOrder>(
      // `published_at` sale unos segundos al futuro: es la ventana de gracia
      // del ciclo 38. Hasta que llegue esa hora el mandado no es visible para
      // nadie —ni por socket, ni por push, ni en `GET /orders/available`—, así
      // que cancelarlo dentro de ella no le cuesta nada a ningún repartidor.
      // De publicarlo se encarga `orderSweep`, no esta ruta.
      `INSERT INTO orders (client_id, item_description, pickup_address, pickup_lat, pickup_lng,
        delivery_address, delivery_lat, delivery_lng, delivery_fee, payment_method,
        delivery_mode, item_category, sender_phone, recipient_phone, driver_notes,
        recipient_type, recipient_name, route_km, route_min, published_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17,
               $19, $20, now() + ($18 || ' seconds')::interval)
       RETURNING *`,
      [req.user!.userId, data.itemDescription, data.pickupAddress,
       data.pickupLat, data.pickupLng, data.deliveryAddress,
       data.deliveryLat, data.deliveryLng, fee, data.paymentMethod,
       data.deliveryMode, data.itemCategory ?? null,
       phones.senderPhone, phones.recipientPhone, data.driverNotes?.trim() || null,
       // Con 'SELF' no se guarda nombre: el destinatario es el cliente y sus
       // datos ya viven en `users`. Copiarlos sería PII duplicada.
       data.recipientType,
       data.recipientType === 'OTHER' ? (data.recipientName?.trim() ?? null) : null,
       String(PUBLISH_DELAY_SECONDS),
       // Ciclo 70: la distancia con la que se sugirió el precio. Sin guardarla
       // no hay forma de saber después si los parámetros quedaron cortos.
       tramo?.km ?? null, tramo?.min ?? null]
    )

    if (!row) {
      res.status(500).json({ error: 'Failed to create order' })
      return
    }

    const pricing = priceOrder(fee)
    const payment = await queryOne(
      `INSERT INTO payments (order_id, total_amount, platform_commission, driver_earnings)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [row.id, pricing.totalAmount, pricing.platformCommission, pricing.driverEarnings]
    )

    // El `order:new` a los repartidores y su push salían de acá, en el mismo
    // request. Ahora los emite `orderSweep` cuando `published_at` llega, que es
    // lo que hace posible la ventana de gracia: un mandado creado y cancelado
    // en veinte segundos no despierta a nadie.
    //
    // Se pierde inmediatez —hasta un tick del barrido— y se gana que la lista
    // del repartidor no sea un canal abierto a cualquiera con una cuenta.

    // Con `viewer`: le responde al cliente que acaba de crearlo, con los
    // teléfonos que él mismo mandó.
    res.status(201).json({ ...mapOrder(row, req.user), paymentId: payment?.id })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Orders] create error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── `POST /orders/:id/accept` se retiró en el ciclo 27 ──
//
// Asignaba el mandado al primero que tocaba el botón: el estado se comprobaba
// dentro del propio UPDATE y el segundo se iba por un 409, así que la carrera
// estaba bien resuelta. Lo que no había era competencia — ganaba el más rápido,
// no el que estaba más cerca ni el que cobraba menos.
//
// Ahora aceptar es ofertar (`POST /orders/:id/bids`) y quien asigna es el
// cliente (`POST /orders/:id/bids/:bidId/accept`, en `routes/bids.ts`). Ese es
// el único punto de asignación del sistema: dejar este vivo era dejar abierta
// una puerta que se salta la elección del cliente.

router.put('/orders/:id/delivery-status', requireAuth, requireRole('DRIVER'), async (req: Request, res: Response) => {
  try {
    const { status, latitude, longitude } = z.object({
      status: z.string().min(1),
      // Posición del repartidor al tocar el botón, para la geocerca (ciclo 35).
      latitude: z.number().optional(),
      longitude: z.number().optional(),
    }).parse(req.body)

    const orderStatus = DELIVERY_TO_ORDER_STATUS[status]
    if (!orderStatus) {
      res.status(400).json({ error: 'Invalid delivery status' })
      return
    }

    // Solo el repartidor asignado mueve el pedido. Esta ruta llevaba únicamente
    // `requireAuth`: con un id de pedido, cualquier usuario con sesión —incluido
    // un cliente— podía marcar como entregado el mandado de otro.
    //
    // El mismo agujero se cerró en su día en `POST /offline/sync`, que hace
    // exactamente esta comprobación antes de tocar nada; el camino online se
    // quedó sin ella.
    const assigned = await queryOne<{ status: string; order_kind: string; delivery_status: string }>(
      `SELECT o.status, o.order_kind, d.status AS delivery_status
         FROM deliveries d
         JOIN orders o ON o.id = d.order_id
        WHERE d.order_id = $1 AND d.driver_id = $2 AND d.released_at IS NULL`,
      [req.params.id, req.user!.userId]
    )
    if (!assigned) {
      res.status(403).json({ error: 'Not your delivery' })
      return
    }

    // El recorrido va en orden: recoger, salir, entregar. Sin esto se podía
    // marcar `DELIVERED` un mandado recién asignado, o retroceder uno ya
    // entregado. Repetir el estado actual sí se acepta — la cola offline
    // reenvía eventos que pueden haberse aplicado ya.
    if (!canTransition(assigned.status, orderStatus as OrderStatus) || !estadoPrevioValido(status, assigned.status)) {
      res.status(409).json({
        error: `No se puede pasar de ${assigned.status} a ${status}`,
      })
      return
    }

    // Ciclo 35: sin geocerca, marcar "llegué" o "entregué" desde cualquier
    // lugar era tan válido como hacerlo en el punto. Acá se comprueba que el
    // repartidor esté donde dice estar. Apagado por defecto (GEOFENCE_ENABLED).
    const orderForGate = await queryOne<{
      pickup_lat: string | null
      pickup_lng: string | null
      delivery_lat: string | null
      delivery_lng: string | null
      delivery_code_hash: string | null
      delivery_code_verificado: boolean
    }>(
      // Ciclo 81: lo que bloquea es un código generado y sin verificar, vencido
      // o no. Ver `SQL_CODIGO_ENTREGA_PENDIENTE`.
      `SELECT pickup_lat, pickup_lng, delivery_lat, delivery_lng, delivery_code_hash,
              (delivery_code_verified_at IS NOT NULL) AS delivery_code_verificado
       FROM orders WHERE id = $1`,
      [req.params.id]
    )
    if (!orderForGate) {
      res.status(404).json({ error: 'Order not found' })
      return
    }

    const gate = await enforceGeofence(
      req.user!.userId,
      status,
      orderForGate,
      latitude,
      longitude,
    )
    if (!gate.ok) {
      res.status(409).json({ error: gate.error, code: gate.code })
      return
    }

    // Ciclo 35: entregar un mandado con código de confirmación activo exige
    // haberlo presentado antes (`delivery-code/verify`). Sin código generado
    // por el cliente, el flujo es el de siempre.
    // Ciclo 81: obligatorio en toda entrega, mandado o comida. Si el cliente
    // todavía no lo generó, lo genera en su app al pedírselo el repartidor.
    if (status === 'DELIVERED' && !orderForGate.delivery_code_verificado) {
      res.status(409).json({
        error: 'Para cerrar la entrega pide al cliente el código de su app e ingrésalo.',
        code: 'delivery_code_required',
      })
      return
    }

    // Ciclo 44: un pedido de comercio se recoge en el local presentando el
    // código que el panel generó al marcar LISTO. Sin la verificación, pasar a
    // PICKED_UP sería teatro: el repartidor diría que recogió algo que sigue en
    // la vitrina. La verificación vive en `POST /orders/:id/pickup-code/verify`
    // y solo se puede hacer mientras el pedido está ASSIGNED.
    if (orderStatus === 'PICKED_UP' && assigned.order_kind === 'MERCHANT') {
      const pickup = await queryOne<{ pickup_code_verified_at: Date | null }>(
        `SELECT pickup_code_verified_at FROM merchant_orders WHERE order_id = $1`,
        [req.params.id],
      )
      if (!pickup?.pickup_code_verified_at) {
        res.status(409).json({
          error: 'Este pedido tiene código de recojo. Preséntalo en el local para recogerlo.',
          code: 'pickup_code_required',
        })
        return
      }
    }

    // 2026-11-12: con el código validado, terminar la entrega es también darla
    // por recibida —el código es la confirmación del cliente—. Ya no queda en
    // DELIVERED esperando un segundo botón. Ver `services/cierreEntrega.ts`.
    if (status === 'DELIVERED') {
      const cierre = await completarEntrega(String(req.params.id), 'DRIVER', req.user!.userId)
      if (!cierre) {
        res.status(409).json({ error: 'El pedido cambió o fue cancelado. Actualiza su estado.', code: 'pedido_cambio' })
        return
      }
      res.json({ success: true, status: 'COMPLETED_CONFIRMED' })
      return
    }

    // El cliente puede cancelar mientras se comprueba el GPS/código. No
    // reabrir una cancelación ni entregar una orden cuya asignación terminó.
    const avanzado = await queryOne(
      `UPDATE orders SET status = $1 WHERE id = $2 AND status = $3
        AND EXISTS (SELECT 1 FROM deliveries d WHERE d.order_id = orders.id
                     AND d.driver_id = $4 AND d.released_at IS NULL) RETURNING id`,
      [orderStatus, req.params.id, assigned.status, req.user!.userId],
    )
    if (!avanzado) {
      res.status(409).json({ error: 'El pedido cambió o fue cancelado. Actualiza su estado.', code: 'pedido_cambio' })
      return
    }
    // Un `IN_TRANSIT` repetido (la cola offline reenvía) no puede borrar que ya
    // llegó a la entrega: el cliente perdería el código recién habilitado.
    const repiteEnCamino = status === 'IN_TRANSIT' && assigned.delivery_status === 'ARRIVED_TO_DROPOFF'
    if (!repiteEnCamino) {
      await query(
        'UPDATE deliveries SET status = $1 WHERE order_id = $2 AND driver_id = $3 AND released_at IS NULL',
        [status, req.params.id, req.user!.userId]
      )
    }

    // Llegar al punto y tener el encargo son dos momentos, y entre medio está
    // la espera a que se lo entreguen. `picked_up_at` se escribía al llegar, así
    // que esa espera se contaba como tiempo de entrega en el DW.
    if (status === 'ARRIVED_TO_PICKUP') {
      await query(
        'UPDATE deliveries SET arrived_at = now() WHERE order_id = $1 AND driver_id = $2',
        [req.params.id, req.user!.userId]
      )
      // Ciclo 44: el pedido de comercio se recoge de verdad al llegar al local,
      // con el código ya verificado. `merchant_orders` refleja el momento.
      if (assigned.order_kind === 'MERCHANT') {
        await marcarRecogido(String(req.params.id))
      }
    }
    if (status === 'IN_TRANSIT' && !repiteEnCamino) {
      await query(
        'UPDATE deliveries SET picked_up_at = now() WHERE order_id = $1 AND driver_id = $2',
        [req.params.id, req.user!.userId]
      )
    }
    if (status === 'DELIVERED') {
      await query(
        'UPDATE deliveries SET delivered_at = now() WHERE order_id = $1 AND driver_id = $2',
        [req.params.id, req.user!.userId]
      )
      // Código de un solo uso: ya se presentó y se entregó, se limpia.
      if (orderForGate.delivery_code_hash) {
        await query(
          `UPDATE orders
           SET delivery_code_hash = NULL, delivery_code_expires_at = NULL, delivery_code_verified_at = NULL
           WHERE id = $1`,
          [req.params.id]
        )
      }
    }

    // Cada cambio llega al celular del cliente (2026-11-12: con título propio y
    // el rubro, para que la notificación abra el seguimiento correcto). El de
    // "llegó" es el que más importa: es cuando tiene que salir a la puerta.
    const order = await queryOne<DbOrder & { order_kind: string | null }>(
      'SELECT client_id, recipient_type, recipient_name, order_kind FROM orders WHERE id = $1',
      [req.params.id]
    )
    if (order) {
      const esComida = order.order_kind === 'MERCHANT'
      const cosa = esComida ? 'tu pedido' : 'tu encargo'
      const avisos: Record<string, { titulo: string; texto: string }> = {
        ARRIVED_TO_PICKUP: {
          titulo: 'Tu repartidor llegó al recojo',
          texto: esComida ? 'Está en el local recogiendo tu pedido.' : 'Está en el punto de recojo.',
        },
        IN_TRANSIT: { titulo: 'Va en camino', texto: `Tu repartidor ya lleva ${cosa} hacia la entrega.` },
        ARRIVED_TO_DROPOFF: {
          titulo: 'Tu repartidor llegó',
          texto: 'Sal a recibirlo. Genera el código de entrega en la app y díctaselo.',
        },
        DELIVERED: {
          titulo: esComida ? 'Pedido entregado' : 'Mandado entregado',
          // "Tu pedido fue entregado" a quien no estaba en la puerta no le dice
          // nada. Si el mandado era para otra persona, el aviso nombra a quien
          // lo recibió, que es lo que el cliente necesita saber.
          texto:
            order.recipient_type === 'OTHER' && order.recipient_name
              ? `Tu encargo fue entregado a ${order.recipient_name}. Confírmalo en la app.`
              : `Entregamos ${cosa}. Confírmalo en la app.`,
        },
      }
      const aviso = avisos[status]
      if (aviso) {
        notifyUser(order.client_id, aviso.titulo, aviso.texto, {
          type: 'status_change',
          orderId: req.params.id,
          orderKind: order.order_kind ?? 'ERRAND',
        }).catch(() => {})
      }
    }

    // El cambio ya está guardado: se avisa a la room desde acá y no solo por el
    // `driver:status` que reenvía el teléfono del repartidor. Sin socket (navegando
    // en Maps, mala señal) el cliente se quedaba esperando al sondeo.
    getIo().to(`order:${req.params.id}`).emit('order:status', {
      orderId: String(req.params.id),
      status,
      timestamp: new Date().toISOString(),
    })

    res.json({ success: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Orders] delivery-status error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Ciclo 35: código de confirmación de entrega ──
//
// El cliente genera un código de 6 dígitos cuando quiere asegurarse de que la
// entrega se hace en persona. Se lo dicta al repartidor cara a cara — no por
// chat ni por push — y el repartidor lo ingresa para poder marcar DELIVERED.
// El servidor guarda solo el SHA-256, nunca el código en plano.

router.post('/orders/:id/delivery-code', requireAuth, requireRole('CLIENT'), async (req: Request, res: Response) => {
  try {
    const order = await queryOne<{ client_id: string; status: string; driver_id: string | null }>(
      `SELECT o.client_id, o.status, d.driver_id
       FROM orders o
       LEFT JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
       WHERE o.id = $1`,
      [req.params.id]
    )
    if (!order) {
      res.status(404).json({ error: 'Order not found' })
      return
    }
    if (order.client_id !== req.user!.userId) {
      res.status(403).json({ error: 'Not your order' })
      return
    }
    // Solo mientras el mandado se está haciendo: sin repartidor asignado no
    // hay a quién pedirle que lo valide, y entregado no hay nada que validar.
    if (!order.driver_id || order.status === 'DELIVERED' || order.status === 'COMPLETED_CONFIRMED' || order.status === 'CANCELLED') {
      res.status(409).json({ error: 'Solo se genera con un repartidor en camino' })
      return
    }

    const code = generateDeliveryCode()
    await query(
      `UPDATE orders
       SET delivery_code_hash = $1, delivery_code_expires_at = now() + ($2 || ' minutes')::interval, delivery_code_verified_at = NULL
       WHERE id = $3`,
      [hashDeliveryCode(String(req.params.id), code), String(DELIVERY_CODE_TTL_MINUTES), req.params.id]
    )

    // El repartidor se entera por push: está con la app en segundo plano o en
    // otra pantalla. El código NO viaja — se lo dicta el cliente en persona.
    notifyUser(
      order.driver_id,
      'Código de confirmación',
      'El cliente generó un código para validar la entrega. Pídelo en persona antes de entregar.',
      { type: 'delivery_code', orderId: String(req.params.id) }
    ).catch(() => {})

    res.status(201).json({
      // Única vez que el código sale del servidor. Si se pierde, se regenera
      // (invalida el anterior).
      code,
      expiresAt: new Date(Date.now() + DELIVERY_CODE_TTL_MINUTES * 60_000).toISOString(),
    })
  } catch (err) {
    console.error('[Orders] delivery-code error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Verificar el código antes de entregar. Sin rate limit sería forzable a la
// fuerza: 6 dígitos, 10^6 combinaciones, y el servidor no tendría por qué
// aceptar 10^6 peticiones. Con 5/min por repartidor, un ataque lleva horas.
router.post('/orders/:id/delivery-code/verify', requireAuth, requireRole('DRIVER'), deliveryCodeLimiter, async (req: Request, res: Response) => {
  try {
    const { code } = z.object({
      code: z.string().regex(/^\d{6}$/),
    }).parse(req.body)

    const order = await queryOne<{
      driver_id: string | null
      delivery_code_hash: string | null
      delivery_code_pendiente: boolean
      delivery_code_activo: boolean
    }>(
      `SELECT d.driver_id, o.delivery_code_hash,
              ${SQL_CODIGO_ENTREGA_PENDIENTE} AS delivery_code_pendiente,
              ${SQL_CODIGO_ENTREGA_ACTIVO} AS delivery_code_activo
       FROM orders o
       LEFT JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
       WHERE o.id = $1`,
      [req.params.id]
    )
    if (!order) {
      res.status(404).json({ error: 'Order not found' })
      return
    }
    if (order.driver_id !== req.user!.userId) {
      res.status(403).json({ error: 'Not your delivery' })
      return
    }
    if (!order.delivery_code_pendiente) {
      res.status(409).json({
        error: 'El cliente todavía no generó el código. Pídele que lo genere en su app.',
        code: 'no_active_code',
      })
      return
    }
    // Vencido sigue exigiéndose (ciclo 81), pero ya no vale: el cliente genera
    // otro desde su app y te lo dicta.
    if (!order.delivery_code_activo) {
      res.status(409).json({
        error: 'El código venció. Pide al cliente que genere uno nuevo en su app.',
        code: 'code_expired',
      })
      return
    }

    if (hashDeliveryCode(String(req.params.id), code) !== order.delivery_code_hash) {
      res.status(409).json({ error: 'Código incorrecto. Pídelo de nuevo al cliente.', code: 'invalid_code' })
      return
    }

    await query('UPDATE orders SET delivery_code_verified_at = now() WHERE id = $1', [req.params.id])
    // 2026-11-12: el cliente ve en el acto que su código fue correcto.
    getIo().to(`order:${req.params.id}`).emit('order:delivery-code-verified', { orderId: String(req.params.id) })
    res.json({ success: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Orders] delivery-code verify error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.put('/orders/:id/status', requireAuth, async (req: Request, res: Response) => {
  try {
    // Antes era `z.string().min(1)`: entraba cualquier texto y quedaba guardado
    // como estado del pedido. El cliente además solo decide dos cosas —dar la
    // entrega por buena o cancelar—; el resto del recorrido lo mueve el
    // repartidor por `delivery-status`.
    const { status, lateCancelAck, cancelMotivo, cancelNotas, soloSiBuscando, noRefundAck, cancelConfirm } = z
      .object({
        status: z.enum(CLIENT_SETTABLE_STATUSES as [OrderStatus, ...OrderStatus[]]),
        // Ciclo 77: el cliente confirmó el aviso de la cláusula 5. Solo se exige
        // al cancelar con el encargo ya recogido; ver más abajo.
        lateCancelAck: z.literal(true).optional(),
        // 2026-11-09: por qué cancela el cliente. Opcional para no romper apps
        // viejas; la app nueva lo exige antes de dejar cancelar.
        cancelMotivo: z.enum(CANCEL_MOTIVOS_CLIENTE).optional(),
        cancelNotas: z.string().trim().max(500).optional(),
        soloSiBuscando: z.literal(true).optional(),
        noRefundAck: z.literal(true).optional(),
        cancelConfirm: z.string().trim().toUpperCase().max(12).optional(),
      })
      .parse(req.body)

    const order = await queryOne<DbOrder & { driver_id?: string; codigo_validado?: boolean }>(
      // `item_description` la usa el texto de la notificación de cancelación.
      // No estaba en el SELECT, así que llegaba `undefined` y el aviso caía
      // siempre al texto genérico.
      `SELECT o.client_id, o.status, o.item_description, o.order_kind, o.payment_status, d.driver_id,
              (o.delivery_code_verified_at IS NOT NULL) AS codigo_validado
       FROM orders o
       LEFT JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
       WHERE o.id = $1`,
      [req.params.id]
    )
    if (!order) {
      res.status(404).json({ error: 'Order not found' })
      return
    }
    if (order.client_id !== req.user!.userId) {
      res.status(403).json({ error: 'Not your order' })
      return
    }
    // 2026-11-12: con el código de entrega validado el cliente ya recibió el
    // encargo. Cancelar ahí sería quedárselo sin pagar la tarifa.
    if (status === 'CANCELLED' && order.codigo_validado) {
      res.status(409).json({ error: 'Ya recibiste tu encargo: el repartidor validó tu código. No se puede cancelar.', code: 'entrega_recibida' })
      return
    }
    if (soloSiBuscando && (status !== 'CANCELLED' || order.status !== 'PENDING_ASSIGNMENT')) {
      res.status(409).json({ error: 'El mandado ya no está buscando repartidor. Revisa su estado antes de cancelar.', code: 'pedido_ya_asignado' })
      return
    }

    if (status === 'CANCELLED' && order.order_kind === 'MERCHANT' && cancelMotivo && !CANCEL_MOTIVOS_COURIER.includes(cancelMotivo)) {
      res.status(400).json({
        error: 'Elige uno de los motivos personales disponibles para cancelar este pedido.',
        code: 'courier_cancel_reason_invalid',
      })
      return
    }

    // Ciclo 81: un pedido de comercio SIN PAGAR sí lo cancela el cliente. La
    // cocina no lo vio (el tablero filtra por pagado), la flota tampoco, y no
    // hay dinero que devolver: es el "ya no lo quiero" de la pantalla de pago.
    // El pagado exige la confirmación sin reembolso de más abajo.
    // Con comprobante en revisión (QR manual) no: el cliente dice haber pagado,
    // y lo resuelve el comercio confirmando o rechazando.
    if (status === 'CANCELLED' && order.order_kind === 'MERCHANT' && order.payment_status === 'awaiting_confirmation') {
      res.status(409).json({
        error: 'El local está revisando tu pago. Si no lo confirma en 20 minutos, el pedido se cancela solo.',
        code: 'pago_en_revision',
      })
      return
    }
    if (status === 'CANCELLED' && order.order_kind === 'MERCHANT' && order.payment_status !== 'paid') {
      const cancelado = await cancelarComercioSinPagar(String(req.params.id), 'CLIENTE_DESISTIO', req.user!.userId)
      if (!cancelado) {
        res.status(409).json({ error: 'Este pedido ya no se puede cancelar.', code: 'merchant_not_cancellable' })
        return
      }
      res.json({ success: true })
      return
    }

    if (status === 'CANCELLED' && order.order_kind === 'MERCHANT' && order.payment_status === 'paid') {
      if (!noRefundAck || cancelConfirm !== 'CANCELAR' || !cancelMotivo) {
        res.status(409).json({
          error: 'Elige un motivo, escribe CANCELAR y acepta que el dinero pagado por la comida no será reembolsado.',
          code: 'courier_cancel_confirmation_required',
        })
        return
      }
      if (cancelMotivo === 'OTRO' && (cancelNotas?.length ?? 0) < 10) {
        res.status(400).json({ error: 'Explica el motivo con al menos 10 caracteres.', code: 'cancel_details_required' })
        return
      }
      const textoMotivo = cancelMotivo === 'OTRO' ? 'Otro motivo personal' : CANCEL_MOTIVO_TEXTO[cancelMotivo]
      const notas = `${textoMotivo}${cancelNotas ? ` — ${cancelNotas}` : ''}`
      const cancelado = await cancelarCourierPagado(String(req.params.id), req.user!.userId, notas)
      if (!cancelado) {
        res.status(409).json({ error: 'El pedido cambió o ya fue entregado. Actualiza su estado.', code: 'merchant_not_cancellable' })
        return
      }
      res.json({ success: true })
      return
    }

    // Confirmar solo tiene sentido sobre algo ya entregado. Sin esto se podía
    // saltar de `ASSIGNED` a `COMPLETED_CONFIRMED` —capturando el pago— sin que
    // el encargo se hubiera recogido ni entregado.
    if (!canTransition(order.status, status)) {
      res.status(409).json({
        error: `No se puede pasar de ${order.status} a ${status}`,
      })
      return
    }

    // Cancelar tiene su propia tabla de permisos (ciclo 38): el cliente puede
    // hacerlo también después del recojo, cosa que un repartidor no puede —lo
    // suyo es soltarlo—. Mismo estado de partida, permisos distintos.
    //
    // Los Courier pagados se resuelven arriba con confirmación sin reembolso.
    if (status === 'CANCELLED' && order.order_kind === 'MERCHANT') {
      res.status(409).json({
        error: 'Un pedido de comercio no se cancela desde la app. Contacta al local.',
        code: 'merchant_not_cancellable',
      })
      return
    }
    if (status === 'CANCELLED' && !canClientCancel(order.status)) {
      res.status(409).json({ error: `No se puede cancelar un mandado en ${order.status}` })
      return
    }

    // Con el encargo ya recogido, cancelar le cuesta el encargo al cliente y la
    // tarifa se da por devengada (D12). La app se lo advierte ANTES de que
    // confirme; acá solo se registra con qué motivo se fue, que es lo que
    // distingue en el DW un arrepentimiento barato de uno que le costó a
    // alguien el viaje entero.
    const conEncargoEnMano = status === 'CANCELLED' && tieneEncargoEnMano(order.status)
    const cancelReason = conEncargoEnMano ? 'CLIENTE_DESISTIO_CON_ENCARGO' : 'CLIENTE_DESISTIO'

    // Ciclo 77: perder el encargo exige haber aceptado el aviso en la pantalla
    // que decide (cláusula 5). Sin `lateCancelAck` no se cancela: una app vieja,
    // la cola offline o un cliente HTTP directo no pueden hacerle perder el
    // encargo a nadie sin que quede constancia de que lo aceptó.
    if (conEncargoEnMano && !lateCancelAck) {
      res.status(409).json({
        error:
          'El repartidor ya recogió tu encargo. Para cancelar tienes que aceptar que la tarifa se cobra y el encargo queda para él.',
        code: 'late_cancel_ack_required',
      })
      return
    }

    // El motivo viaja en el MISMO UPDATE que el estado: el trigger del DW solo
    // ve `NEW`, y esta es la única forma de que el hecho sepa por qué murió sin
    // abrir una segunda vía de escritura al fact.
    if (status === 'CANCELLED') {
      // El motivo que eligió el cliente va en `cancel_notes` (texto): el código
      // del DW (`cancel_reason_code`) sigue siendo el de siempre, porque es FK
      // de `dim_motivos_cancelacion` y un valor nuevo rompería el trigger.
      const notas = cancelMotivo
        ? `${CANCEL_MOTIVO_TEXTO[cancelMotivo]}${cancelNotas ? ` — ${cancelNotas}` : ''}`
        : (cancelNotas || null)
      const actualizado = await queryOne('UPDATE orders SET status = $1, cancel_reason_code = $3, cancel_notes = $4 WHERE id = $2 AND status = $5 RETURNING id', [
        status,
        req.params.id,
        cancelReason,
        notas,
        order.status,
      ])
      if (!actualizado) {
        res.status(409).json({ error: 'El estado del mandado cambió. Actualiza y vuelve a intentarlo.', code: 'pedido_cambio' })
        return
      }
    } else {
      await query('UPDATE orders SET status = $1 WHERE id = $2', [status, req.params.id])
    }

    if (status === 'COMPLETED_CONFIRMED') {
      // `PAID`, no `CAPTURED`: un mandado no pasa por pasarela —se cobra en
      // mano al entregar— así que esto no captura nada, solo lo da por cobrado.
      // Los cobros con pasarela son del módulo Courier.
      await query(
        `UPDATE payments SET status = 'PAID', captured_at = now()
         WHERE order_id = $1`,
        [req.params.id]
      )
      // Trazabilidad: snapshot en la tabla de auditoría.
      const snap = await queryOne<Record<string, unknown>>(
        'SELECT * FROM orders WHERE id = $1', [req.params.id]
      )
      await query(
        `INSERT INTO order_audit (order_id, client_id, driver_id, action, snapshot)
         VALUES ($1, $2, $3, 'ORDER_COMPLETED', $4::jsonb)`,
        [req.params.id, order.client_id, order.driver_id ?? null, snap]
      )
      // Notify driver that payment was captured
      if (order.driver_id) {
        notifyUser(
          order.driver_id,
          'Pago capturado',
          `El cliente confirmó la entrega. Pago procesado.`,
          { type: 'payment_received', orderId: req.params.id }
        ).catch(() => {})
      }
    }
    if (status === 'CANCELLED') {
      // Trazabilidad: snapshot en la auditoría ANTES de borrar.
      const snap = await queryOne<Record<string, unknown>>(
        'SELECT * FROM orders WHERE id = $1', [req.params.id]
      )
      await query(
        `INSERT INTO order_audit (order_id, client_id, driver_id, action, snapshot, cancelled_by, reason_code,
                                  late_cancel_ack_at, late_cancel_terms_version)
         VALUES ($1, $2, $3, 'ORDER_CANCELLED', $4::jsonb, $5, $6, $7, $8)`,
        [
          req.params.id,
          order.client_id,
          order.driver_id ?? null,
          snap,
          req.user!.userId,
          cancelReason,
          // La constancia de la cláusula 5 vive acá porque el pedido se borra.
          conEncargoEnMano ? new Date() : null,
          conEncargoEnMano ? TERMS_VERSION : null,
        ]
      )
      // Notificar la cancelación. Quien cancela no necesita que le avisen de
      // su propia acción — el cliente que ve cómo su mandado desaparece sin
      // aviso (lo canceló el repartidor o el admin) sí.
      const cancelledByDriver = order.driver_id != null && req.user!.userId === order.driver_id
      const cancelledByClient = req.user!.userId === order.client_id
      const motivo = cancelledByClient ? motivoParaRepartidor(cancelMotivo) : undefined
      if (order.driver_id && !cancelledByDriver) {
        // Con el encargo ya en su moto, el aviso no es "se canceló" a secas: es
        // que puede disponer de lo que lleva (D12). Se le dice explícitamente,
        // porque si no lo natural es suponer que hay que devolverlo y el viaje
        // se le queda sin compensación de ninguna clase.
        notifyUser(
          order.driver_id,
          conEncargoEnMano ? 'El cliente canceló — el encargo es tuyo' : 'Mandado cancelado',
          conEncargoEnMano
            ? 'Canceló con el encargo ya recogido, así que puedes disponer de él. No tienes que devolverlo.'
            : `${cancelledByClient ? 'El cliente canceló' : 'Se canceló'} ${
                order.item_description ? `"${order.item_description.slice(0, 60)}"` : 'el mandado que tenías asignado'
              }.${motivo ? ` Motivo: ${motivo}.` : ''}`,
          { type: 'order_cancelled', orderId: req.params.id, orderKind: order.order_kind ?? 'ERRAND' }
        ).catch(() => {})
      }
      if (!cancelledByClient) {
        notifyUser(
          order.client_id,
          'Mandado cancelado',
          order.item_description
            ? `"${order.item_description.slice(0, 60)}" fue cancelado.`
            : 'Tu mandado fue cancelado.',
          { type: 'order_cancelled', orderId: req.params.id, orderKind: order.order_kind ?? 'ERRAND' }
        ).catch(() => {})
      }
      // Avisa en vivo a clientes/repartidor conectados a la room del pedido, y
      // a los repartidores que lo tenían en su lista de disponibles sin haberlo
      // aceptado (esos no están en la room del pedido).
      // Primero el motivo, después el borrado: el repartidor que ya tiene el
      // encargo necesita saber que puede disponer de él (D12).
      const cancelado = { orderId: String(req.params.id), reason: cancelReason, ...(motivo ? { motivo } : {}) }
      getIo().to(`order:${req.params.id}`).emit('order:cancelled', cancelado)
      // Al repartidor también por su room: puede no estar mirando la entrega.
      if (order.driver_id && !cancelledByDriver) {
        getIo().to(`user:${order.driver_id}`).emit('order:cancelled', cancelado)
      }
      // 2026-12-01: y a quien tenía una oferta viva. No está en la room del
      // pedido, y con solo el `order:deleted` el mandado le desaparecía de la
      // lista sin decirle que fue el cliente quien lo canceló. Las ofertas caen
      // con el pedido (CASCADE), así que se leen antes de borrarlo.
      const ofertantes = await query<{ driver_id: string }>(
        `SELECT DISTINCT driver_id FROM order_bids WHERE order_id = $1 AND status = 'PENDING'`,
        [req.params.id],
      ).catch(() => [] as { driver_id: string }[])
      for (const { driver_id } of ofertantes) {
        if (driver_id === order.driver_id) continue
        getIo().to(`user:${driver_id}`).emit('order:cancelled', cancelado)
      }
      getIo().to(`order:${req.params.id}`).emit('order:deleted', { orderId: String(req.params.id) })
      getIo().to(DRIVERS_ROOM).emit('order:deleted', { orderId: String(req.params.id) })
      // Historial solo con pedidos completados: la cancelada se borra de la BD
      // (payments y deliveries caen por CASCADE).
      await borrarPedidoSiNoTieneDinero(String(req.params.id))
    }

    res.json({ success: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Orders] status error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Ciclo 17 — el cliente sube/baja la tarifa de envío (estilo inDrive) mientras
// el pedido espera repartidor. Broadcast en vivo a los drivers conectados.
router.put('/orders/:id/fee', requireAuth, async (req: Request, res: Response) => {
  try {
    // Rango desde `pricing.ts`: el literal duplicado se desincronizaba con el
    // stepper del cliente.
    const { deliveryFee } = z.object({ deliveryFee: z.number().min(MIN_FEE) }).parse(req.body)
    const fee = roundFee(deliveryFee)

    const order = await queryOne<{ client_id: string; status: string; cobrado: boolean }>(
      `SELECT o.client_id, o.status,
              EXISTS (
                SELECT 1 FROM payments p
                 WHERE p.order_id = o.id AND p.provider_payment_id IS NOT NULL
              ) AS cobrado
         FROM orders o WHERE o.id = $1`,
      [req.params.id]
    )
    if (!order) { res.status(404).json({ error: 'Order not found' }); return }
    if (order.client_id !== req.user!.userId) { res.status(403).json({ error: 'Not your order' }); return }
    if (order.status !== 'PENDING_ASSIGNMENT') { res.status(409).json({ error: 'Only pending orders can change the fee' }); return }

    // El precio se congela cuando se emite el cargo. Un cambio posterior solo
    // vale para pedidos nuevos, nunca para uno ya cobrado: reescribir el
    // importe dejaría lo pagado y lo pactado diciendo cosas distintas.
    //
    // Antes esto era un `WHERE ... provider_payment_id IS NULL` que no hacía
    // nada en silencio: la tarifa del pedido cambiaba, el registro de pago no,
    // y el cliente veía un precio nuevo sobre un cobro viejo.
    if (order.cobrado) {
      res.status(409).json({
        error: 'Este pedido ya tiene un cobro emitido: su precio no cambia.',
        code: 'precio_congelado',
      })
      return
    }

    await query('UPDATE orders SET delivery_fee = $1 WHERE id = $2', [fee, req.params.id])
    const pricing = priceOrder(fee)
    await query(
      `UPDATE payments SET total_amount = $1, platform_commission = $2, driver_earnings = $3
       WHERE order_id = $4 AND provider_payment_id IS NULL`,
      [pricing.totalAmount, pricing.platformCommission, pricing.driverEarnings, req.params.id]
    )

    // A los repartidores (que ven el pedido en su lista de disponibles) y a la
    // room del pedido (el propio cliente, por si tiene la app en otro
    // dispositivo). Antes era un `getIo().emit` a todos los sockets conectados:
    // le contaba a cada cliente de la plataforma el id y la tarifa de un pedido
    // ajeno, y era el mismo patrón de "emitir sin destinatario" que provocó el
    // bug de la pantalla de espera.
    const feePayload = {
      orderId: String(req.params.id),
      deliveryFee: fee,
      timestamp: new Date().toISOString(),
    }
    getIo().to(DRIVERS_ROOM).emit('order:fee', feePayload)
    getIo().to(`order:${req.params.id}`).emit('order:fee', feePayload)

    // 2026-11-15: quien ya ofertó por este mandado se entera del precio nuevo
    // aunque tenga la app cerrada (puede volver a ofertar).
    query<{ driver_id: string }>(
      `SELECT DISTINCT driver_id FROM order_bids WHERE order_id = $1 AND status = 'PENDING'`,
      [req.params.id],
    )
      .then((filas) =>
        notifyUsers(
          filas.map((f) => f.driver_id),
          'El cliente cambió la tarifa',
          `Ahora ofrece S/ ${Number(fee).toFixed(2)} por un mandado en el que ofertaste.`,
          { type: 'fee_changed', orderId: req.params.id },
          { clave: `fee_changed:${req.params.id}:${fee}` },
        ),
      )
      .catch(() => {})

    res.json({ success: true, deliveryFee: fee })
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: err.errors[0].message }); return }
    console.error('[Orders] fee error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * Posición del repartidor por HTTP, para cuando el socket no está disponible:
 * con la app en segundo plano —por ejemplo mientras navega en Google Maps— el
 * seguimiento del cliente se congelaba justo en el tramo en que más lo mira.
 *
 * Hace lo mismo que `driver:gps` por socket: historial, última posición conocida
 * y aviso en vivo a la room del pedido.
 */
router.post('/orders/:id/driver-location', requireAuth, requireRole('DRIVER'), async (req: Request, res: Response) => {
  try {
    const { latitude, longitude, timestamp } = z.object({
      latitude: z.number(), longitude: z.number(), timestamp: z.string(),
    }).parse(req.body)

    // Solo el repartidor asignado. Antes bastaba con `requireAuth` porque esto
    // solo escribía el historial propio; ahora que emite a la room del pedido,
    // sin esta comprobación cualquiera podría mandarle al cliente la posición
    // que se le antoje sobre un mandado ajeno.
    const delivery = await queryOne<{ driver_id: string }>(
      'SELECT driver_id FROM deliveries WHERE order_id = $1 AND released_at IS NULL',
      [req.params.id]
    )
    if (!delivery || delivery.driver_id !== req.user!.userId) {
      res.status(403).json({ error: 'Not your delivery' })
      return
    }

    await query(
      `INSERT INTO driver_gps_history (driver_id, latitude, longitude, recorded_at)
       VALUES ($1, $2, $3, $4)`,
      [req.user!.userId, latitude, longitude, timestamp]
    )

    // Sin esto el repartidor seguía contando como "sin reportar" y el barrido de
    // presencia lo sacaba de línea a los cinco minutos de abrir el navegador.
    await query(
      `INSERT INTO driver_gps_track (driver_id, last_lat, last_lng, is_online, updated_at)
       VALUES ($1, $2, $3, true, now())
       ON CONFLICT (driver_id)
       DO UPDATE SET last_lat = $2, last_lng = $3, updated_at = now()`,
      [req.user!.userId, latitude, longitude]
    )

    getIo().to(`order:${req.params.id}`).emit('driver:location', {
      driverId: req.user!.userId,
      latitude,
      longitude,
      orderId: String(req.params.id),
      timestamp,
    })

    res.json({ success: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.post('/orders/:id/receipt', requireAuth, requireRole('DRIVER'), upload.single('receipt'), async (req: Request, res: Response) => {
  try {
    // Ciclo 41: el `Content-Type` lo declara quien sube. Los primeros bytes no.
    if (req.file) {
      const ruta = resolveReceiptPath(req.file.filename)
      if (!ruta || !(await verificarArchivoSubido(ruta, req.file.mimetype))) {
        res.status(400).json({ error: 'Ese archivo no es una imagen válida' })
        return
      }
    }

    if (!req.file) {
      res.status(400).json({ error: 'No image provided' })
      return
    }

    const order = await queryOne<DbOrder & { driver_id?: string }>(
      `SELECT o.*, d.driver_id FROM orders o
       LEFT JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
       WHERE o.id = $1`,
      [req.params.id]
    )

    if (!order) {
      res.status(404).json({ error: 'Order not found' })
      return
    }

    if (order.driver_id !== req.user!.userId) {
      res.status(403).json({ error: 'Not your delivery' })
      return
    }

    // Ciclo 19: no hay compra que rendir. El endpoint sigue dormido (la app no
    // lo llama) hasta que la foto vuelva como prueba de recojo dentro del chat.
    //
    // Ciclo 28: en la base va SOLO el nombre del archivo, no `/uploads/<x>`.
    // Guardar una ruta invitaba a construir la URL pública con ella, y esa URL
    // ya no existe: la foto se pide por `GET /orders/:id/receipt`, que
    // comprueba quién es el que pregunta.
    await query('UPDATE orders SET receipt_image_url = $1 WHERE id = $2', [
      req.file.filename,
      req.params.id,
    ])

    res.json({ receiptUrl: `/orders/${req.params.id}/receipt` })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Orders] receipt upload error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * La foto del encargo, solo para quien tiene algo que ver con el pedido.
 *
 * Sustituye a `express.static('/uploads')`, que la servía a cualquiera que
 * tuviera la URL — sin sesión siquiera. Con los nombres adivinables de entonces,
 * eso era un álbum abierto de encargos ajenos.
 *
 * El nombre viene de la base, pero igual se valida: `POST /offline/sync` deja
 * escribir esa columna con lo que le manden, así que tratarla como confiable
 * sería confiar en el cliente con un rodeo.
 */
router.get('/orders/:id/receipt', requireAuth, async (req: Request, res: Response) => {
  try {
    const row = await queryOne<{
      client_id: string
      driver_id: string | null
      receipt_image_url: string | null
    }>(
      `SELECT o.client_id, d.driver_id, o.receipt_image_url
         FROM orders o
         LEFT JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
        WHERE o.id = $1`,
      [req.params.id],
    )

    if (!row || !row.receipt_image_url) {
      res.status(404).json({ error: 'Receipt not found' })
      return
    }

    const user = req.user!
    const canView =
      user.role === 'PLATFORM_ADMIN' ||
      row.client_id === user.userId ||
      row.driver_id === user.userId
    if (!canView) {
      console.warn(
        `[Orders] 403 receipt — usuario ${user.userId} pidió la foto del pedido ${req.params.id}`,
      )
      res.status(403).json({ error: 'Not your order' })
      return
    }

    const filePath = resolveReceiptPath(row.receipt_image_url)
    if (!filePath) {
      // El nombre guardado no tiene la forma que este servidor genera. O es de
      // antes del ciclo 28, o alguien lo escribió por la cola offline.
      console.error(
        `[Orders] nombre de foto inválido en el pedido ${req.params.id}: ${row.receipt_image_url}`,
      )
      res.status(404).json({ error: 'Receipt not found' })
      return
    }

    // Sin caché intermedia: es una foto privada y no debe quedarse en ningún
    // proxy por el que pase.
    res.setHeader('Cache-Control', 'private, no-store')
    res.sendFile(filePath, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'Receipt not found' })
    })
  } catch (err) {
    console.error('[Orders] receipt read error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})


// ── Contacto (Parte 1) ──
// Un solo punto de control: la contraparte del pedido (nombre + teléfono), solo
// en estados activos y solo para el cliente dueño o el repartidor asignado.
// ── Repartidores cerca (ciclo 20) ──
// Alimenta los puntos que el cliente ve moverse mientras espera. Devuelve
// posiciones ANÓNIMAS y difuminadas: nunca `driver_id`, nunca el nombre, nunca
// la coordenada real. `GET /gps/drivers`, que sí devuelve todo eso, no puede
// usarse acá — sería un rastreador de personas al alcance de cualquier cliente.
router.get('/orders/:id/nearby-drivers', requireAuth, async (req: Request, res: Response) => {
  try {
    const order = await queryOne<{
      client_id: string
      status: string
      pickup_lat: string | null
      pickup_lng: string | null
    }>(
      'SELECT client_id, status, pickup_lat, pickup_lng FROM orders WHERE id = $1',
      [req.params.id]
    )

    if (!order) {
      res.status(404).json({ error: 'Order not found' })
      return
    }
    // Mismo criterio que `GET /orders/:id/contact`: solo el dueño del pedido.
    if (order.client_id !== req.user!.userId) {
      res.status(403).json({ error: 'Not your order' })
      return
    }

    const empty = { count: 0, points: [], radiusKm: NEARBY_RADIUS_KM }

    // Fuera de la espera no hay nada que mostrar, y sin punto de recojo no hay
    // desde dónde medir. Se responde 200 con lista vacía en vez de un error: el
    // cliente está haciendo poll y una transición de estado no es un fallo.
    if (order.status !== 'PENDING_ASSIGNMENT' || order.pickup_lat == null || order.pickup_lng == null) {
      res.json(empty)
      return
    }

    const lat = Number(order.pickup_lat)
    const lng = Number(order.pickup_lng)

    const rows = await findNearbyDrivers(lat, lng)

    res.json({
      // El conteo es real; los puntos son ilustrativos por el difuminado. No
      // inflar este número: es lo único verificable que ve el cliente.
      count: rows.length,
      points: rows.map((r) =>
        blurCoordinate(Number(r.last_lat), Number(r.last_lng), r.driver_id, String(req.params.id))
      ),
      radiusKm: NEARBY_RADIUS_KM,
    })
  } catch (err) {
    console.error('[Orders] nearby-drivers error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Precio sugerido durante la espera (ciclo 20) ──
// Reemplaza los textos por tiempo, que no miraban nada real.
router.get('/orders/:id/fee-suggestion', requireAuth, async (req: Request, res: Response) => {
  try {
    const order = await queryOne<{
      client_id: string
      status: string
      delivery_fee: string
      created_at: Date
      pickup_lat: string | null
      pickup_lng: string | null
    }>(
      'SELECT client_id, status, delivery_fee, created_at, pickup_lat, pickup_lng FROM orders WHERE id = $1',
      [req.params.id]
    )

    if (!order) {
      res.status(404).json({ error: 'Order not found' })
      return
    }
    if (order.client_id !== req.user!.userId) {
      res.status(403).json({ error: 'Not your order' })
      return
    }

    if (order.status !== 'PENDING_ASSIGNMENT' || order.pickup_lat == null || order.pickup_lng == null) {
      res.json({ suggested: null, reason: 'ok', acceptedAverage: null, sampleSize: 0, nearbyCount: 0 })
      return
    }

    const lat = Number(order.pickup_lat)
    const lng = Number(order.pickup_lng)
    const fee = Number(order.delivery_fee)

    const nearbyCount = (await findNearbyDrivers(lat, lng)).length

    // Promedio de lo que SÍ se aceptó cerca, en los últimos 14 días.
    const stats = await queryOne<{ avg_fee: string | null; sample: string }>(
      `SELECT avg(o.delivery_fee) AS avg_fee, count(*) AS sample
         FROM orders o
         JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
        WHERE o.id <> $3
          AND o.created_at > now() - interval '14 days'
          AND o.pickup_lat IS NOT NULL
          AND o.pickup_lng IS NOT NULL
          AND 6371 * acos(LEAST(1, GREATEST(-1,
                cos(radians($1)) * cos(radians(o.pickup_lat)) * cos(radians(o.pickup_lng) - radians($2))
                + sin(radians($1)) * sin(radians(o.pickup_lat))
              ))) <= $4`,
      [lat, lng, req.params.id, NEARBY_RADIUS_KM]
    )

    const sampleSize = Number(stats?.sample ?? 0)
    // Con menos de 5 datos el promedio no significa nada: una recomendación
    // construida sobre tres pedidos es peor que ninguna.
    const acceptedAverage =
      sampleSize >= MIN_SAMPLE_FOR_AVERAGE && stats?.avg_fee != null
        ? roundFee(Number(stats.avg_fee))
        : null

    const waitedSeconds = (Date.now() - new Date(order.created_at).getTime()) / 1000
    const base = { acceptedAverage, sampleSize, nearbyCount }

    // 1. Sin repartidores cerca, subir el precio no cambia nada. Decirlo es más
    //    honesto que empujar una subida que no va a mejorar el resultado.
    if (nearbyCount === 0) {
      res.json({ suggested: null, reason: 'no_drivers', ...base })
      return
    }

    // 2. La tarifa está por debajo de lo que se acepta en la zona.
    if (acceptedAverage != null && fee < acceptedAverage) {
      res.json({ suggested: acceptedAverage, reason: 'below_average', ...base })
      return
    }

    // 3. Hay gente cerca, la tarifa no está baja, y sigue sin tomarse.
    if (waitedSeconds > SLOW_WAIT_SECONDS) {
      res.json({ suggested: roundFee(fee + SLOW_WAIT_BUMP), reason: 'waiting_too_long', ...base })
      return
    }

    res.json({ suggested: null, reason: 'ok', ...base })
  } catch (err) {
    console.error('[Orders] fee-suggestion error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/orders/:id/contact', requireAuth, async (req: Request, res: Response) => {
  try {
    const row = await queryOne<{
      client_id: string
      status: string
      driver_id: string | null
      client_first_name: string
      client_last_name: string
      client_phone: string
      driver_first_name: string | null
      driver_last_name: string | null
      driver_phone: string | null
      client_photo: string | null
      driver_photo: string | null
    }>(
      `SELECT o.client_id, o.status, d.driver_id,
              cu.first_name AS client_first_name, cu.last_name AS client_last_name, cu.phone AS client_phone,
              du.first_name AS driver_first_name, du.last_name AS driver_last_name, du.phone AS driver_phone,
              cu.photo_file_name AS client_photo, du.photo_file_name AS driver_photo
       FROM orders o
       JOIN users cu ON cu.id = o.client_id
       LEFT JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
       LEFT JOIN users du ON du.id = d.driver_id
       WHERE o.id = $1`,
      [req.params.id]
    )

    if (!row) {
      res.status(404).json({ error: 'Order not found' })
      return
    }

    const user = req.user!
    const isOwner = row.client_id === user.userId
    const isAssignedDriver = !!row.driver_id && row.driver_id === user.userId
    const isTerminal = row.status === 'COMPLETED_CONFIRMED' || row.status === 'CANCELLED'

    if (user.role === 'PLATFORM_ADMIN' || isTerminal || (!isOwner && !isAssignedDriver)) {
      res.status(403).json({ error: 'Not allowed' })
      return
    }

    // Teléfono del repartidor sin pedido asignado: no existe contraparte.
    if (isOwner && !row.driver_id) {
      res.status(403).json({ error: 'No driver assigned' })
      return
    }

    const counterpart = isOwner
      ? {
          counterpartRole: 'DRIVER' as const,
          counterpartId: row.driver_id!,
          name: [row.driver_first_name, row.driver_last_name].filter(Boolean).join(' '),
          phone: row.driver_phone ?? '',
          // 2026-11-09: la cara de quien le toca la puerta.
          photoFileName: row.driver_photo,
        }
      : {
          counterpartRole: 'CLIENT' as const,
          counterpartId: row.client_id,
          name: `${row.client_first_name} ${row.client_last_name}`,
          phone: row.client_phone,
          photoFileName: row.client_photo,
        }

    // Ciclo 79: el chat esconde el campo de texto si hay un bloqueo. Se dice
    // si fui yo quien bloqueó —para ofrecer desbloquear— pero no si fue el
    // otro: eso sería avisarle al bloqueado.
    const bloqueo = await queryOne<{ mio: boolean; alguno: boolean }>(
      `SELECT bool_or(blocker_id = $1) AS mio, count(*) > 0 AS alguno
         FROM user_blocks
        WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)`,
      [user.userId, counterpart.counterpartId],
    )

    // Nunca loguear phone en estos handlers.
    res.json({
      ...counterpart,
      canCall: counterpart.phone.length > 0,
      blocked: bloqueo?.alguno ?? false,
      blockedByMe: bloqueo?.mio ?? false,
    })
  } catch (err) {
    console.error('[Orders] contact error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Fase 8: orden activa del repartidor ──
// El badge de mensajes del driver necesita saber su conversación activa sin
// recorrer la lista de available. Devuelve la asignada no terminal, si existe.
router.get('/orders/driver/active', requireAuth, requireRole('DRIVER'), async (req: Request, res: Response) => {
  try {
    const row = await queryOne<OrderRow>(
      `SELECT ${ORDER_COLUMNS}
       FROM orders o
       LEFT JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
       LEFT JOIN users u ON u.id = d.driver_id
       JOIN users cu ON cu.id = o.client_id
       LEFT JOIN merchants m ON m.id = o.merchant_id
       WHERE d.driver_id = $1
         AND o.status IN ('ASSIGNED', 'PICKED_UP', 'IN_TRANSIT')
       ORDER BY o.created_at DESC
       LIMIT 1`,
      [req.user!.userId]
    )

    res.json(row ? mapOrder(row, req.user) : null)
  } catch (err) {
    console.error('[Orders] driver active error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Ciclo 34: calificar al repartidor ──
// Solo el cliente dueño, solo sobre un pedido COMPLETED_CONFIRMED (ya entregado
// y confirmado), y una sola vez: el UNIQUE de `driver_reviews.order_id` es la
// barrera real, y el 23505 que devuelve se traduce a `review_exists` para que
// el móvil no lo muestre como error de servidor.
const reviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(500).optional(),
})

router.post('/orders/:id/review', requireAuth, requireRole('CLIENT'), async (req: Request, res: Response) => {
  try {
    const { rating, comment } = reviewSchema.parse(req.body)

    const order = await queryOne<DbOrder & { driver_id?: string }>(
      // `item_description` la usa el texto de la notificación de cancelación.
      // No estaba en el SELECT, así que llegaba `undefined` y el aviso caía
      // siempre al texto genérico.
      `SELECT o.client_id, o.status, o.item_description, d.driver_id
       FROM orders o
       LEFT JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
       WHERE o.id = $1`,
      [req.params.id]
    )
    if (!order) {
      res.status(404).json({ error: 'Order not found' })
      return
    }
    if (order.client_id !== req.user!.userId) {
      res.status(403).json({ error: 'Not your order' })
      return
    }
    if (order.status !== 'COMPLETED_CONFIRMED') {
      res.status(409).json({ error: 'Solo se califica un pedido confirmado' })
      return
    }
    if (!order.driver_id) {
      res.status(409).json({ error: 'Este pedido no tiene repartidor' })
      return
    }

    try {
      await query(
        `INSERT INTO driver_reviews (order_id, driver_id, client_id, rating, comment)
         VALUES ($1, $2, $3, $4, $5)`,
        [req.params.id, order.driver_id, req.user!.userId, rating, comment?.trim() || null]
      )
    } catch (err) {
      // 23505 = unique_violation sobre `driver_reviews_order_id_key`.
      if ((err as { code?: string }).code === '23505') {
        res.status(409).json({ error: 'Ya calificaste este pedido', code: 'review_exists' })
        return
      }
      throw err
    }

    // Ciclo 35 (T1): el repartidor se entera de su calificación aunque tenga
    // la app cerrada. Antes solo salía en su perfil, que nadie revisa solo.
    notifyUser(
      order.driver_id,
      'Te calificaron',
      // Por la descripción del encargo, no por el id: un fragmento de UUID no
      // le dice nada a nadie y es ruido técnico en una notificación.
      order.item_description
        ? `${rating} ${rating === 1 ? 'estrella' : 'estrellas'} por "${order.item_description.slice(0, 40)}"`
        : `Recibiste ${rating} ${rating === 1 ? 'estrella' : 'estrellas'}`,
      { type: 'driver_review', orderId: String(req.params.id) }
    ).catch(() => {})

    res.status(201).json({ success: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Orders] review error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
