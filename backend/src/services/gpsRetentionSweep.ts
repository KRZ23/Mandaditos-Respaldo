import { query } from '../db'

// ============================================================
// Caducidad del rastro de ubicación (ciclo 67)
// ============================================================
// `driver_gps_history` guarda por dónde pasó cada repartidor. Es el dato más
// sensible que tiene la base: con suficientes puntos se sabe dónde vive, a qué
// hora sale y por dónde anda el fin de semana.
//
// Hasta acá no caducaba nunca. Eso no se podía escribir en la política de
// privacidad —"para siempre" es exactamente lo que un revisor de Play marca
// cuando la app declara ubicación precisa— y tampoco se podía defender: nadie
// necesita el recorrido de hace dos años.
//
// `driver_gps_track` NO se toca: es una fila por repartidor con su última
// posición, no un historial. Se sobrescribe sola y desaparece con la cuenta.

/**
 * Cuánto se conserva el recorrido.
 *
 * Noventa días cubren con margen lo que puede necesitarse: un reclamo del
 * Libro se responde en 15 días hábiles, y una investigación por un encargo
 * perdido o un accidente ocurre en las semanas siguientes, no meses después.
 *
 * El número está también en la política de privacidad. Si cambia acá, cambia
 * allá: decir un plazo y guardar otro es peor que no decir nada.
 */
export const DIAS_DE_RASTRO = 90

const SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000

/** Borra los puntos más viejos que el plazo. Devuelve cuántos se fueron. */
export async function purgarRastroVencido(): Promise<number> {
  const filas = await query<{ id: string }>(
    `DELETE FROM driver_gps_history
      WHERE recorded_at < now() - ($1 || ' days')::interval
      RETURNING id`,
    [String(DIAS_DE_RASTRO)],
  )
  if (filas.length > 0) {
    console.log(`[GPS] ${filas.length} punto(s) de más de ${DIAS_DE_RASTRO} días borrado(s)`)
  }
  return filas.length
}

export function startGpsRetentionSweep(): NodeJS.Timeout {
  // Una pasada al arrancar: si el proceso estuvo caído, el rastro venció igual.
  purgarRastroVencido().catch((err) => console.error('[GPS] purga inicial:', err))

  const timer = setInterval(() => {
    purgarRastroVencido().catch((err) => console.error('[GPS] purga error:', err))
  }, SWEEP_INTERVAL_MS)

  timer.unref()
  return timer
}
