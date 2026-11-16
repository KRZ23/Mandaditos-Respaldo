/**
 * Ciclo 61: Barrido de suscripciones de turnos.
 *
 * Activa suscripciones PENDING cuyo starts_at ya pasó.
 * Corre cada 60s (suficiente: el turno cambia cada 12h).
 */

import { query } from '../db'
import { notifyUser } from './notifications'

/** Minutos antes del fin en que se avisa que el turno se acaba. */
const AVISO_FIN_MINUTOS = Number(process.env.SHIFT_ENDING_NOTICE_MINUTES ?? 30)

const SWEEP_INTERVAL_MS = 60_000

/**
 * Activa turnos PENDING que ya deberían estar activos.
 *
 * Cuando un driver tiene un turno MORNING activo y compra un turno NIGHT
 * para después, este lo activa automáticamente cuando llega la hora.
 */
export async function sweepPendingShifts(): Promise<number> {
  const result = await query<{ id: string; driver_id: string }>(
    `UPDATE driver_shift_subscriptions
        SET status = 'ACTIVE'
      WHERE status = 'PENDING'
        AND starts_at <= now()
      RETURNING id, driver_id`,
  )
  for (const r of result) {
    notifyUser(r.driver_id, 'Tu turno empezó', 'Ya puedes ponerte en línea y recibir mandados.', {
      type: 'shift_started',
    }).catch(() => {})
  }

  if (result.length > 0) {
    console.log(`[ShiftSweep] ${result.length} turno(s) PENDING → ACTIVE`)
  }

  return result.length
}

/**
 * Expire turnos ACTIVE cuyo ends_at ya pasó.
 */
export async function sweepExpiredShifts(): Promise<number> {
  const result = await query<{ id: string; driver_id: string }>(
    `UPDATE driver_shift_subscriptions s
        SET status = 'EXPIRED'
      WHERE status = 'ACTIVE'
        AND ends_at <= now()
      RETURNING id, driver_id,
        EXISTS (SELECT 1 FROM driver_shift_subscriptions p
                 WHERE p.driver_id = s.driver_id AND p.status IN ('ACTIVE','PENDING') AND p.id <> s.id) AS sigue`,
  )
  // Si ya tiene el siguiente turno comprado, el aviso de inicio basta.
  for (const r of result as Array<{ id: string; driver_id: string; sigue?: boolean }>) {
    if (r.sigue) continue
    notifyUser(
      r.driver_id,
      'Tu turno terminó',
      'Para volver a ponerte en línea necesitas un turno vigente. Pídeselo a la plataforma.',
      { type: 'shift_expired' },
    ).catch(() => {})
  }

  if (result.length > 0) {
    console.log(`[ShiftSweep] ${result.length} turno(s) ACTIVE → EXPIRED`)
  }

  return result.length
}

/**
 * Avisa una sola vez, `AVISO_FIN_MINUTOS` antes, a quien se le acaba el turno y
 * no tiene otro comprado: sin turno no puede ponerse en línea (2026-11-15).
 */
export async function avisarTurnosPorVencer(): Promise<number> {
  const filas = await query<{ id: string; driver_id: string; minutos: number }>(
    `SELECT s.id, s.driver_id, ceil(extract(epoch FROM s.ends_at - now()) / 60)::int AS minutos
       FROM driver_shift_subscriptions s
      WHERE s.status = 'ACTIVE'
        AND s.ends_at > now()
        AND s.ends_at <= now() + make_interval(mins => $1)
        AND NOT EXISTS (SELECT 1 FROM driver_shift_subscriptions p
                         WHERE p.driver_id = s.driver_id AND p.status = 'PENDING')`,
    [AVISO_FIN_MINUTOS],
  )
  for (const f of filas) {
    await notifyUser(
      f.driver_id,
      `Tu turno termina en ${f.minutos} min`,
      'Termina tus entregas a tiempo. Para seguir trabajando después necesitas otro turno.',
      { type: 'shift_ending' },
      { clave: `shift_ending:${f.id}` },
    ).catch(() => {})
  }
  return filas.length
}

/**
 * Arranca el barrido periódico.
 */
export function startShiftSweep(): NodeJS.Timeout {
  const timer = setInterval(() => {
    sweepPendingShifts().catch((err) =>
      console.error('[ShiftSweep] pending error:', err),
    )
    sweepExpiredShifts().catch((err) =>
      console.error('[ShiftSweep] expired error:', err),
    )
    avisarTurnosPorVencer().catch((err) => console.error('[ShiftSweep] aviso de fin:', err))
  }, SWEEP_INTERVAL_MS)

  timer.unref()
  return timer
}
