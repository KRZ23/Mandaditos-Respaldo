import { escalarSugerencias } from './sugerencias'
import { query } from '../db'
import { getIo, DRIVERS_ROOM } from '../ws/io'
import { notifyUser, notifyUsers } from '../services/notifications'
import { completarEntrega, entregasPorCerrar } from './cierreEntrega'
import {
  ORDER_PENDING_TTL_MINUTES,
  ASSIGNED_STALE_MINUTES,
  ASSIGNED_PICKUP_CONFIRM_GRACE_MINUTES,
  ASSIGNED_PICKUP_RADIUS_METERS,
  ASSIGNED_OFFLINE_GRACE_MINUTES,
  ASSIGNED_OFFLINE_WARN_MINUTES,
  ASSIGNED_STALE_REMINDER_MINUTES,
  ASSIGNED_NO_PROGRESS_MINUTES,
  ASSIGNED_NO_PROGRESS_WARN_MINUTES,
  ASSIGNED_PROGRESS_METERS,
  ASSIGNED_ETA_SPEED_KMH,
  ASSIGNED_ETA_BUFFER_MINUTES,
  ASSIGNED_ETA_MIN_MINUTES,
  ASSIGNED_ETA_MAX_MINUTES,
  MAX_ORDER_RELEASES,
  HANDOFF_TTL_MINUTES,
  MERCHANT_AUTO_CONFIRM_HOURS,
  DELIVERY_AUTO_CLOSE_MINUTES,
  type CancelReason, ORDER_URGENT_TTL_MINUTES } from '../config/orderLifetime'
import { releaseDelivery, expireOrder } from './orderRelease'
import { mapOrder } from './orderMapper'
import type { DbOrder } from '../types/db'
import { borrarPedidoSiNoTieneDinero } from './orderRemoval'
import { bloqueadosCon } from './blocks'
import { sqlVisibleParaFlota } from '../config/merchants'
import { ROAD_FACTOR } from '../config/pricing'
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
 * El mantenimiento conserva su frecuencia; la publicación se revisa aparte
 * para reducir la espera sin ejecutar todos los barridos cada cinco segundos.
 */
const SWEEP_INTERVAL_MS = 15_000
const PUBLISH_INTERVAL_MS = 5_000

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
        -- Plan 93: mientras está sugerido a alguien, no se anuncia a todos.
        AND NOT EXISTS (SELECT 1 FROM order_suggestions s
                         WHERE s.order_id = orders.id AND s.outcome = 'PENDING')
      RETURNING *`,
  )
  if (listos.length === 0) return 0

  const enLinea = await query<{ driver_id: string }>(
    // 2026-12-01: sin filtro de frescura. La push es justo lo que despierta al
    // repartidor en turno con la app cerrada o la pantalla apagada; exigirle
    // posición reciente le quitaba los mandados a quien seguía trabajando.
    `SELECT driver_id FROM driver_gps_track WHERE is_online = true`,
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
        orden.urgent_at ? 'Mandado urgente' : 'Nuevo mandado disponible',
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
export async function expirarPendientes(): Promise<number> {
  const vencidos = await query<{ id: string; client_id: string; ofertas: string }>(
    `SELECT o.id, o.client_id,
            (SELECT count(*) FROM order_bids b WHERE b.order_id = o.id)::text AS ofertas
       FROM orders o
      WHERE o.status = 'PENDING_ASSIGNMENT'
        AND o.order_kind = 'ERRAND'
        AND (
          -- Un mandado normal: su plazo corre desde que se publicó. Mientras
          -- está sugerido a alguien (plan 93) no vence: esa ventana es corta y
          -- termina sola, en asignación o en urgente.
          (o.urgent_at IS NULL
             AND o.published_at < now() - ($1 || ' minutes')::interval
             AND NOT EXISTS (SELECT 1 FROM order_suggestions s
                              WHERE s.order_id = o.id AND s.outcome = 'PENDING'))
          -- Plan 93: un urgente tiene su propio plazo, desde que quedó urgente,
          -- para que el admin alcance a coordinar con un repartidor.
          OR (o.urgent_at IS NOT NULL AND o.urgent_at < now() - ($2 || ' minutes')::interval)
        )`,
    [String(ORDER_PENDING_TTL_MINUTES), String(ORDER_URGENT_TTL_MINUTES)],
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
 * A dónde va el repartidor mientras el pedido está ASSIGNED: el recojo, o el
 * punto donde quedó el encargo si es un relevo.
 */
const DESTINO_LAT = `COALESCE(CASE WHEN o.handoff_from_driver_id IS NOT NULL THEN o.handoff_lat END, o.pickup_lat)::float8`
const DESTINO_LNG = `COALESCE(CASE WHEN o.handoff_from_driver_id IS NOT NULL THEN o.handoff_lng END, o.pickup_lng)::float8`
/** Metros entre la última posición del repartidor (`g`) y su destino. */
const DISTANCIA_AL_DESTINO = `(6371000 * 2 * asin(sqrt(least(1,
  power(sin(radians((${DESTINO_LAT} - g.last_lat::float8) / 2)), 2)
  + cos(radians(g.last_lat::float8)) * cos(radians(${DESTINO_LAT}))
    * power(sin(radians((${DESTINO_LNG} - g.last_lng::float8) / 2)), 2)
))))`

/**
 * Cómo va cada entrega asignada, en un solo lugar para el aviso y para la
 * liberación (2026-11-12). El plazo es `arrive_by` (según la distancia) o, sin
 * él, la asignación + $1. Parámetros: $1 plazo fijo, $2 sin GPS para avisar,
 * $3 sin GPS para quitar, $4 sin avance para quitar, $5 radio del recojo,
 * $6 margen en la puerta.
 *
 * - `sin_gps`: dejó de reportar posición. Ese caso no cambia: si no sabemos
 *   dónde está, no podemos saber si avanza.
 * - `release_at`, con GPS: nunca antes del plazo, y además nunca antes de
 *   que lleve `$4` minutos sin acercarse (o `$6` si ya está en la puerta). El
 *   que avanza empuja ese reloj en cada pasada y no se le quita nunca.
 */
const ESTADO_ASIGNADOS = `
  SELECT d.id AS delivery_id, o.id AS order_id, d.driver_id, o.client_id, d.stale_warned_at,
         d.stale_reason, d.stale_reminded_min,
         (g.updated_at IS NULL OR g.updated_at < now() - ($2 || ' minutes')::interval) AS sin_gps_aviso,
         (g.updated_at IS NULL OR g.updated_at < now() - ($3 || ' minutes')::interval) AS sin_gps,
         (d.assigned_at AT TIME ZONE 'UTC') AS asignado,
         -- Sin GPS: aviso + cuenta regresiva desde la última posición
         -- (2026-12-05). El plazo de llegada ya no lo acorta: con el plazo
         -- vencido, el corte caía en el mismo momento del aviso.
         CASE WHEN g.updated_at IS NULL
                OR g.updated_at < now() - ($2 || ' minutes')::interval
              THEN GREATEST(
                     (d.assigned_at AT TIME ZONE 'UTC'),
                     COALESCE(g.updated_at AT TIME ZONE 'UTC', d.assigned_at AT TIME ZONE 'UTC')
                   ) + ($3 || ' minutes')::interval
              -- Courier, en el local: el pedido lo tiene el comercio y lo
              -- entrega cuando ingresa el código. Esperar ahí no es abandonar.
              WHEN o.order_kind = 'MERCHANT' AND g.last_lat IS NOT NULL AND ${DESTINO_LAT} IS NOT NULL
                   AND ${DISTANCIA_AL_DESTINO} <= $5::int
              THEN 'infinity'::timestamptz
              ELSE GREATEST(
                     COALESCE(d.arrive_by, (d.assigned_at AT TIME ZONE 'UTC') + ($1 || ' minutes')::interval),
                     COALESCE(d.progress_at, d.assigned_at AT TIME ZONE 'UTC')
                       + (CASE WHEN g.last_lat IS NOT NULL AND ${DESTINO_LAT} IS NOT NULL
                                    AND ${DISTANCIA_AL_DESTINO} <= $5::int
                               THEN $6 ELSE $4 END || ' minutes')::interval
                   )
         END AS release_at
    FROM orders o
    JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
    LEFT JOIN driver_gps_track g ON g.driver_id = d.driver_id
   WHERE o.status = 'ASSIGNED'
     AND o.order_kind IN ('ERRAND', 'MERCHANT')
     AND d.picked_up_at IS NULL`

const PARAMS_ESTADO = () => [
  String(ASSIGNED_STALE_MINUTES),
  String(ASSIGNED_OFFLINE_WARN_MINUTES),
  String(ASSIGNED_OFFLINE_GRACE_MINUTES),
  String(ASSIGNED_NO_PROGRESS_MINUTES),
  String(ASSIGNED_PICKUP_RADIUS_METERS),
  String(ASSIGNED_PICKUP_CONFIRM_GRACE_MINUTES),
]

/**
 * Anota el avance hacia el recojo (2026-11-12).
 *
 * Solo cuenta acercarse al menos `ASSIGNED_PROGRESS_METERS` desde la última
 * marca: el GPS tiembla y dar vueltas no es ir. Si se le había avisado que se
 * lo íbamos a quitar y volvió a acercarse, el aviso se retira —en la base y en
 * las dos apps—.
 */
async function registrarAvance(): Promise<void> {
  const avances = await query<{ order_id: string; driver_id: string; estaba_avisado: boolean }>(
    `WITH pos AS (
       SELECT d.id, o.id AS order_id, d.driver_id, d.stale_warned_at,
              round(${DISTANCIA_AL_DESTINO})::int AS dist
         FROM orders o
         JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
         JOIN driver_gps_track g ON g.driver_id = d.driver_id
        WHERE o.status = 'ASSIGNED'
          AND d.picked_up_at IS NULL
          AND ${DESTINO_LAT} IS NOT NULL
          AND g.last_lat IS NOT NULL
          AND g.updated_at > now() - ($1 || ' minutes')::interval
     )
     UPDATE deliveries d
        SET progress_dist_m = pos.dist,
            progress_at = CASE WHEN pos.avanzo THEN now() ELSE COALESCE(d.progress_at, now()) END,
            -- La primera vez que se lo ve: el plazo de llegada según SU
            -- distancia, no uno igual para tres cuadras que para medio pueblo.
            arrive_by = COALESCE(d.arrive_by, (d.assigned_at AT TIME ZONE 'UTC') + make_interval(secs =>
              60 * LEAST($4::float8, GREATEST($5::float8,
                pos.dist * $6::float8 / ($3::float8 * 1000 / 60) + $7::float8)))),
            stale_warned_at = CASE WHEN pos.avanzo THEN NULL ELSE d.stale_warned_at END,
            stale_release_at = CASE WHEN pos.avanzo THEN NULL ELSE d.stale_release_at END,
            stale_reason = CASE WHEN pos.avanzo THEN NULL ELSE d.stale_reason END,
            stale_reminded_min = CASE WHEN pos.avanzo THEN NULL ELSE d.stale_reminded_min END
       FROM (SELECT pos.*, (dd.progress_dist_m IS NULL OR pos.dist <= dd.progress_dist_m - $2::int) AS avanzo,
                    (dd.progress_dist_m IS NOT NULL AND pos.dist >= dd.progress_dist_m + $2::int) AS se_alejo
               FROM pos JOIN deliveries dd ON dd.id = pos.id) pos
      WHERE d.id = pos.id
        -- Acercarse marca avance. Alejarse solo sube la marca, sin tocar el
        -- reloj: así, cuando vuelva a acercarse, eso cuenta. Sin esto, quien
        -- pasó cerca del recojo y se alejó ya no podía "avanzar" nunca más.
        AND (pos.avanzo OR pos.se_alejo)
     RETURNING pos.order_id, pos.driver_id, (pos.avanzo AND pos.stale_warned_at IS NOT NULL) AS estaba_avisado`,
    [
      String(ASSIGNED_OFFLINE_WARN_MINUTES),
      String(ASSIGNED_PROGRESS_METERS),
      String(ASSIGNED_ETA_SPEED_KMH),
      String(ASSIGNED_ETA_MAX_MINUTES),
      String(ASSIGNED_ETA_MIN_MINUTES),
      String(ROAD_FACTOR),
      String(ASSIGNED_ETA_BUFFER_MINUTES),
    ],
  )
  for (const a of avances) {
    if (!a.estaba_avisado) continue
    const evento = { orderId: a.order_id }
    getIo().to(`user:${a.driver_id}`).emit('delivery:stale-cleared', evento)
    getIo().to(`order:${a.order_id}`).emit('order:stale-cleared', evento)
  }
}

/**
 * Avisa ANTES de quitar el mandado (2026-11-09; 2026-11-12: solo al que no avanza).
 *
 * Unos minutos antes de liberarlo, los dos reciben un aviso —por socket y por
 * push, que es lo que llega con la app cerrada o navegando en Maps—. El que va
 * en camino no recibe ninguno aunque se le pase el plazo: llegar tarde no es
 * abandonar. Una sola vez por racha: `stale_warned_at` lo marca en el mismo
 * UPDATE que la elige, y `registrarAvance` lo borra si vuelve a acercarse.
 */
export async function avisarAsignadosLentos(): Promise<number> {
  const avisados = await query<{
    order_id: string
    driver_id: string
    client_id: string
    motivo: 'sin_avanzar' | 'offline'
    release_at: Date
  }>(
    `WITH estado AS (${ESTADO_ASIGNADOS}),
     candidatos AS (
       SELECT *, CASE WHEN sin_gps_aviso THEN 'offline' ELSE 'sin_avanzar' END AS motivo
         FROM estado
        WHERE stale_warned_at IS NULL
          AND (
            (sin_gps_aviso AND asignado < now() - ($2 || ' minutes')::interval)
            OR (NOT sin_gps_aviso AND release_at <= now() + ($7 || ' minutes')::interval)
          )
     )
     UPDATE deliveries d
        SET stale_warned_at = now(), stale_release_at = c.release_at,
            stale_reason = c.motivo,
            -- Si al avisar ya queda menos que un umbral, ese recordatorio
            -- sobra: el aviso mismo dice cuánto queda.
            stale_reminded_min = (SELECT min(u) FROM unnest($8::int[]) u
                                   WHERE c.release_at <= now() + make_interval(mins => u))
       FROM candidatos c
      WHERE d.id = c.delivery_id
     RETURNING c.order_id, c.driver_id, c.client_id, c.motivo, c.release_at`,
    [...PARAMS_ESTADO(), String(ASSIGNED_NO_PROGRESS_WARN_MINUTES), [...ASSIGNED_STALE_REMINDER_MINUTES]],
  )

  for (const fila of avisados) {
    const releaseAt = new Date(fila.release_at).toISOString()
    const minutos = Math.max(1, Math.round((new Date(fila.release_at).getTime() - Date.now()) / 60_000))
    const evento = { orderId: fila.order_id, releaseAt, reason: fila.motivo }
    getIo().to(`user:${fila.driver_id}`).emit('delivery:stale-warning', evento)
    getIo().to(`order:${fila.order_id}`).emit('order:stale-warning', evento)

    notifyUser(
      fila.driver_id,
      fila.motivo === 'offline' ? 'No recibimos tu ubicación' : 'No estás avanzando al recojo',
      fila.motivo === 'offline'
        ? `Te quedan ${minutos} min. Abre la app y activa el GPS, o el mandado vuelve a la lista y cuenta como abandono.`
        : `Sigue hacia el recojo. Si en ${minutos} min no te acercas, el mandado vuelve a la lista y cuenta como abandono.`,
      { type: 'delivery_stale_warning', orderId: fila.order_id },
    ).catch(() => {})
    notifyUser(
      fila.client_id,
      'Tu repartidor no avanza',
      `Si en ${minutos} min no se acerca al recojo, buscaremos otro repartidor automáticamente. No tienes que hacer nada.`,
      { type: 'order_stale_warning', orderId: fila.order_id },
    ).catch(() => {})
  }

  if (avisados.length > 0) console.log(`[Orders] ${avisados.length} aviso(s) de inactividad`)
  return avisados.length
}

/**
 * Retira el aviso de "no recibimos tu ubicación" cuando el GPS vuelve
 * (2026-12-05). Antes seguía la cuenta regresiva en pantalla aunque ya
 * estuviera reportando. Si además no avanza, el aviso de "no avanzas" llega
 * por su lado, con su propio plazo.
 */
export async function retirarAvisosDeGps(): Promise<void> {
  const retirados = await query<{ order_id: string; driver_id: string }>(
    `WITH estado AS (${ESTADO_ASIGNADOS})
     UPDATE deliveries d
        SET stale_warned_at = NULL, stale_release_at = NULL,
            stale_reason = NULL, stale_reminded_min = NULL
       FROM estado e
      WHERE d.id = e.delivery_id
        AND e.stale_warned_at IS NOT NULL
        AND e.stale_reason = 'offline'
        AND NOT e.sin_gps_aviso
     RETURNING e.order_id, e.driver_id`,
    PARAMS_ESTADO(),
  )
  for (const r of retirados) {
    const evento = { orderId: r.order_id }
    getIo().to(`user:${r.driver_id}`).emit('delivery:stale-cleared', evento)
    getIo().to(`order:${r.order_id}`).emit('order:stale-cleared', evento)
  }
}

/**
 * Recordatorios al repartidor ya avisado (2026-12-05): "te quedan 3 min",
 * "te queda 1 min". Uno por umbral y por racha (`stale_reminded_min`). Solo a
 * él: al cliente le basta el primer aviso y la franja del seguimiento.
 */
export async function recordarAsignadosLentos(): Promise<number> {
  const umbrales = [...ASSIGNED_STALE_REMINDER_MINUTES].sort((a, b) => a - b)
  const recordados = await query<{
    order_id: string
    driver_id: string
    motivo: 'sin_avanzar' | 'offline'
    release_at: Date
    umbral: number
  }>(
    `WITH estado AS (${ESTADO_ASIGNADOS}),
     candidatos AS (
       SELECT e.*,
              (SELECT min(u) FROM unnest($7::int[]) u
                WHERE e.release_at <= now() + make_interval(mins => u)) AS umbral
         FROM estado e
        WHERE e.stale_warned_at IS NOT NULL
          AND e.release_at > now()
          AND e.release_at <> 'infinity'::timestamptz
     )
     UPDATE deliveries d
        SET stale_reminded_min = c.umbral, stale_release_at = c.release_at
       FROM candidatos c
      WHERE d.id = c.delivery_id
        AND c.umbral IS NOT NULL
        AND (c.stale_reminded_min IS NULL OR c.stale_reminded_min > c.umbral)
     RETURNING c.order_id, c.driver_id,
               COALESCE(c.stale_reason, CASE WHEN c.sin_gps_aviso THEN 'offline' ELSE 'sin_avanzar' END) AS motivo,
               c.release_at, c.umbral`,
    [...PARAMS_ESTADO(), umbrales],
  )

  for (const fila of recordados) {
    const releaseAt = new Date(fila.release_at).toISOString()
    const minutos = Math.max(1, Math.ceil((new Date(fila.release_at).getTime() - Date.now()) / 60_000))
    const quedan = minutos === 1 ? 'Te queda 1 min' : `Te quedan ${minutos} min`
    const evento = { orderId: fila.order_id, releaseAt, reason: fila.motivo }
    getIo().to(`user:${fila.driver_id}`).emit('delivery:stale-warning', evento)
    getIo().to(`order:${fila.order_id}`).emit('order:stale-warning', evento)

    notifyUser(
      fila.driver_id,
      fila.motivo === 'offline' ? `${quedan}: activa tu GPS` : `${quedan}: muévete al recojo`,
      fila.motivo === 'offline'
        ? 'Seguimos sin recibir tu ubicación. Abre la app y activa el GPS o el mandado vuelve a la lista y cuenta como abandono.'
        : 'No te estás acercando al recojo. Muévete o el mandado vuelve a la lista y cuenta como abandono.',
      { type: 'delivery_stale_warning', orderId: fila.order_id },
    ).catch(() => {})
  }

  if (recordados.length > 0) console.log(`[Orders] ${recordados.length} recordatorio(s) de plazo`)
  return recordados.length
}

/**
 * Quita el mandado a quien lo aceptó y no va al recojo.
 *
 * Dos historias distintas. Al que dejó de reportar posición se le detecta
 * rápido: si el sistema ya lo da por desconectado, su mandado no puede seguir
 * reservado a su nombre. Al que sigue conectado solo se le quita si, pasado el
 * plazo, lleva un rato sin acercarse (2026-11-12): antes se le quitaba al que
 * iba en camino, y una vez en la puerta misma del local.
 */
export async function liberarAsignadosMuertos(): Promise<number> {
  const muertos = await query<{ id: string; motivo: string }>(
    `WITH estado AS (${ESTADO_ASIGNADOS})
     SELECT order_id AS id, CASE WHEN sin_gps THEN 'offline' ELSE 'sin_avanzar' END AS motivo
       FROM estado
      WHERE (sin_gps AND asignado < now() - ($3 || ' minutes')::interval)
         OR (NOT sin_gps_aviso AND release_at <= now())
         -- Entre los dos umbrales de GPS (avisado pero aún no "desconectado")
         -- manda el reloj de siempre.
         OR (sin_gps_aviso AND NOT sin_gps AND release_at <= now())`,
    PARAMS_ESTADO(),
  )

  let liberados = 0
  for (const fila of muertos) {
    const resultado = await releaseDelivery({
      orderId: fila.id,
      reason: 'DRIVER_INACTIVO',
      notes:
        fila.motivo === 'offline'
          ? 'El repartidor dejó de reportar posición.'
          : 'El repartidor dejó de avanzar hacia el punto de recojo.',
      trigger: 'sweep',
      maxReleases: MAX_ORDER_RELEASES,
      reasonAlAgotar: 'DRIVER_INACTIVO',
    })
    if (!resultado.ok || !resultado.order) continue

    await avisarAlClienteDeLaLiberacion(resultado, 'DRIVER_INACTIVO')
    // Y a él: con la app cerrada o en Maps no se entera por el socket.
    if (resultado.driverId) {
      notifyUser(
        resultado.driverId,
        'Te quitamos el mandado',
        fila.motivo === 'offline'
          ? 'Dejamos de recibir tu ubicación y volvió a la lista. Cuenta como abandono.'
          : 'Dejaste de avanzar hacia el recojo y volvió a la lista. Cuenta como abandono.',
        { type: 'delivery_released', orderId: fila.id },
      ).catch(() => {})
    }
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
      { type: 'order_cancelled', orderId: fila.id, orderKind: 'ERRAND' },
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
        { type: 'order_cancelled', orderId: orden.id, orderKind: orden.order_kind ?? 'ERRAND' },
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
    getIo().to(`user:${resultado.driverId}`).emit('delivery:released', { orderId: orden.id, reason })
  }
}

/**
 * 2026-11-12: el código de entrega validado es la confirmación del cliente. Si
 * el repartidor no desliza "Terminar mandado", se cierra solo a los
 * `DELIVERY_AUTO_CLOSE_MINUTES`. Sin código validado no se cierra nunca.
 */
async function cerrarEntregasConCodigo(): Promise<number> {
  const ids = await entregasPorCerrar(DELIVERY_AUTO_CLOSE_MINUTES)
  let cerradas = 0
  for (const id of ids) {
    if (await completarEntrega(id, 'AUTO')) cerradas++
  }
  if (cerradas > 0) console.log(`[Orders] ${cerradas} entrega(s) cerrada(s) solas tras validar el código`)
  return cerradas
}

/**
 * Confirma automáticamente pedidos entregados hace más de 2 horas.
 *
 * 2026-11-12: desde que cerrar la entrega la da por recibida, ningún pedido
 * nuevo queda en DELIVERED. Esto queda para los que se entregaron antes —de
 * comercio o mandados, que antes no se autoconfirmaban y dejaban al repartidor
 * ocupado para siempre—.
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
  await registrarAvance()
  await retirarAvisosDeGps()
  await avisarAsignadosLentos()
  await recordarAsignadosLentos()
  await liberarAsignadosMuertos()
  await cerrarCustodiasVencidas()
  await cerrarEntregasConCodigo()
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
  const publicationTimer = setInterval(() => {
    // Plan 93: primero se vencen las sugerencias sin respuesta (pasa a la
    // siguiente o queda urgente), después se publica lo que quedó libre.
    escalarSugerencias()
      .catch((err) => console.error('[Orders] suggestions error:', err))
      .then(() => publicarPendientes())
      .catch((err) => console.error('[Orders] publish error:', err))
  }, PUBLISH_INTERVAL_MS)
  publicationTimer.unref()
  const timer = setInterval(() => {
    sweepOrders().catch((err) => console.error('[Orders] sweep error:', err))
  }, SWEEP_INTERVAL_MS)

  // Que un temporizador de mantenimiento no sea lo que impide al proceso salir.
  timer.unref()
  return timer
}
