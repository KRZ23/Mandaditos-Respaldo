import { query } from '../db'
import { ACTIVE_ORDER_STATUSES } from './bids'
import type { ShiftType } from '../config/shifts'
import { shiftCoversCurrent } from '../utils/shifts'
import { getIo } from '../ws/io'
import { notifyUser } from './notifications'
import { withdrawBidsOfOfflineDrivers } from './bidSweep'

/**
 * Cada cuánto se revisa quién quedó fuera de turno: a lo sumo un minuto de más
 * en línea después de que termine.
 */
const SWEEP_INTERVAL_MS = 60_000

/**
 * Saca de línea a los repartidores cuyo turno ya no cubre la hora actual.
 *
 * 2026-12-01: antes se los sacaba por dejar de reportar posición
 * (`DRIVER_STALE_MINUTES`), y con la pantalla apagada o la app cerrada eso le
 * pasaba a quien seguía trabajando. Ahora "en línea" significa "en turno y no
 * apagó el interruptor": la push de mandado nuevo le llega con la app cerrada,
 * y al abrirla reporta su posición. Lo que necesita saber DÓNDE está (puntos
 * cercanos, sugerencias de traspaso, candidatos del admin, ofertar) sigue
 * exigiendo una posición de los últimos `DRIVER_STALE_MINUTES`.
 *
 * El freno contra quien se olvida del interruptor es el fin del turno. Quien
 * tiene una entrega en curso o un encargo ajeno encima no se toca: se lo saca
 * en la vuelta siguiente a que termine.
 *
 * `soloIds` limita la vuelta a esos repartidores: las pruebas no deben apagar
 * (ni mandar push) a nadie más de la base local, que es copia de producción.
 *
 * Devuelve los ids apagados.
 */
export async function sweepDriversOutOfShift(soloIds?: string[]): Promise<string[]> {
  const candidatos = await query<{ driver_id: string; turnos: ShiftType[] | null }>(
    `SELECT g.driver_id,
            (SELECT array_agg(s.shift_type)
               FROM driver_shift_subscriptions s
              WHERE s.driver_id = g.driver_id
                AND s.status = 'ACTIVE'
                AND s.starts_at <= now()
                AND s.ends_at > now()) AS turnos
       FROM driver_gps_track g
      WHERE g.is_online = true
        AND ($2::uuid[] IS NULL OR g.driver_id = ANY($2))
        AND NOT EXISTS (
          SELECT 1 FROM deliveries d
            JOIN orders o ON o.id = d.order_id
           WHERE d.driver_id = g.driver_id
             AND ((d.released_at IS NULL AND o.status = ANY($1))
                  OR d.custody_state = 'PENDING_HANDOFF'))`,
    [ACTIVE_ORDER_STATUSES, soloIds ?? null],
  )
  const fuera = candidatos
    .filter((c) => !(c.turnos ?? []).some((t) => shiftCoversCurrent(t)))
    .map((c) => c.driver_id)
  if (fuera.length === 0) return fuera

  // `is_online = true` otra vez: entre la lectura y acá pudo apagarse solo.
  const rows = await query<{ driver_id: string }>(
    `UPDATE driver_gps_track SET is_online = false
      WHERE driver_id = ANY($1) AND is_online = true
      RETURNING driver_id`,
    [fuera],
  )
  const driverIds = rows.map((r) => r.driver_id)
  if (driverIds.length === 0) return driverIds

  const timestamp = new Date().toISOString()
  for (const driverId of driverIds) {
    getIo().to(`user:${driverId}`).emit('driver:offline', { reason: 'shift_ended', timestamp })
    notifyUser(
      driverId,
      'Terminó tu turno',
      'Te pusimos fuera de línea. Cuando empiece tu próximo turno, actívate desde la app.',
      { type: 'driver_offline' },
      { clave: 'driver_offline', cadaMinutos: 30 },
    ).catch(() => {})
  }

  // Sus ofertas vivas se van con ellos (ciclo 27).
  await withdrawBidsOfOfflineDrivers(driverIds).catch((err) =>
    console.error('[Presence] no se pudieron retirar las ofertas:', err),
  )

  console.log(`[Presence] ${driverIds.length} repartidor(es) fuera de turno: offline`)
  return driverIds
}

/**
 * Arranca el barrido periódico. Llamar una sola vez, después de levantar el
 * servidor de sockets (el aviso necesita `getIo()`).
 */
export function startPresenceSweep(): NodeJS.Timeout {
  const timer = setInterval(() => {
    sweepDriversOutOfShift().catch((err) => console.error('[Presence] sweep error:', err))
  }, SWEEP_INTERVAL_MS)

  // Que un temporizador de mantenimiento no sea lo que impide al proceso salir.
  timer.unref()
  return timer
}
