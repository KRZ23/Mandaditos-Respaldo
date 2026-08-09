import { query } from '../db'
import { getIo, DRIVERS_ROOM } from '../ws/io'
import { notifyUsers } from '../services/notifications'
import { DRIVER_STALE_MINUTES } from '../config/nearby'
import { mapOrder } from './orderMapper'
import type { DbOrder } from '../types/db'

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
    // Sin `viewer`: esto va a toda la flota, así que nada de teléfonos.
    getIo().to(DRIVERS_ROOM).emit('order:new', mapOrder(orden))

    if (destinatarios.length > 0) {
      notifyUsers(
        destinatarios,
        'Nuevo mandado disponible',
        `${(orden.item_description ?? '').slice(0, 50)} — Tarifa S/ ${Number(orden.delivery_fee).toFixed(2)}`,
        { type: 'new_order', orderId: orden.id },
      ).catch(() => {})
    }
  }

  console.log(`[Orders] ${listos.length} mandado(s) publicado(s)`)
  return listos.length
}

export async function sweepOrders(): Promise<void> {
  await publicarPendientes()
}

export function startOrderSweep(): NodeJS.Timeout {
  const timer = setInterval(() => {
    sweepOrders().catch((err) => console.error('[Orders] sweep error:', err))
  }, SWEEP_INTERVAL_MS)

  // Que un temporizador de mantenimiento no sea lo que impide al proceso salir.
  timer.unref()
  return timer
}
