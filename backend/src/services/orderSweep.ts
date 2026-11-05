import { query } from '../db'
import { getIo, DRIVERS_ROOM } from '../ws/io'
import { notifyUser, notifyUsers } from '../services/notifications'
import { DRIVER_STALE_MINUTES } from '../config/nearby'
import {
  ORDER_PENDING_TTL_MINUTES,
  ASSIGNED_STALE_MINUTES,
  ASSIGNED_OFFLINE_GRACE_MINUTES,
  MAX_ORDER_RELEASES,
  HANDOFF_TTL_MINUTES,
  MERCHANT_AUTO_CONFIRM_HOURS,
  type CancelReason,
} from '../config/orderLifetime'
import { releaseDelivery, expireOrder } from './orderRelease'
import { mapOrder } from './orderMapper'
import type { DbOrder } from '../types/db'
import { borrarPedidoSiNoTieneDinero } from './orderRemoval'
import { bloqueadosCon } from './blocks'
import { sqlVisibleParaFlota } from '../config/merchants'
import { barrerComerciosSinPagar } from './cobroComercio'
import { barrerPagosSinConfirmar } from './pagoManual'
import { barrerPromosVencidas } from './promoPlazo'

// ============================================================
// MANDADITOS SAC - Barrido del ciclo de vida del mandado (ciclo 38)
// ============================================================
// Va en Node y no en `pg_cron` por el criterio de siempre: esto tiene que
// hablar por socket. `pg_cron` sigue siendo para lo que solo toca datos, como
// la purga de GPS del ciclo 30.

/**
 * Cada cuánto se revisa. Más corto que los otros dos barridos —presencia va a
 * 60 s, ofertas a 30— porque de este cuelga la publicación diferida: con un
 * minuto, la ventana de gracia de 30 s se convertiría en hasta 90.
 */
const SWEEP_INTERVAL_MS = 15_000

/**
 * Anuncia los mandados cuya ventana de gracia ya venció.
 *
 * El `order:new` y la push salían de `POST /orders`, en el mismo request. Ahora
 * salen de acá: entre que el cliente crea el mandado y que la flota se entera
 * pasan `PUBLISH_DELAY_SECONDS`, y si lo cancela dentro de ese rato nadie llegó
 * a saber que existió.
 *
 * `announced_at` se marca ANTES de emitir. Si el proceso muere entre la marca y
 * el envío, ese mandado se queda sin anuncio hasta que alguien abra la lista
 * —que igual lo va a ver, porque `GET /orders/available` filtra por
 * `published_at`, no por `announced_at`—. Al revés sería peor: emitir primero y
 * morir después manda la misma push en cada pasada hasta que el proceso viva lo
 * suficiente.
 */
export async function publicarPendientes(): Promise<number> {
  const listos = await query<DbOrder>(
    `UPDATE orders
        SET announced_at = now()
      WHERE status = 'PENDING_ASSIGNMENT'
        AND announced_at IS NULL
        AND published_at <= now()
        -- Ciclo 81: el de comercio se anuncia cuando se paga, no antes. Queda
        -- con announced_at NULL y esta misma pasada lo toma tras el pago.
        AND ${sqlVisibleParaFlota('orders')}
      RETURNING *`,
  )
  if (listos.length === 0) return 0

  const enLinea = await query<{ driver_id: string }>(
    // El filtro por frescura va además de `is_online` porque el barrido de
    // presencia tarda hasta un minuto en apagar a quien dejó de reportar, y la
    // push le llegaría a un teléfono apagado hace rato.
    `SELECT driver_id FROM driver_gps_track
      WHERE is_online = true
        AND updated_at > now() - ($1 || ' minutes')::interval`,
    [String(DRIVER_STALE_MINUTES)],
  )
  const destinatarios = enLinea.map((d) => d.driver_id)

  for (const orden of listos) {
    // Ciclo 79: quien tiene un bloqueo con este cliente, en cualquier sentido,
    // no se entera del mandado —ni por el socket ni por la push—.
    const excluidos = await bloqueadosCon(orden.client_id)
    const aNotificar = destinatarios.filter((id) => !excluidos.includes(id))

    // Sin `viewer`: esto va a toda la flota, así que nada de teléfonos.
    getIo()
      .to(DRIVERS_ROOM)
      .except(excluidos.map((id) => `user:${id}`))
      .emit('order:new', mapOrder(orden))

    if (aNotificar.length > 0) {
      notifyUsers(
        aNotificar,
        'Nuevo mandado disponible',
        `${(orden.item_description ?? '').slice(0, 50)} — Tarifa S/ ${Number(orden.delivery_fee).toFixed(2)}`,
        { type: 'new_order', orderId: orden.id },
      ).catch(() => {})
    }
  }

  console.log(`[Orders] ${listos.length} mandado(s) publicado(s)`)
  return listos.length
}

/**
 * Cancela los mandados que se quedaron sin quien los tomara.
 *
 * Dos motivos distintos y la diferencia importa para el DW: si no recibió NI
 * UNA oferta, no había flota —eso es demanda perdida y cuenta para decidir
 * contratar—. Si recibió ofertas y el cliente no eligió ninguna, había gente
 * dispuesta y el mandado murió por otra razón.
 *
 * Solo los ERRAND expiran aquí (ciclo 44): un pedido MERCHANT pagado tiene su
 * reloj en la cocina, no en la bolsa, y ningún reloj cancela comida pagada —
 * eso es cosa de un incidente del local o del admin. El MERCHANT que nunca se
 * pagó lo cierra `barrerComerciosSinPagar` (ciclo 81).
 */
async function expirarPendientes(): Promise<number> {
  const vencidos = await query<{ id: string; client_id: string; ofertas: string }>(
    `SELECT o.id, o.client_id,
            (SELECT count(*) FROM order_bids b WHERE b.order_id = o.id)::text AS ofertas
       FROM orders o
      WHERE o.status = 'PENDING_ASSIGNMENT'
        AND o.order_kind = 'ERRAND'
        AND o.published_at < now() - ($1 || ' minutes')::interval`,
    [String(ORDER_PENDING_TTL_MINUTES)],
  )

  let cancelados = 0
  for (const fila of vencidos) {
    const reason: CancelReason = Number(fila.ofertas) === 0 ? 'SIN_OFERTAS' : 'SIN_ELECCION'
    const orden = await expireOrder(fila.id, reason)
    if (!orden) continue

    notifyUser(
      fila.client_id,
      'Tu mandado expiró',
      Number(fila.ofertas) === 0
        ? 'Ningún repartidor lo tomó. Puedes volver a pedirlo cuando quieras.'
        : 'Se acabó el tiempo para elegir repartidor. Puedes volver a pedirlo cuando quieras.',
      { type: 'order_expired', orderId: fila.id },
    ).catch(() => {})

    await anunciarQueMurio(fila.id, reason)
    cancelados++
  }

  if (cancelados > 0) console.log(`[Orders] ${cancelados} mandado(s) expirado(s)`)
  return cancelados
}

/**
 * Quita el mandado a quien lo aceptó y no llegó nunca al recojo.
 *
 * Dos umbrales, porque son dos historias distintas. Al que dejó de reportar
 * posición se le detecta rápido: si el sistema ya lo da por desconectado, su
 * mandado no puede seguir reservado a su nombre. Al que sigue conectado se le
 * da más margen, porque puede estar yendo y el tráfico existe.
 */
async function liberarAsignadosMuertos(): Promise<number> {
  const muertos = await query<{ id: string; motivo: string }>(
    `SELECT o.id,
            CASE WHEN g.updated_at IS NULL
                   OR g.updated_at < now() - ($2 || ' minutes')::interval
                 THEN 'offline' ELSE 'sin_avanzar' END AS motivo
       FROM orders o
       JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
       LEFT JOIN driver_gps_track g ON g.driver_id = d.driver_id
      WHERE o.status = 'ASSIGNED'
        AND o.order_kind IN ('ERRAND', 'MERCHANT')
        AND d.picked_up_at IS NULL
        AND (
          d.assigned_at < now() - ($1 || ' minutes')::interval
          OR (
            (g.updated_at IS NULL OR g.updated_at < now() - ($2 || ' minutes')::interval)
            AND d.assigned_at < now() - ($2 || ' minutes')::interval
          )
        )`,
    [String(ASSIGNED_STALE_MINUTES), String(ASSIGNED_OFFLINE_GRACE_MINUTES)],
  )

  let liberados = 0
  for (const fila of muertos) {
    const resultado = await releaseDelivery({
      orderId: fila.id,
      reason: 'DRIVER_INACTIVO',
      notes:
        fila.motivo === 'offline'
          ? 'El repartidor dejó de reportar posición.'
          : 'El repartidor no llegó al punto de recojo.',
      trigger: 'sweep',
      maxReleases: MAX_ORDER_RELEASES,
      reasonAlAgotar: 'DRIVER_INACTIVO',
    })
    if (!resultado.ok || !resultado.order) continue

    await avisarAlClienteDeLaLiberacion(resultado, 'DRIVER_INACTIVO')
    liberados++
  }

  if (liberados > 0) console.log(`[Orders] ${liberados} mandado(s) liberado(s) por inactividad`)
  return liberados
}

/**
 * Corta las custodias que llevan demasiado esperando relevo.
 *
 * Es el único caso en que el sistema admite que no supo resolverlo: nadie fue
 * a buscar el paquete, así que el mandado se cancela y el repartidor queda
 * libre. El chat sigue vivo para que devuelva el encargo.
 */
async function cerrarCustodiasVencidas(): Promise<number> {
  const vencidas = await query<{ id: string; client_id: string; driver_id: string }>(
    `SELECT o.id, o.client_id, d.driver_id
       FROM orders o
       JOIN deliveries d ON d.order_id = o.id
      WHERE d.custody_state = 'PENDING_HANDOFF'
        AND o.status = 'PENDING_ASSIGNMENT'
        AND o.order_kind = 'ERRAND'
        AND d.released_at < now() - ($1 || ' minutes')::interval`,
    [String(HANDOFF_TTL_MINUTES)],
  )

  let cerradas = 0
  for (const fila of vencidas) {
    const orden = await expireOrder(fila.id, 'RELEVO_FALLIDO')
    if (!orden) continue

    await query(
      `UPDATE deliveries SET custody_state = 'NONE' WHERE order_id = $1 AND custody_state = 'PENDING_HANDOFF'`,
      [fila.id],
    )

    notifyUser(
      fila.driver_id,
      'Nadie recogió el encargo',
      'El mandado se cerró. Coordina la devolución del encargo con el cliente por el chat.',
      { type: 'handoff_failed', orderId: fila.id },
    ).catch(() => {})
    notifyUser(
      fila.client_id,
      'Tu mandado se canceló',
      'Ningún repartidor pudo recoger tu encargo del anterior. Escríbele por el chat para recuperarlo.',
      { type: 'order_cancelled', orderId: fila.id },
    ).catch(() => {})

    await anunciarQueMurio(fila.id, 'RELEVO_FALLIDO')
    cerradas++
  }

  if (cerradas > 0) console.log(`[Orders] ${cerradas} custodia(s) vencida(s)`)
  return cerradas
}

/**
 * Saca el mandado de todas las pantallas y lo borra.
 *
 * El borrado va acá y no en `expireOrder` a propósito: el `UPDATE` a
 * `CANCELLED` con su motivo tiene que haberse ejecutado antes para que el
 * trigger del DW lo vea, y el `DELETE` solo puede venir después de eso y de
 * haber avisado a quien estuviera mirando.
 */
async function anunciarQueMurio(orderId: string, reason: CancelReason): Promise<void> {
  getIo().to(`order:${orderId}`).emit('order:cancelled', { orderId, reason })
  getIo().to(`order:${orderId}`).emit('order:deleted', { orderId })
  getIo().to(DRIVERS_ROOM).emit('order:deleted', { orderId })
  await borrarPedidoSiNoTieneDinero(orderId)
}

/** El mandado volvió a la bolsa: hay que decírselo a los dos lados. */
async function avisarAlClienteDeLaLiberacion(
  resultado: Awaited<ReturnType<typeof releaseDelivery>>,
  reason: CancelReason,
): Promise<void> {
  const orden = resultado.order
  if (!orden) return

  if (resultado.agotado) {
    if (resultado.clientId) {
      notifyUser(
        resultado.clientId,
        'Tu mandado se canceló',
        'Probamos con varios repartidores y ninguno pudo completarlo. Puedes volver a pedirlo.',
        { type: 'order_cancelled', orderId: orden.id },
      ).catch(() => {})
    }
    await anunciarQueMurio(orden.id, reason)
    return
  }

  // Vuelve a la bolsa: el cliente tiene que ver su pantalla de espera otra vez,
  // y el repartidor que lo perdió, que ya no es suyo.
  getIo().to(`order:${orden.id}`).emit('order:released', {
    orderId: orden.id,
    reason,
    isHandoff: Boolean(resultado.esRelevo),
    releasedCount: orden.released_count ?? 0,
  })
  if (resultado.clientId) {
    notifyUser(
      resultado.clientId,
      'Buscando otro repartidor',
      resultado.esRelevo
        ? 'Tu repartidor tuvo un percance. Estamos buscando a otro para que recoja tu encargo.'
        : 'Tu repartidor no pudo hacer el mandado. Ya lo estamos ofreciendo a los demás.',
      { type: 'order_released', orderId: orden.id },
    ).catch(() => {})
  }
  if (resultado.driverId) {
    getIo().to(`user:${resultado.driverId}`).emit('order:taken', { orderId: orden.id })
  }
}

/**
 * Confirma automáticamente pedidos MERCHANT entregados hace más de 2 horas.
 *
 * Misma lógica que los marketplaces: si el cliente no dijo nada en el plazo, se
 * da por recibido. El UPDATE usa `deliveries.delivered_at` porque `orders` no
 * tiene `updated_at`.
 */
async function autoConfirmarMerchantDelivered(): Promise<number> {
  const candidatos = await query<{ id: string; client_id: string }>(
    `UPDATE orders o
        SET status = 'COMPLETED_CONFIRMED'
      FROM deliveries d
      WHERE d.order_id = o.id AND d.released_at IS NULL
        AND o.status = 'DELIVERED'
        AND o.order_kind = 'MERCHANT'
        AND d.delivered_at < now() - ($1 || ' hours')::interval
      RETURNING o.id, o.client_id`,
    [String(MERCHANT_AUTO_CONFIRM_HOURS)],
  )

  for (const fila of candidatos) {
    getIo().to(`order:${fila.id}`).emit('order:status', {
      orderId: fila.id,
      status: 'COMPLETED_CONFIRMED',
      timestamp: new Date().toISOString(),
    })
    notifyUser(
      fila.client_id,
      'Tu pedido fue confirmado automáticamente',
      'No reportaste problemas con tu pedido, así que lo dimos por recibido.',
      { type: 'order_confirmed', orderId: fila.id },
    ).catch(() => {})
  }

  if (candidatos.length > 0) {
    console.log(`[Orders] ${candidatos.length} pedido(s) MERCHANT auto-confirmado(s)`)
  }
  return candidatos.length
}

export async function sweepOrders(): Promise<void> {
  await publicarPendientes()
  await expirarPendientes()
  await liberarAsignadosMuertos()
  await cerrarCustodiasVencidas()
  await autoConfirmarMerchantDelivered()
  // Plan 92: la promo con cupo de un pedido sin pagar vence a los 10 min (más
  // la gracia si empezó a pagar). Va antes que el barrido de los 35 min.
  const promosVencidas = await barrerPromosVencidas()
  if (promosVencidas > 0) console.log(`[Orders] ${promosVencidas} promoción(es) vencida(s) por falta de pago`)
  // Ciclo 81: los pedidos de comercio que nadie pagó no viven para siempre.
  const sinPago = await barrerComerciosSinPagar()
  if (sinPago > 0) console.log(`[Orders] ${sinPago} pedido(s) MERCHANT cancelado(s) por falta de pago`)
  // Y los de QR manual cuyo comercio no confirmó el comprobante en 20 min.
  const sinConfirmar = await barrerPagosSinConfirmar()
  if (sinConfirmar > 0) console.log(`[Orders] ${sinConfirmar} pago(s) con QR sin confirmar`)
}

export function startOrderSweep(): NodeJS.Timeout {
  const timer = setInterval(() => {
    sweepOrders().catch((err) => console.error('[Orders] sweep error:', err))
  }, SWEEP_INTERVAL_MS)

  // Que un temporizador de mantenimiento no sea lo que impide al proceso salir.
  timer.unref()
  return timer
}
