// ============================================================
// MANDADITOS SAC - Ofertas de los repartidores (ciclo 27)
// ============================================================
// R4: espejo en `mobile/src/config/bids.ts`. Editar los dos en el mismo commit
// o el stepper del repartidor termina proponiendo montos que el servidor
// rechaza.
//
// El mínimo NO vive acá: es `MIN_FEE` de `pricing.ts`, que ya es la fuente
// única del rango de precios de la app.

/**
 * Cuánto vive una oferta.
 *
 * Pasado ese tiempo el repartidor ya se movió a otra cosa, y dejar que el
 * cliente elija a alguien que se fue hace diez minutos es peor que no
 * mostrarlo. Dos minutos es lo mismo que espera hoy antes de que la app le
 * sugiera subir la tarifa (`SLOW_WAIT_SECONDS`).
 */
export const BID_TTL_SECONDS = 120

/**
 * Techo de la contraoferta, en múltiplos de la tarifa publicada.
 *
 * Corta el troleo —ofertar S/500 por un mandado de S/8 ensucia la lista sin
 * que nadie lo vaya a aceptar— sin poner un tope duro que impida cobrar más
 * por un encargo pesado o urgente. El piso es `MIN_FEE`: ofertar por debajo
 * está permitido (D2), y ahí la competencia favorece al cliente.
 */
export const BID_MAX_MULTIPLIER = 3

/** El stepper del repartidor se mueve igual que el del cliente. */
export const BID_STEP = 0.5

/**
 * Velocidad urbana media para estimar el ETA de cada oferta, en km/h.
 *
 * La distancia es en línea recta —no hay servicio de rutas en este camino—, así
 * que el minutaje es una estimación y se presenta como tal ("~5 min"). Un
 * número calculado sobre calles que no consultamos sería inventarlo.
 */
export const AVERAGE_SPEED_KMH = 18

export const BID_STATUSES = [
  'PENDING',
  'ACCEPTED',
  'REJECTED',
  'WITHDRAWN',
  'EXPIRED',
] as const

export type BidStatus = (typeof BID_STATUSES)[number]

/** Rango válido de una oferta sobre una tarifa publicada. */
export function bidRange(publishedFee: number, minFee: number): { min: number; max: number } {
  return { min: minFee, max: Math.max(minFee, publishedFee * BID_MAX_MULTIPLIER) }
}
