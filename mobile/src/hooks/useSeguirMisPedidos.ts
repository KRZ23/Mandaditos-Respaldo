import { useEffect } from 'react'
import { AppState } from 'react-native'
import { orderService } from '../services'
import { useAuthStore } from '../store/authStore'
import { dejarDePedido, getTrackingSocket, seguirPedido } from '../ws/trackingSocket'
import { useOfertasStore } from '../store/ofertasStore'
import type { OrderStatus } from '../types'
import type { OrderStatusEvent } from '../ws/types'

/**
 * Seguir mis pedidos en curso desde que arranca la app (ciclo 68).
 *
 * El servidor manda `bid:new` solo a la room del pedido, y hasta acá la única
 * que se unía era la pantalla de seguimiento. Quien pagaba en Courier y volvía
 * a la portada no recibía ni la lista de ofertas ni el aviso de "Nueva oferta"
 * —que escucha ese mismo evento por ese mismo socket—, así que la oferta se
 * vencía sin que nadie la mirara.
 *
 * Con esto el cliente está en las rooms de todos sus pedidos abiertos esté
 * donde esté dentro de la app. La pantalla de seguimiento sigue suscribiéndose
 * por su cuenta y no molesta: unirse dos veces a la misma room no hace nada.
 */

/** Un pedido deja de importar cuando se cierra o se cancela. */
const CERRADOS: OrderStatus[] = ['COMPLETED_CONFIRMED', 'CANCELLED']

export function useSeguirMisPedidos(): void {
  const token = useAuthStore((s) => s.token)
  const role = useAuthStore((s) => s.user?.role)

  useEffect(() => {
    // Solo el cliente: el repartidor entra a la room del pedido que acepta, y
    // el comercio tiene la suya propia (`merchant:join`).
    if (!token || role !== 'CLIENT') return

    let vivo = true

    const engancharPendientes = async () => {
      try {
        const pedidos = await orderService.list()
        if (!vivo) return
        const { registrarRubro } = useOfertasStore.getState()
        for (const pedido of pedidos) {
          if (CERRADOS.includes(pedido.status)) continue
          seguirPedido(pedido.id)
          // Ciclo 69: la hoja de ofertas necesita saber si mandarlo al
          // seguimiento de Courier o al de mandados.
          registrarRubro(pedido.id, pedido.orderKind)
        }
      } catch {
        // Silencioso: sin esto la app funciona igual, solo que las ofertas
        // vuelven a verse únicamente desde la pantalla de seguimiento. No es
        // motivo para molestar a nadie con un error.
      }
    }

    void engancharPendientes()

    // Un pedido que terminó ya no tiene nada que contar, y quedarse en su room
    // haría que el socket pidiera unirse a ella en cada reconexión para
    // siempre.
    const socket = getTrackingSocket()
    const alCambiarEstado = (data: OrderStatusEvent) => {
      if (CERRADOS.includes(data.status as OrderStatus)) {
        dejarDePedido(data.orderId)
        useOfertasStore.getState().olvidarPedido(data.orderId)
      }
    }
    socket.on('order:status', alCambiarEstado)

    // Al volver del segundo plano: mientras la app estuvo dormida pudo
    // crearse un pedido desde otro lado, o pudo cerrarse alguno.
    const suscripcionApp = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') void engancharPendientes()
    })

    return () => {
      vivo = false
      socket.off('order:status', alCambiarEstado)
      suscripcionApp.remove()
    }
  }, [token, role])
}
