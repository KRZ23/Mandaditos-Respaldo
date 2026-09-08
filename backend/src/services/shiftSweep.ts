/**
 * Ciclo 61: Barrido de suscripciones de turnos.
 *
 * Activa suscripciones PENDING cuyo starts_at ya pasó.
 * Corre cada 60s (suficiente: el turno cambia cada 12h).
 */

import { query } from '../db'

const SWEEP_INTERVAL_MS = 60_000

/**
 * Activa turnos PENDING que ya deberían estar activos.
 *
 * Cuando un driver tiene un turno MORNING activo y compra un turno NIGHT
 * para después, este lo activa automáticamente cuando llega la hora.
 */
export async function sweepPendingShifts(): Promise<number> {
  const result = await query<{ id: string }>(
    `UPDATE driver_shift_subscriptions
        SET status = 'ACTIVE'
      WHERE status = 'PENDING'
        AND starts_at <= now()
      RETURNING id`,
  )

  if (result.length > 0) {
    console.log(`[ShiftSweep] ${result.length} turno(s) PENDING → ACTIVE`)
  }

  return result.length
}

/**
 * Expire turnos ACTIVE cuyo ends_at ya pasó.
 */
export async function sweepExpiredShifts(): Promise<number> {
  const result = await query<{ id: string }>(
    `UPDATE driver_shift_subscriptions
        SET status = 'EXPIRED'
      WHERE status = 'ACTIVE'
        AND ends_at <= now()
      RETURNING id`,
  )

  if (result.length > 0) {
    console.log(`[ShiftSweep] ${result.length} turno(s) ACTIVE → EXPIRED`)
  }

  return result.length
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
  }, SWEEP_INTERVAL_MS)

  timer.unref()
  return timer
}
