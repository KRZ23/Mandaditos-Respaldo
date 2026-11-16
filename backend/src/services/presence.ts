import { query } from '../db'
import { DRIVER_STALE_MINUTES } from '../config/nearby'
import { getIo } from '../ws/io'
import { notifyUser } from './notifications'
import { withdrawBidsOfOfflineDrivers } from './bidSweep'

/**
 * Cada cuánto se revisa quién dejó de reportar. Un minuto es holgado: el corte
 * real lo marca `DRIVER_STALE_MINUTES`, y esto solo decide cuánto tarda en
 * notarse (a lo sumo un minuto de más).
 */
const SWEEP_INTERVAL_MS = 60_000

/**
 * Marca offline a los repartidores que llevan `DRIVER_STALE_MINUTES` sin
 * reportar posición.
 *
 * `is_online` solo se apagaba cuando el repartidor tocaba el interruptor, así
 * que se quedaba pegado en `true` para siempre si la app moría, se quedaba sin
 * batería o perdía la red. En la base hay filas así con horas de antigüedad.
 * Las consultas que importan (`findNearbyDrivers`, la push de mandado nuevo)
 * filtran por frescura, pero eso es tapar el síntoma en cada consumidor: el
 * dato de fondo seguía diciendo que hay repartidores donde no hay ninguno.
 *
 * No toca `updated_at`: esa columna es "última vez que reportó", y pisarla acá
 * haría parecer fresca a una fila que justamente se apaga por vieja.
 *
 * Devuelve los ids apagados, para poder avisarles.
 */
export async function sweepStaleDrivers(): Promise<string[]> {
  const rows = await query<{ driver_id: string }>(
    `UPDATE driver_gps_track
        SET is_online = false
      WHERE is_online = true
        AND updated_at < now() - ($1 || ' minutes')::interval
      RETURNING driver_id`,
    [String(DRIVER_STALE_MINUTES)],
  )

  const driverIds = rows.map((r) => r.driver_id)
  if (driverIds.length === 0) return driverIds

  // Al que sigue con la app abierta hay que decírselo: su interruptor seguiría
  // en "En línea" mientras el servidor lo tiene fuera, y no entendería por qué
  // dejaron de llegarle mandados. Si no está conectado, el evento se pierde y
  // no importa — al abrir la app, `GET /gps/me` le da el estado real.
  const timestamp = new Date().toISOString()
  for (const driverId of driverIds) {
    getIo().to(`user:${driverId}`).emit('driver:offline', { reason: 'stale', timestamp })
    // 2026-11-15: con la app cerrada el socket no llega y el repartidor cree que
    // sigue recibiendo mandados.
    notifyUser(
      driverId,
      'Quedaste fuera de línea',
      `No recibimos tu ubicación por ${DRIVER_STALE_MINUTES} minutos. Abre la app y actívate para seguir recibiendo mandados.`,
      { type: 'driver_offline' },
      { clave: 'driver_offline', cadaMinutos: 30 },
    ).catch(() => {})
  }

  // Y sus ofertas vivas se van con ellos (ciclo 27): una oferta de alguien que
  // dejó de reportar posición es una que el cliente no debería poder elegir.
  await withdrawBidsOfOfflineDrivers(driverIds).catch((err) =>
    console.error('[Presence] no se pudieron retirar las ofertas:', err),
  )

  console.log(`[Presence] ${driverIds.length} repartidor(es) sin reportar: offline`)
  return driverIds
}

/**
 * Arranca el barrido periódico. Llamar una sola vez, después de levantar el
 * servidor de sockets (el aviso necesita `getIo()`).
 */
export function startPresenceSweep(): NodeJS.Timeout {
  const timer = setInterval(() => {
    sweepStaleDrivers().catch((err) => console.error('[Presence] sweep error:', err))
  }, SWEEP_INTERVAL_MS)

  // Que un temporizador de mantenimiento no sea lo que impide al proceso salir.
  timer.unref()
  return timer
}
