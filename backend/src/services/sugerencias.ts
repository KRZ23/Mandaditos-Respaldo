import type { PoolClient } from 'pg'
import { query, queryOne, withTransaction } from '../db'
import { getIo } from '../ws/io'
import { notifyUser, notifyAdmins } from './notifications'
import { mapOrder, type OrderRow } from './orderMapper'
import { candidatosParaPedido } from './candidatos'
import { puedeOfertar } from './driverLimits'
import { asignarDirecto, avisarAsignacion, type ResultadoAsignacion } from './asignacion'
import {
  SUGGEST_MAX_CANDIDATES,
  SUGGEST_RADIUS_KM,
  SUGGEST_WINDOW_SECONDS,
} from '../config/sugerencias'

// ============================================================
// Sugerir el traspaso al repartidor más cercano (plan 93, fase 3)
// ============================================================
// Un mandado que se soltó no se anuncia a toda la flota a la vez: se le ofrece
// primero al más cercano que puede tomarlo, por `SUGGEST_WINDOW_SECONDS`. Si no
// responde o dice que no, al siguiente, hasta `SUGGEST_MAX_CANDIDATES`. Si nadie
// acepta, pasa a la bolsa como URGENTE y los admins pueden asignarlo a mano.
//
// Aceptar asigna directo a la tarifa publicada (decisión del 2026-11-12): el
// cliente ya la aceptó y ya esperó.
//
// La sugerencia PENDING retiene el pedido: `publicarPendientes` no lo anuncia,
// la bolsa no se lo muestra a los demás y `placeBid` lo rechaza. Por eso la
// primera se reserva DENTRO de la transacción que suelta el mandado: no hay un
// instante en que esté libre para todos antes de que exista.

export interface Sugerencia {
  id: string
  order_id: string
  driver_id: string
  rank: number
  distance_m: number | null
  expires_at: Date
}

export type Reserva = { sugerencia: Sugerencia } | { urgente: true }

/**
 * Reserva la siguiente sugerencia de este pedido, o lo marca urgente si ya no
 * queda a quién ofrecérselo. Corre dentro de la transacción de quien llama.
 *
 * `soltadoPor` es quien acaba de soltarlo: el más cercano suele ser él mismo, y
 * ofrecérselo de vuelta no tendría sentido.
 */
export async function reservarSugerencia(
  client: PoolClient,
  orderId: string,
  soltadoPor: string | null = null,
): Promise<Reserva> {
  const { rows: probados } = await client.query<{ driver_id: string }>(
    `SELECT driver_id FROM order_suggestions WHERE order_id = $1`,
    [orderId],
  )
  const excluir = probados.map((p) => p.driver_id)
  if (soltadoPor) excluir.push(soltadoPor)

  let elegido: { driver_id: string; distancia_m: number } | null = null
  if (probados.length < SUGGEST_MAX_CANDIDATES) {
    const candidatos = await candidatosParaPedido(orderId, { excluir, radioKm: SUGGEST_RADIUS_KM, limite: 10 })
    for (const c of candidatos) {
      // Con el cooldown encendido, no se le ofrece a quien no podría ofertar.
      if ((await puedeOfertar(c.driver_id)).ok) {
        elegido = c
        break
      }
    }
  }

  if (!elegido) {
    await client.query(
      `UPDATE orders SET urgent_at = COALESCE(urgent_at, now()), announced_at = NULL
        WHERE id = $1 AND status = 'PENDING_ASSIGNMENT'`,
      [orderId],
    )
    return { urgente: true }
  }

  const { rows } = await client.query<Sugerencia>(
    `INSERT INTO order_suggestions (order_id, driver_id, rank, distance_m, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5))
     RETURNING id, order_id, driver_id, rank, distance_m, expires_at`,
    [orderId, elegido.driver_id, probados.length + 1, elegido.distancia_m, SUGGEST_WINDOW_SECONDS],
  )
  return { sugerencia: rows[0] }
}

/** El pedido como lo ve un repartidor que todavía no lo tiene: sin datos personales. */
async function pedidoParaRepartidor(orderId: string) {
  const row = await queryOne<OrderRow>(
    `SELECT o.*, m.name AS merchant_name FROM orders o
       LEFT JOIN merchants m ON m.id = o.merchant_id
      WHERE o.id = $1`,
    [orderId],
  )
  return row ? mapOrder(row) : null
}

/** Avisa al sugerido por socket (la hoja salta sobre cualquier pantalla) y por push. */
export async function avisarSugerencia(s: Sugerencia): Promise<void> {
  const order = await pedidoParaRepartidor(s.order_id)
  if (!order) return
  getIo().to(`user:${s.driver_id}`).emit('order:suggested', {
    order,
    suggestionId: s.id,
    expiresAt: new Date(s.expires_at).toISOString(),
    distanceMeters: s.distance_m,
  })
  notifyUser(
    s.driver_id,
    'Mandado cerca de ti',
    `${(order.itemDescription ?? 'Un mandado').slice(0, 50)} — S/ ${Number(order.deliveryFee).toFixed(2)}. Tienes ${SUGGEST_WINDOW_SECONDS} s para aceptarlo.`,
    { type: 'order_suggested', orderId: s.order_id },
  ).catch(() => {})
}

/** Los admins se enteran cuando un traspaso queda urgente. */
export async function avisarUrgencia(orderId: string): Promise<void> {
  const o = await queryOne<{ item_description: string | null; handoff_from_driver_id: string | null }>(
    `SELECT item_description, handoff_from_driver_id FROM orders WHERE id = $1`,
    [orderId],
  )
  if (!o) return
  await notifyAdmins(
    'Mandado urgente sin repartidor',
    `${(o.item_description ?? 'Un mandado').slice(0, 60)} volvió a la bolsa${o.handoff_from_driver_id ? ' con el encargo en la calle' : ''}. Asígnalo desde Mandados.`,
    { type: 'order_urgent', orderId },
  )
}

/** Avisos tras reservar: la sugerencia al repartidor, o la urgencia a los admins. */
export async function avisarReserva(reserva: Reserva | null, orderId: string): Promise<void> {
  if (!reserva) return
  if ('sugerencia' in reserva) await avisarSugerencia(reserva.sugerencia)
  else await avisarUrgencia(orderId)
}

/** Pasa a la siguiente sugerencia (o a urgente) en su propia transacción. */
async function siguiente(orderId: string): Promise<void> {
  const reserva = await withTransaction(async (client) => {
    const { rows } = await client.query(
      `SELECT id FROM orders WHERE id = $1 AND status = 'PENDING_ASSIGNMENT' FOR UPDATE`,
      [orderId],
    )
    if (rows.length === 0) return null
    // Otro camino pudo haber reservado mientras tanto (el índice lo impediría,
    // pero es mejor no intentarlo).
    const { rows: viva } = await client.query(
      `SELECT 1 FROM order_suggestions WHERE order_id = $1 AND outcome = 'PENDING'`,
      [orderId],
    )
    if (viva.length > 0) return null
    return reservarSugerencia(client, orderId)
  })
  await avisarReserva(reserva, orderId)
}

/**
 * El barrido: vence las sugerencias sin respuesta y pasa a la siguiente. Corre
 * en el ciclo de publicación (5 s), así la espera real por candidato es la
 * ventana más, como mucho, 5 segundos.
 */
export async function escalarSugerencias(): Promise<number> {
  const vencidas = await query<{ order_id: string; driver_id: string }>(
    `UPDATE order_suggestions SET outcome = 'EXPIRED', responded_at = now()
      WHERE outcome = 'PENDING' AND expires_at <= now()
      RETURNING order_id, driver_id`,
  )
  for (const v of vencidas) {
    getIo().to(`user:${v.driver_id}`).emit('order:suggestion-gone', { orderId: v.order_id, reason: 'expired' })
    await siguiente(v.order_id)
  }
  return vencidas.length
}

export type ErrorSugerencia = 'suggestion_gone'

/**
 * El repartidor responde. Aceptar asigna directo, en la misma transacción que
 * comprueba que la sugerencia sigue viva y es suya; rechazar pasa en el acto a
 * la siguiente, sin esperar a que venza la ventana.
 */
export async function responderSugerencia(
  orderId: string,
  driverId: string,
  acepta: boolean,
): Promise<ResultadoAsignacion | { ok: false; error: ErrorSugerencia } | { ok: true; declined: true }> {
  if (!acepta) {
    const filas = await query(
      `UPDATE order_suggestions SET outcome = 'DECLINED', responded_at = now()
        WHERE order_id = $1 AND driver_id = $2 AND outcome = 'PENDING'
        RETURNING id`,
      [orderId, driverId],
    )
    if (filas.length === 0) return { ok: false, error: 'suggestion_gone' }
    await siguiente(orderId)
    return { ok: true, declined: true }
  }

  let sinSugerencia = false
  const r = await asignarDirecto(orderId, driverId, async (client) => {
    const { rows } = await client.query(
      `SELECT 1 FROM order_suggestions
        WHERE order_id = $1 AND driver_id = $2 AND outcome = 'PENDING' AND expires_at > now()
        FOR UPDATE`,
      [orderId, driverId],
    )
    if (rows.length === 0) {
      sinSugerencia = true
      return { ok: false, error: 'order_gone' }
    }
    return { ok: true }
  })
  if (!r.ok) {
    if (sinSugerencia) return { ok: false, error: 'suggestion_gone' }
    // No pudo tomarlo (se desconectó, quedó ocupado…): se cierra la suya y
    // sigue con otro, para no dejar el pedido retenido hasta que venza.
    await query(
      `UPDATE order_suggestions SET outcome = 'DECLINED', responded_at = now()
        WHERE order_id = $1 AND driver_id = $2 AND outcome = 'PENDING'`,
      [orderId, driverId],
    )
    await siguiente(orderId)
    return r
  }
  await avisarAsignacion(orderId, r, 'SUGGESTION')
  return r
}

/** La sugerencia viva de este repartidor, si tiene: la app la pide al abrirse. */
export async function miSugerencia(driverId: string) {
  const s = await queryOne<Sugerencia>(
    `SELECT id, order_id, driver_id, rank, distance_m, expires_at FROM order_suggestions
      WHERE driver_id = $1 AND outcome = 'PENDING' AND expires_at > now()
      ORDER BY suggested_at DESC LIMIT 1`,
    [driverId],
  )
  if (!s) return null
  const order = await pedidoParaRepartidor(s.order_id)
  if (!order) return null
  return {
    order,
    suggestionId: s.id,
    expiresAt: new Date(s.expires_at).toISOString(),
    distanceMeters: s.distance_m,
  }
}

/**
 * SQL: el pedido está reservado para OTRO repartidor. La bolsa y `placeBid` lo
 * usan para que nadie más lo vea ni lo oferte mientras corre la sugerencia.
 * `orderAlias` es el de `orders`; `driverParam` el parámetro con el id de quien
 * pregunta.
 */
export function sqlReservadoParaOtro(orderAlias: string, driverParam: string): string {
  return `EXISTS (SELECT 1 FROM order_suggestions s
                   WHERE s.order_id = ${orderAlias}.id AND s.outcome = 'PENDING'
                     AND s.driver_id <> ${driverParam})`
}
