import { useCallback, useEffect, useState } from 'react'
import { bidService } from '../services'
import type { Bid } from '../services'
import { getTrackingSocket } from '../ws/trackingSocket'
import { secondsLeft } from '../config/bids'
import type { BidGoneEvent, BidNewEvent } from '../ws/types'
import { useOfertasStore } from '../store/ofertasStore'

/**
 * Cada cuánto se descartan localmente las ofertas vencidas.
 *
 * El servidor las apaga con su propio barrido y avisa por `bid:gone`, pero ese
 * aviso puede tardar hasta medio minuto. Mientras tanto la fila seguiría ahí
 * con el botón de elegir, y tocarlo se comería un rechazo en la cara.
 */
const EXPIRY_CHECK_MS = 1000

interface UseOrderBidsResult {
  /** Ofertas vivas, precio ascendente. El orden lo pone el servidor. */
  bids: Bid[]
  /** Elige una. `false` con el motivo si el servidor la rechazó. */
  choose: (bidId: string) => Promise<{ ok: true } | { ok: false; message: string }>
  /** Vuelve a pedir la lista — tras un rechazo, para no dejar filas fantasma. */
  reload: () => void
}

/**
 * Las ofertas que recibió mi mandado (ciclo 27).
 *
 * La suscripción a la room del pedido ya la hace `useTrackingSocket` desde la
 * pantalla de espera; acá solo se escuchan los eventos, que llegan por el mismo
 * socket compartido de la app. De ahí el filtro por `orderId`: sin él, las
 * ofertas de un mandado ajeno entrarían en esta lista.
 */
export function useOrderBids(orderId: string | null, enabled: boolean): UseOrderBidsResult {
  const [bids, setBids] = useState<Bid[]>([])
  const [reloadToken, setReloadToken] = useState(0)

  const reload = useCallback(() => setReloadToken((n) => n + 1), [])

  useEffect(() => {
    if (!enabled || !orderId) {
      setBids([])
      return
    }

    let cancelled = false

    bidService
      .listForOrder(orderId)
      .then((list) => {
        if (!cancelled) setBids(list)
      })
      .catch(() => {
        // Silencioso: sin lista, la hoja muestra la espera de siempre. Lo que no
        // puede pasar es que una caída de red rompa la pantalla.
      })

    const socket = getTrackingSocket()

    const handleNew = (data: BidNewEvent) => {
      if (data.bid.orderId !== orderId) return
      setBids((current) => sortBids([...current.filter((b) => b.id !== data.bid.id), data.bid]))
    }

    const handleGone = (data: BidGoneEvent) => {
      if (data.orderId !== orderId) return
      setBids((current) => current.filter((b) => b.id !== data.bidId))
    }

    socket.on('bid:new', handleNew)
    socket.on('bid:gone', handleGone)

    // Red de seguridad local: lo que ya venció sale de la lista sin esperar al
    // barrido del servidor.
    const timer = setInterval(() => {
      setBids((current) => {
        const alive = current.filter((b) => secondsLeft(b.expiresAt) > 0)
        return alive.length === current.length ? current : alive
      })
    }, EXPIRY_CHECK_MS)

    return () => {
      cancelled = true
      socket.off('bid:new', handleNew)
      socket.off('bid:gone', handleGone)
      clearInterval(timer)
    }
  }, [orderId, enabled, reloadToken])

  const choose = useCallback(
    async (bidId: string) => {
      if (!orderId) return { ok: false as const, message: 'No hay mandado que asignar' }
      try {
        await bidService.accept(orderId, bidId)
        // Ya tiene repartidor: las demás ofertas de este pedido no deben volver
        // a aparecer en la hoja flotante al salir de esta pantalla.
        useOfertasStore.getState().olvidarPedido(orderId)
        return { ok: true as const }
      } catch (err) {
        // El servidor distingue "esa oferta venció" de "ese repartidor ya tomó
        // otro mandado", y esa diferencia es justo lo que el cliente necesita
        // para saber si esperar o elegir a otro.
        const message = (err as { message?: string })?.message ?? 'No se pudo elegir esa oferta'
        setBids((current) => current.filter((b) => b.id !== bidId))
        reload()
        return { ok: false as const, message }
      }
    },
    [orderId, reload],
  )

  return { bids, choose, reload }
}

/** Precio ascendente, empate por quien ofertó antes — igual que el servidor. */
function sortBids(list: Bid[]): Bid[] {
  return [...list].sort(
    (a, b) => a.amount - b.amount || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  )
}
