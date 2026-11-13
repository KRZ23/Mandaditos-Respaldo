import type { PoolClient } from 'pg'
import { queryOne, withTransaction } from '../db'
import { getIo, DRIVERS_ROOM } from '../ws/io'
import { notifyUser } from './notifications'
import { hayBloqueo } from './blocks'
import {
  asignarEnTransaccion,
  DRIVER_OCUPADO_SQL,
  ACTIVE_ORDER_STATUSES,
  type AcceptBidResult,
  type AcceptBidSuccess,
} from './bids'
import { DRIVER_STALE_MINUTES } from '../config/nearby'

// ============================================================
// Asignar un mandado sin que el cliente elija una oferta (plan 93)
// ============================================================
// Hasta el plan 93 el único que asignaba era el cliente, eligiendo una oferta.
// Ahora hay dos caminos más, los dos para traspasos:
//
//   · ADMIN — el equipo coordina con un repartidor (por teléfono, fuera de la
//     app) y se lo asigna desde el panel.
//   · SUGGESTION — el repartidor más cercano acepta la sugerencia del sistema.
//
// Los dos asignan a la tarifa ya publicada: el cliente ya la aceptó y ya esperó.
// Debajo usan la MISMA `asignarEnTransaccion` que `acceptBid`, así que la
// garantía de una sola asignación por pedido no cambia.

export type Origen = 'BID' | 'ADMIN' | 'SUGGESTION'

export type MotivoNoElegible =
  | 'driver_not_found'
  | 'driver_inactive'
  | 'driver_offline'
  | 'driver_busy'
  | 'driver_blocked'

/** El texto para quien asigna, por cada motivo. */
export const MENSAJE_NO_ELEGIBLE: Record<MotivoNoElegible | 'order_gone', string> = {
  driver_not_found: 'Ese repartidor no existe.',
  driver_inactive: 'La cuenta de ese repartidor no está activa.',
  driver_offline: 'Ese repartidor no está en línea. Pídele que se conecte y vuelve a intentarlo.',
  driver_busy: 'Ese repartidor ya tiene una entrega en curso o un encargo en custodia.',
  driver_blocked: 'Ese repartidor y el cliente se bloquearon. Elige a otro.',
  order_gone: 'El mandado ya no está esperando repartidor.',
}

/**
 * ¿Puede este repartidor recibir el mandado de este cliente ahora?
 *
 * Lo mismo que se exige para ofertar, salvo el cooldown por abandonos: aquí
 * decide una persona (o el repartidor acepta la sugerencia) y el cooldown existe
 * para frenar al que oferta solo. El turno vigente no se mira aparte: ponerse en
 * línea ya lo exige (`POST /gps/online`), y en línea con GPS fresco es lo que se
 * comprueba.
 */
export async function motivoNoElegible(
  client: PoolClient,
  driverId: string,
  clientId: string,
): Promise<MotivoNoElegible | null> {
  const { rows } = await client.query<{ account_status: string; deleted_at: Date | null; is_driver: boolean; en_linea: boolean }>(
    `SELECT u.account_status, u.deleted_at, COALESCE(u.is_driver, u.role = 'DRIVER') AS is_driver,
            COALESCE(g.is_online AND g.updated_at > now() - ($2 || ' minutes')::interval, false) AS en_linea
       FROM users u
       LEFT JOIN driver_gps_track g ON g.driver_id = u.id
      WHERE u.id = $1`,
    [driverId, String(DRIVER_STALE_MINUTES)],
  )
  const u = rows[0]
  if (!u || !u.is_driver || u.deleted_at) return 'driver_not_found'
  if (u.account_status !== 'ACTIVE') return 'driver_inactive'
  if (!u.en_linea) return 'driver_offline'
  const busy = await client.query(DRIVER_OCUPADO_SQL, [driverId, ACTIVE_ORDER_STATUSES])
  if ((busy.rowCount ?? 0) > 0) return 'driver_busy'
  if (await hayBloqueo(driverId, clientId)) return 'driver_blocked'
  return null
}

export type ResultadoAsignacion = AcceptBidResult | { ok: false; error: MotivoNoElegible | 'order_gone' }

/**
 * Asigna el mandado al repartidor, a la tarifa publicada, sin oferta de por medio.
 *
 * `antes` corre dentro de la misma transacción y con los mismos locks, justo
 * antes de asignar: la sugerencia la usa para comprobar que sigue vigente y
 * marcarla aceptada, sin una ventana entre comprobar y asignar.
 */
export async function asignarDirecto(
  orderId: string,
  driverId: string,
  antes?: (client: PoolClient) => Promise<{ ok: true } | { ok: false; error: 'order_gone' }>,
): Promise<ResultadoAsignacion> {
  return withTransaction(async (client) => {
    const { rows } = await client.query<{ client_id: string; delivery_fee: string }>(
      `SELECT client_id, delivery_fee FROM orders WHERE id = $1 AND status = 'PENDING_ASSIGNMENT'`,
      [orderId],
    )
    const orden = rows[0]
    if (!orden) return { ok: false, error: 'order_gone' } as const

    // Mismo lock por repartidor que `acceptBid` y `releaseDelivery`.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [driverId])

    const motivo = await motivoNoElegible(client, driverId, orden.client_id)
    if (motivo) return { ok: false, error: motivo } as const

    if (antes) {
      const previo = await antes(client)
      if (!previo.ok) return previo
    }

    return asignarEnTransaccion(client, {
      orderId,
      driverId,
      amount: Number(orden.delivery_fee),
      bidId: null,
    })
  })
}

/**
 * Todos los avisos de una asignación, venga de donde venga. Antes vivían en la
 * ruta de aceptar oferta; ahora los comparten las tres formas de asignar.
 */
export async function avisarAsignacion(
  orderId: string,
  result: AcceptBidSuccess,
  origen: Origen,
  bidId: string | null = null,
): Promise<void> {
  const io = getIo()
  const timestamp = new Date().toISOString()

  // El local, si es de comercio: el repartidor necesita saber adónde ir apenas
  // se entera (lo agregó front-post-produccion en `bid:accepted` y en la push).
  const order = await queryOne<{
    order_kind: string
    merchant_id: string | null
    merchant_name: string | null
    pickup_lat: string | null
    pickup_lng: string | null
  }>(
    `SELECT o.order_kind, o.merchant_id, m.name AS merchant_name, o.pickup_lat, o.pickup_lng
       FROM orders o LEFT JOIN merchants m ON m.id = o.merchant_id
      WHERE o.id = $1`,
    [orderId],
  )

  // Al cliente (y a él mismo en otro dispositivo): el mandado ya tiene dueño.
  io.to(`order:${orderId}`).emit('order:status', { orderId, status: 'ASSIGNED', timestamp })
  // Y a los repartidores, para que salga de su lista de disponibles.
  io.to(DRIVERS_ROOM).emit('order:taken', { orderId })

  // Al asignado, por su room de usuario: no está en la del pedido hasta ahora.
  if (origen === 'BID' && bidId) {
    io.to(`user:${result.driverId}`).emit('bid:accepted', {
      orderId,
      bidId,
      amount: result.amount,
      deliveryId: result.deliveryId,
      merchantName: order?.merchant_name ?? null,
    })
  } else if (origen !== 'BID') {
    io.to(`user:${result.driverId}`).emit('delivery:assigned', {
      orderId,
      deliveryId: result.deliveryId,
      amount: result.amount,
      origin: origen,
    })
  }

  // Al comercio: quién va a recoger. Solo para pedidos de comercio.
  if (order?.order_kind === 'MERCHANT' && order.merchant_id) {
    const driver = await queryOne<{ first_name: string; last_name: string; vehicle_plate: string | null }>(
      `SELECT first_name, last_name, vehicle_plate FROM users WHERE id = $1`,
      [result.driverId],
    )
    if (driver) {
      // ETA aproximado: distancia del comercio al punto de recojo a 30 km/h.
      let etaMinutes: number | null = null
      if (order.pickup_lat && order.pickup_lng) {
        const merchantRow = await queryOne<{ lat: string; lng: string }>(
          `SELECT lat, lng FROM merchants WHERE id = $1`,
          [order.merchant_id],
        )
        if (merchantRow) {
          const dlat = ((Number(order.pickup_lat) - Number(merchantRow.lat)) * Math.PI) / 180
          const dlng = ((Number(order.pickup_lng) - Number(merchantRow.lng)) * Math.PI) / 180
          const a =
            Math.sin(dlat / 2) ** 2 +
            Math.cos((Number(merchantRow.lat) * Math.PI) / 180) *
              Math.cos((Number(order.pickup_lat) * Math.PI) / 180) *
              Math.sin(dlng / 2) ** 2
          const distKm = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
          etaMinutes = Math.max(1, Math.round((distKm / 30) * 60))
        }
      }
      io.to(`merchant:${order.merchant_id}`).emit('merchant:order:driver', {
        orderId,
        merchantId: order.merchant_id,
        driverName: `${driver.first_name} ${driver.last_name.charAt(0)}.`,
        driverPlate: driver.vehicle_plate,
        etaMinutes,
      })
    }
  }

  const monto = `S/ ${result.amount.toFixed(2)}`
  const recoge = order?.merchant_name ? ` Recoge en ${order.merchant_name}.` : ''
  const textoRepartidor: Record<Origen, [string, string]> = {
    BID: [
      'Te eligieron',
      order?.merchant_name
        ? `El cliente aceptó tu oferta de ${monto}. Recoge en ${order.merchant_name}.`
        : `El cliente aceptó tu oferta de ${monto}`,
    ],
    ADMIN: ['Te asignaron un mandado', `El equipo te asignó un mandado por ${monto}.${recoge || ' Ábrelo para ver adónde ir.'}`],
    SUGGESTION: ['Mandado asignado', `Es tuyo, por ${monto}.${recoge || ' Ábrelo para ver adónde ir.'}`],
  }
  const [titulo, cuerpo] = textoRepartidor[origen]
  notifyUser(result.driverId, titulo, cuerpo, {
    type: origen === 'BID' ? 'bid_accepted' : 'delivery_assigned',
    orderId,
    orderKind: order?.order_kind ?? 'ERRAND',
  }).catch(() => {})

  // El cliente no eligió esta vez: hay que contárselo.
  if (origen !== 'BID') {
    notifyUser(
      result.clientId,
      'Tu mandado ya tiene repartidor',
      'Encontramos a otro repartidor para continuar tu mandado.',
      { type: 'status_change', orderId, orderKind: order?.order_kind ?? 'ERRAND' },
    ).catch(() => {})
  }

  // A los que perdieron. Sin push: enterarse por una notificación de que no te
  // eligieron es peor que verlo en la app cuando la abras.
  for (const loser of result.rejected) {
    io.to(`user:${loser.driverId}`).emit('bid:rejected', {
      orderId,
      bidId: loser.bidId,
      reason: 'other_driver',
    })
    // Y a la room del pedido, para que la fila salga de la lista del cliente.
    io.to(`order:${orderId}`).emit('bid:gone', { orderId, bidId: loser.bidId, reason: 'rejected' })
  }

  // Plan 93: a quien tenía la sugerencia de este pedido y ya no: se cierra su hoja.
  for (const otro of result.superseded ?? []) {
    io.to(`user:${otro}`).emit('order:suggestion-gone', { orderId, reason: 'taken' })
  }

  // Y a los clientes de los mandados donde el asignado tenía ofertas vivas: esa
  // fila desaparece de su lista porque el repartidor ya está ocupado.
  for (const gone of result.withdrawn) {
    io.to(`order:${gone.orderId}`).emit('bid:gone', { orderId: gone.orderId, bidId: gone.bidId, reason: 'withdrawn' })
    io.to(`user:${result.driverId}`).emit('bid:rejected', {
      orderId: gone.orderId,
      bidId: gone.bidId,
      reason: 'busy',
    })
  }
}
