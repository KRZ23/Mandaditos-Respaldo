import { expireStaleBids, withdrawBidsOfDrivers, type ResolvedBid } from './bids'
import { getIo } from '../ws/io'
import { notifyUser } from './notifications'

/**
 * Cada cuánto se revisan las ofertas vencidas.
 *
 * Media vida del TTL: una oferta de dos minutos no puede tardar un minuto en
 * desaparecer de la lista del cliente, que es el tiempo que tarda el barrido de
 * presencia. La lectura además filtra por `expires_at`, así que esto es la
 * limpieza, no la garantía.
 */
const SWEEP_INTERVAL_MS = 30_000

/**
 * Saca de circulación las ofertas que ya no valen y avisa a los dos lados.
 *
 * Al cliente por la room del pedido —la fila desaparece de su lista— y al
 * repartidor por su room de usuario, porque su tarjeta sigue mostrando "Oferta
 * enviada" con un cronómetro en cero si nadie le dice nada.
 */
function announceGone(bids: ResolvedBid[], reason: 'expired' | 'withdrawn'): void {
  for (const bid of bids) {
    getIo().to(`order:${bid.order_id}`).emit('bid:gone', {
      orderId: bid.order_id,
      bidId: bid.id,
      reason,
    })
    getIo().to(`user:${bid.driver_id}`).emit('bid:rejected', {
      orderId: bid.order_id,
      bidId: bid.id,
      reason: reason === 'expired' ? 'expired' : 'busy',
    })
  }
}

export async function sweepExpiredBids(): Promise<number> {
  const expired = await expireStaleBids()
  if (expired.length === 0) return 0
  announceGone(expired, 'expired')
  // 2026-11-15: con la app en segundo plano no sabía si seguía en carrera.
  for (const bid of expired) {
    notifyUser(
      bid.driver_id,
      'Tu oferta venció',
      'El cliente no la eligió a tiempo. Si el mandado sigue disponible, puedes ofertar otra vez.',
      { type: 'bid_expired', orderId: bid.order_id },
    ).catch(() => {})
  }
  console.log(`[Bids] ${expired.length} oferta(s) vencida(s)`)
  return expired.length
}

/**
 * Retira las ofertas de repartidores que acaban de salir de línea.
 *
 * Lo llama el barrido de presencia con los ids que apagó: una oferta de alguien
 * que dejó de reportar posición no se puede elegir —el cliente se comería un
 * rechazo en la cara— y tampoco tiene sentido dejarla ocupando la lista.
 */
export async function withdrawBidsOfOfflineDrivers(driverIds: string[]): Promise<number> {
  const withdrawn = await withdrawBidsOfDrivers(driverIds)
  if (withdrawn.length === 0) return 0
  announceGone(withdrawn, 'withdrawn')
  console.log(`[Bids] ${withdrawn.length} oferta(s) retirada(s) por repartidor fuera de línea`)
  return withdrawn.length
}

export function startBidSweep(): NodeJS.Timeout {
  const timer = setInterval(() => {
    sweepExpiredBids().catch((err) => console.error('[Bids] sweep error:', err))
  }, SWEEP_INTERVAL_MS)

  timer.unref()
  return timer
}
