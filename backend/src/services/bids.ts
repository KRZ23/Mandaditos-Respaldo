import type { PoolClient } from 'pg'
import { query, queryOne, withTransaction } from '../db'
import { BID_TTL_SECONDS, BID_MAX_MULTIPLIER, AVERAGE_SPEED_KMH } from '../config/bids'
import { MIN_FEE, roundFee, priceOrder } from '../config/pricing'
import { DRIVER_STALE_MINUTES } from '../config/nearby'
import { sqlVisibleParaFlota } from '../config/merchants'

// ============================================================
// MANDADITOS SAC - Ofertas de los repartidores (ciclo 27)
// ============================================================
// Aceptar dejó de asignar: ahora es ofertar, y quien asigna es el cliente.
//
// La carrera entre dos repartidores desapareció —dos ofertas conviven sin
// conflicto—, pero aparecieron dos nuevas y las dos se resuelven acá:
//
//   · Dos clientes eligen al mismo repartidor a la vez. Antes era imposible:
//     aceptar te dejaba asignado en el acto. Lo cierra un advisory lock por
//     repartidor dentro de la transacción de aceptación.
//   · El mismo cliente elige dos ofertas a la vez (doble toque, dos
//     dispositivos). Lo cierra el `UPDATE ... WHERE status = 'PENDING_ASSIGNMENT'`
//     de siempre, con `deliveries_order_id_unico` como red debajo.

/** Estados de un pedido en los que el repartidor todavía está ocupado con él. */
export const ACTIVE_ORDER_STATUSES = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED']

/**
 * ¿Este repartidor tiene las manos ocupadas? (ciclo 38)
 *
 * Dos formas de estarlo, y hay que preguntar por las dos:
 *
 *   · Una entrega VIVA (`released_at IS NULL`) sobre un pedido en curso. Es la
 *     de siempre, pero ahora hay que excluir las liberadas: sin eso, quien
 *     suelta un mandado se queda bloqueado igual y el ciclo entero no habría
 *     servido de nada.
 *   · Una entrega ya liberada pero con el encargo todavía en su moto
 *     (`PENDING_HANDOFF`). Ahí el mandado ya no es suyo —otro puede tomarlo—
 *     pero el paquete sí. Dos encargos de dos clientes distintos en la misma
 *     moto, uno de ellos ya sin dueño asignado, es exactamente el escenario
 *     donde se pierden paquetes.
 */
export const DRIVER_OCUPADO_SQL = `
  SELECT 1 AS ok
    FROM deliveries d
    JOIN orders o ON o.id = d.order_id
   WHERE d.driver_id = $1
     AND (
       (d.released_at IS NULL AND o.status = ANY($2))
       OR d.custody_state = 'PENDING_HANDOFF'
     )`

/**
 * La oferta tal como la ve el cliente en su lista.
 *
 * Sin teléfono ni apellido completo: quien ofertó todavía no tiene nada que ver
 * con este pedido, y el contacto aparece con la asignación (misma regla que
 * `mapOrder`).
 */
export interface BidView {
  id: string
  orderId: string
  driverId: string
  amount: number
  publishedFee: number
  createdAt: string
  expiresAt: string
  /** "Carlos L." — identifica lo justo para elegir. */
  driverName: string
  /** Mandados completados. Sustituye a la valoración, que no existe en el esquema. */
  completedErrands: number
  /** Al punto de recojo. `null` si el repartidor perdió la posición después de ofertar. */
  distanceKm: number | null
  etaMinutes: number | null
  /** Archivo de la foto de perfil; `null` = iniciales. */
  driverPhotoFileName: string | null
  /** Promedio de estrellas; `null` sin calificaciones. */
  driverRating: number | null
  driverRatingCount: number
}

interface BidRow {
  id: string
  order_id: string
  driver_id: string
  amount: string
  published_fee: string
  created_at: Date
  expires_at: Date
  first_name: string
  last_name: string
  completed_errands: string
  distance_km: string | null
  photo_file_name: string | null
  rating_avg: string | null
  rating_count: string
}

function mapBid(row: BidRow): BidView {
  const distanceKm = row.distance_km == null ? null : Math.round(Number(row.distance_km) * 10) / 10
  return {
    id: row.id,
    orderId: row.order_id,
    driverId: row.driver_id,
    amount: Number(row.amount),
    publishedFee: Number(row.published_fee),
    createdAt: new Date(row.created_at).toISOString(),
    expiresAt: new Date(row.expires_at).toISOString(),
    driverName: `${row.first_name} ${row.last_name.charAt(0)}.`,
    completedErrands: Number(row.completed_errands),
    // Estimación honesta: distancia en línea recta a velocidad urbana media. No
    // hay servicio de rutas en este camino, y prometer un minutaje calculado
    // sobre calles que no consultamos sería inventarlo.
    distanceKm,
    etaMinutes: distanceKm == null ? null : Math.max(1, Math.round((distanceKm / AVERAGE_SPEED_KMH) * 60)),
    driverPhotoFileName: row.photo_file_name ?? null,
    driverRating: row.rating_avg == null ? null : Number(row.rating_avg),
    driverRatingCount: Number(row.rating_count),
  }
}

/**
 * Ofertas vivas de un pedido, con lo que el cliente necesita para comparar.
 *
 * `expires_at > now()` no es redundante con el barrido: el barrido limpia cada
 * minuto, la lectura no puede depender de que haya corrido. Mismo criterio que
 * la frescura de `is_online`.
 *
 * Orden: precio ascendente, empate por quien ofertó antes.
 */
const BID_SELECT = `
  SELECT b.id, b.order_id, b.driver_id, b.amount, b.published_fee, b.created_at, b.expires_at,
         u.first_name, u.last_name, u.photo_file_name,
         -- 2026-11-09: la cara y la calificación ayudan a elegir. La foto se
         -- sirve con sesión por GET /users/:id/photo; acá solo va el nombre.
         (SELECT round(avg(r.rating)::numeric, 1) FROM driver_reviews r WHERE r.driver_id = b.driver_id) AS rating_avg,
         (SELECT count(*) FROM driver_reviews r WHERE r.driver_id = b.driver_id) AS rating_count,
         (SELECT count(*) FROM deliveries d
            JOIN orders o2 ON o2.id = d.order_id
           WHERE d.driver_id = b.driver_id
             AND o2.status = 'COMPLETED_CONFIRMED'
             AND d.released_at IS NULL) AS completed_errands,
         CASE WHEN g.last_lat IS NULL OR o.pickup_lat IS NULL THEN NULL
              ELSE 6371 * acos(LEAST(1, GREATEST(-1,
                     cos(radians(o.pickup_lat)) * cos(radians(g.last_lat))
                       * cos(radians(g.last_lng) - radians(o.pickup_lng))
                     + sin(radians(o.pickup_lat)) * sin(radians(g.last_lat)))))
         END AS distance_km
    FROM order_bids b
    JOIN users u ON u.id = b.driver_id
    JOIN orders o ON o.id = b.order_id
    LEFT JOIN driver_gps_track g ON g.driver_id = b.driver_id`

export async function listBids(orderId: string): Promise<BidView[]> {
  const rows = await query<BidRow>(
    `${BID_SELECT}
      WHERE b.order_id = $1 AND b.status = 'PENDING' AND b.expires_at > now()
      ORDER BY b.amount ASC, b.created_at ASC`,
    [orderId],
  )
  return rows.map(mapBid)
}

export async function getBid(bidId: string): Promise<BidView | null> {
  const row = await queryOne<BidRow>(`${BID_SELECT} WHERE b.id = $1`, [bidId])
  return row ? mapBid(row) : null
}

/** La oferta viva del repartidor en un pedido, si la tiene. */
export async function getMyBid(orderId: string, driverId: string): Promise<BidView | null> {
  const row = await queryOne<BidRow>(
    `${BID_SELECT}
      WHERE b.order_id = $1 AND b.driver_id = $2 AND b.status = 'PENDING' AND b.expires_at > now()`,
    [orderId, driverId],
  )
  return row ? mapBid(row) : null
}

/** Todas las ofertas vivas del repartidor, para pintar su lista de disponibles. */
export async function listMyBids(driverId: string): Promise<BidView[]> {
  const rows = await query<BidRow>(
    `${BID_SELECT}
      WHERE b.driver_id = $1 AND b.status = 'PENDING' AND b.expires_at > now()
      ORDER BY b.created_at DESC`,
    [driverId],
  )
  return rows.map(mapBid)
}

export type PlaceBidError =
  | 'order_gone'      // no existe o ya no espera repartidor
  | 'own_order'       // el mandado es suyo: nadie se asigna a sí mismo
  | 'driver_offline'  // sin GPS fresco: no habría ni distancia ni ETA que mostrar
  | 'driver_busy'     // ya tiene una entrega en curso
  | 'amount_low'
  | 'amount_high'
  | 'duplicate'       // dos peticiones a la vez del mismo repartidor

export type PlaceBidResult = { ok: true; bid: BidView } | { ok: false; error: PlaceBidError }

/**
 * Registra una oferta, retirando la anterior del mismo repartidor si la había.
 *
 * A diferencia de aceptar, acá no hace falta transacción: entre retirar la
 * anterior e insertar la nueva no hay estado intermedio peligroso —el peor caso
 * es que el repartidor se quede sin oferta viva y vuelva a tocar el botón—, y
 * dos peticiones simultáneas del mismo repartidor chocan contra
 * `order_bids_una_viva` y salen por `duplicate`.
 */
export async function placeBid(
  orderId: string,
  driverId: string,
  rawAmount: number,
): Promise<PlaceBidResult> {
  const order = await queryOne<{ delivery_fee: string | null; client_id: string }>(
    // Ciclo 81: un pedido de comercio sin pagar no admite ofertas aunque alguien
    // tenga su id: la bolsa no lo muestra, y esto cierra el acceso directo.
    `SELECT delivery_fee, client_id FROM orders o
      WHERE id = $1 AND status = 'PENDING_ASSIGNMENT' AND ${sqlVisibleParaFlota('o')}
        -- Plan 93: sugerido a otro repartidor; nadie más lo oferta mientras tanto.
        AND NOT EXISTS (SELECT 1 FROM order_suggestions s
                         WHERE s.order_id = o.id AND s.outcome = 'PENDING' AND s.driver_id <> $2)`,
    [orderId, driverId],
  )
  if (!order) return { ok: false, error: 'order_gone' }
  // Defensa en profundidad: `POST /orders` ya exige rol CLIENT, pero una cuenta
  // que cambie de rol, o un mandado anterior al cambio, no debe poder
  // asignarse a sí misma.
  if (order.client_id === driverId) return { ok: false, error: 'own_order' }

  const publishedFee = Number(order.delivery_fee ?? 0)
  const amount = roundFee(rawAmount)
  if (amount < MIN_FEE) return { ok: false, error: 'amount_low' }
  if (amount > publishedFee * BID_MAX_MULTIPLIER) return { ok: false, error: 'amount_high' }

  // Sin posición fresca no hay distancia ni ETA, y una fila sin esos dos datos
  // no se puede comparar con las demás: el cliente estaría eligiendo a ciegas.
  const online = await queryOne<{ ok: boolean }>(
    `SELECT true AS ok FROM driver_gps_track
      WHERE driver_id = $1 AND is_online = true
        AND updated_at > now() - ($2 || ' minutes')::interval`,
    [driverId, String(DRIVER_STALE_MINUTES)],
  )
  if (!online) return { ok: false, error: 'driver_offline' }

  const busy = await queryOne<{ ok: number }>(DRIVER_OCUPADO_SQL, [driverId, ACTIVE_ORDER_STATUSES])
  if (busy) return { ok: false, error: 'driver_busy' }

  await query(
    `UPDATE order_bids SET status = 'WITHDRAWN'
      WHERE order_id = $1 AND driver_id = $2 AND status = 'PENDING'`,
    [orderId, driverId],
  )

  try {
    const inserted = await queryOne<{ id: string }>(
      `INSERT INTO order_bids (order_id, driver_id, amount, published_fee, expires_at)
       VALUES ($1, $2, $3, $4, now() + ($5 || ' seconds')::interval)
       RETURNING id`,
      [orderId, driverId, amount, publishedFee, String(BID_TTL_SECONDS)],
    )
    const bid = inserted ? await getBid(inserted.id) : null
    return bid ? { ok: true, bid } : { ok: false, error: 'order_gone' }
  } catch (err) {
    if ((err as { code?: string }).code === '23505') return { ok: false, error: 'duplicate' }
    throw err
  }
}

/** Retira la oferta viva. Devuelve su id si había alguna. */
export async function withdrawBid(orderId: string, driverId: string): Promise<string | null> {
  const row = await queryOne<{ id: string }>(
    `UPDATE order_bids SET status = 'WITHDRAWN'
      WHERE order_id = $1 AND driver_id = $2 AND status = 'PENDING'
      RETURNING id`,
    [orderId, driverId],
  )
  return row?.id ?? null
}

/**
 * 2026-11-09. El cliente rechaza una oferta. Antes "Rechazar" solo la ocultaba
 * en su teléfono y el repartidor seguía esperando hasta que vencía. Devuelve
 * el repartidor para avisarle, o `null` si la oferta ya no estaba viva.
 */
export async function rejectBid(orderId: string, bidId: string): Promise<string | null> {
  return withTransaction(async (client) => {
    const { rows } = await client.query<{ driver_id: string }>(
      'SELECT driver_id FROM order_bids WHERE id = $1 AND order_id = $2', [bidId, orderId],
    )
    if (!rows[0]) return null
    // Mismo lock que aceptar: rechazar no puede intercalarse entre la lectura
    // de una oferta viva y su asignación, enviando dos resultados opuestos.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [rows[0].driver_id])
    const rejected = await client.query<{ driver_id: string }>(
      `UPDATE order_bids SET status = 'REJECTED'
        WHERE id = $1 AND order_id = $2 AND status = 'PENDING'
        RETURNING driver_id`, [bidId, orderId],
    )
    return rejected.rows[0]?.driver_id ?? null
  })
}

export type AcceptBidError = 'bid_gone' | 'driver_busy' | 'order_taken'

export interface AcceptBidSuccess {
  ok: true
  clientId: string
  driverId: string
  deliveryId: string
  amount: number
  /** Ofertas que perdieron: hay que avisarle a cada repartidor. */
  rejected: { bidId: string; driverId: string }[]
  /** Ofertas del ganador retiradas de otros mandados, por quedar ocupado. */
  withdrawn: { bidId: string; orderId: string }[]
  /** Plan 93: a quién se le había sugerido y ya no (lo asignó otro camino). */
  superseded?: string[]
}

export type AcceptBidResult = AcceptBidSuccess | { ok: false; error: AcceptBidError }

/**
 * El cliente elige una oferta. Es el único punto de asignación del sistema.
 *
 * Va en transacción y no en una sola sentencia por dos motivos: cada motivo de
 * rechazo necesita su propio mensaje —"esa oferta venció" y "ese repartidor ya
 * tomó otro mandado" son cosas distintas para quien está eligiendo—, y hay que
 * escribir en cuatro tablas.
 *
 * El advisory lock es por REPARTIDOR, no por pedido: la carrera nueva de este
 * ciclo es que dos clientes distintos elijan al mismo repartidor a la vez, y
 * ninguna cerradura sobre el pedido la ve. La del mismo pedido la sigue
 * cerrando el `UPDATE ... WHERE status = 'PENDING_ASSIGNMENT'`.
 */
export async function acceptBid(orderId: string, bidId: string): Promise<AcceptBidResult> {
  return withTransaction(async (client: PoolClient) => {
    const pre = await client.query<{ driver_id: string }>(
      `SELECT driver_id FROM order_bids WHERE id = $1 AND order_id = $2`,
      [bidId, orderId],
    )
    if (pre.rowCount === 0) return { ok: false, error: 'bid_gone' } as const
    const driverId = pre.rows[0].driver_id

    // Serializa todo lo que involucre a este repartidor. Se libera al terminar
    // la transacción, pase lo que pase.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [driverId])

    // Relectura bajo el lock: entre la primera lectura y acá pudo vencer,
    // retirarse o haber sido rechazada por otra aceptación.
    const bid = await client.query<{ amount: string }>(
      `SELECT amount FROM order_bids
        WHERE id = $1 AND status = 'PENDING' AND expires_at > now()`,
      [bidId],
    )
    if (bid.rowCount === 0) return { ok: false, error: 'bid_gone' } as const
    const amount = Number(bid.rows[0].amount)

    return asignarEnTransaccion(client, { orderId, driverId, amount, bidId })
  })
}

/**
 * La asignación propiamente dicha, dentro de una transacción que YA tiene el
 * advisory lock del repartidor. La comparten las tres formas de asignar (plan
 * 93): el cliente que elige una oferta (`acceptBid`), el admin que asigna tras
 * coordinar con alguien, y el repartidor que acepta una sugerencia. Que sea una
 * sola función es lo que mantiene la garantía de UNA asignación por pedido: el
 * `UPDATE … WHERE status = 'PENDING_ASSIGNMENT'` y el índice de una entrega viva
 * por pedido valen igual para las tres.
 *
 * `bidId` es la oferta ganadora, o `null` si no la hubo (admin, sugerencia).
 */
export async function asignarEnTransaccion(
  client: PoolClient,
  p: { orderId: string; driverId: string; amount: number; bidId: string | null },
): Promise<AcceptBidResult> {
  const { orderId, driverId, amount, bidId } = p
  const busy = await client.query(DRIVER_OCUPADO_SQL, [driverId, ACTIVE_ORDER_STATUSES])
  if ((busy.rowCount ?? 0) > 0) return { ok: false, error: 'driver_busy' } as const

  // El estado se comprueba dentro del UPDATE, como en el `accept` que este
  // ciclo reemplaza: dos elecciones a la vez y la segunda no encuentra fila.
  // `urgent_at` se limpia: ya tiene quien lo lleve.
  const taken = await client.query<{ client_id: string }>(
    `UPDATE orders SET status = 'ASSIGNED', delivery_fee = $2, urgent_at = NULL
      WHERE id = $1 AND status = 'PENDING_ASSIGNMENT'
      RETURNING client_id`,
    [orderId, amount],
  )
  if (taken.rowCount === 0) return { ok: false, error: 'order_taken' } as const

  const delivery = await client.query<{ id: string }>(
    `INSERT INTO deliveries (order_id, driver_id) VALUES ($1, $2) RETURNING id`,
    [orderId, driverId],
  )

  // Plan 93, fase 3: si el pedido estaba reservado como sugerencia, se cierra.
  // ACCEPTED si es el mismo que la tenía; SUPERSEDED si lo asignó otro camino
  // (el cliente eligió una oferta vieja, o el admin), y a ese hay que avisarle.
  const sugerencias = await client.query<{ driver_id: string }>(
    `UPDATE order_suggestions
        SET outcome = CASE WHEN driver_id = $2 THEN 'ACCEPTED' ELSE 'SUPERSEDED' END,
            responded_at = now()
      WHERE order_id = $1 AND outcome = 'PENDING'
      RETURNING driver_id`,
    [orderId, driverId],
  )

  if (bidId) await client.query(`UPDATE order_bids SET status = 'ACCEPTED' WHERE id = $1`, [bidId])

  // Sin oferta ganadora, TODAS las vivas de este pedido pierden.
  const rejected = await client.query<{ id: string; driver_id: string }>(
    `UPDATE order_bids SET status = 'REJECTED'
      WHERE order_id = $1 AND ($2::uuid IS NULL OR id <> $2::uuid) AND status = 'PENDING'
      RETURNING id, driver_id`,
    [orderId, bidId],
  )

  // El ganador ya está ocupado: sus ofertas en otros mandados se van solas.
  // Sin esto, otro cliente podría elegirlo y comerse un `driver_busy` que no
  // tiene forma de anticipar.
  const withdrawn = await client.query<{ id: string; order_id: string }>(
    `UPDATE order_bids SET status = 'WITHDRAWN'
      WHERE driver_id = $1 AND order_id <> $2 AND status = 'PENDING'
      RETURNING id, order_id`,
    [driverId, orderId],
  )

  // El precio final puede no ser el publicado: el pago tiene que reflejarlo,
  // igual que hace `PUT /orders/:id/fee`. La condición es "todavía no se mandó
  // ningún cargo": el pago se fija al emitir el cargo.
  const pricing = priceOrder(amount)
  await client.query(
    `UPDATE payments SET total_amount = $1, platform_commission = $2, driver_earnings = $3
      WHERE order_id = $4 AND provider_payment_id IS NULL`,
    [pricing.totalAmount, pricing.platformCommission, pricing.driverEarnings, orderId],
  )

  return {
    ok: true,
    clientId: taken.rows[0].client_id,
    driverId,
    deliveryId: delivery.rows[0].id,
    amount,
    rejected: rejected.rows.map((r) => ({ bidId: r.id, driverId: r.driver_id })),
    withdrawn: withdrawn.rows.map((r) => ({ bidId: r.id, orderId: r.order_id })),
    superseded: sugerencias.rows.map((r) => r.driver_id).filter((id) => id !== driverId),
  } as const
}

export interface ResolvedBid {
  id: string
  order_id: string
  driver_id: string
}

/** Vence las ofertas pasadas de hora. Devuelve las que se apagaron, para avisar. */
export async function expireStaleBids(): Promise<ResolvedBid[]> {
  return query<ResolvedBid>(
    `UPDATE order_bids SET status = 'EXPIRED'
      WHERE status = 'PENDING' AND expires_at < now()
      RETURNING id, order_id, driver_id`,
  )
}

/**
 * Retira las ofertas vivas de repartidores que ya no están disponibles.
 *
 * Lo llama el barrido de presencia: una oferta de alguien que dejó de reportar
 * posición es una oferta que el cliente no debería poder elegir — la elegiría y
 * se comería un `driver_offline` en la cara.
 */
export async function withdrawBidsOfDrivers(driverIds: string[]): Promise<ResolvedBid[]> {
  if (driverIds.length === 0) return []
  return query<ResolvedBid>(
    `UPDATE order_bids SET status = 'WITHDRAWN'
      WHERE status = 'PENDING' AND driver_id = ANY($1)
      RETURNING id, order_id, driver_id`,
    [driverIds],
  )
}
