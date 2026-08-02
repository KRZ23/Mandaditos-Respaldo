// ============================================================
// Ofertas de los repartidores (ciclo 27)
// ============================================================
// ⚠ Duplicado a propósito de `backend/src/config/bids.ts` — el stepper del
// repartidor no puede proponer montos que el servidor rechace. Editar los dos
// en el mismo commit (misma regla R4 que el contrato de sockets).
//
// El mínimo es `MIN_FEE` de `errandDraftStore.ts`, que ya es el piso del
// stepper del cliente.

/** Cuánto vive una oferta antes de vencer. */
export const BID_TTL_SECONDS = 120

/** Techo de la contraoferta, en múltiplos de la tarifa publicada. */
export const BID_MAX_MULTIPLIER = 3

/** El stepper del repartidor se mueve igual que el del cliente. */
export const BID_STEP = 0.5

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

/**
 * Segundos que le quedan a una oferta. Nunca negativo: una oferta vencida se
 * muestra en cero mientras la lista se refresca.
 */
export function secondsLeft(expiresAt: string): number {
  return Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000))
}

/** `1:32` — lo que se ve en la tarjeta del repartidor y en cada fila del cliente. */
export function formatCountdown(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}
