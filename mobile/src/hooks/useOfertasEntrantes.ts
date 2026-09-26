import { useEffect } from 'react'
import { getTrackingSocket } from '../ws/trackingSocket'
import { useAuthStore } from '../store/authStore'
import { useOfertasStore } from '../store/ofertasStore'
import type { BidGoneEvent, BidNewEvent } from '../ws/types'

/** Cada cuánto se sacan de la hoja las ofertas que ya vencieron. */
const PODA_MS = 1000

/**
 * Alimenta la hoja de ofertas entrantes (ciclo 69).
 *
 * Escucha los mismos `bid:new` y `bid:gone` que ya escucha la pantalla de
 * seguimiento, pero desde el `RootNavigator`: lo que cambia no es el evento,
 * es que ahora hay alguien escuchándolo en toda la app.
 *
 * Se apoya en el ciclo 68 para estar en las rooms: sin `useSeguirMisPedidos`
 * estos eventos solo llegarían con la pantalla del pedido abierta, que es
 * justo lo que se vino a arreglar.
 */
export function useOfertasEntrantes(): void {
  const token = useAuthStore((s) => s.token)
  const role = useAuthStore((s) => s.user?.role)

  useEffect(() => {
    if (!token || role !== 'CLIENT') {
      useOfertasStore.getState().reset()
      return
    }

    const socket = getTrackingSocket()
    const { agregar, quitar, podar } = useOfertasStore.getState()

    const alLlegar = (data: BidNewEvent) => agregar(data.bid)
    const alIrse = (data: BidGoneEvent) => quitar(data.orderId, data.bidId)

    socket.on('bid:new', alLlegar)
    socket.on('bid:gone', alIrse)

    // El servidor las apaga con su propio barrido, pero ese aviso puede tardar
    // medio minuto. Mientras tanto la hoja seguiría ofreciendo elegir algo que
    // ya no existe, y tocarlo se comería un rechazo en la cara.
    const timer = setInterval(podar, PODA_MS)

    return () => {
      socket.off('bid:new', alLlegar)
      socket.off('bid:gone', alIrse)
      clearInterval(timer)
    }
  }, [token, role])
}
