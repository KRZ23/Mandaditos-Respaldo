// Avisos in-app para hitos de estado, ofertas y chat (ciclo 32).
//
// Los errores ya avisan por `notifyError` en stores y servicios (ciclo 29).
// Lo que faltaba era darle voz a los eventos de socket: el cliente se enteraba
// de que su mandado estaba en camino solo si abría el seguimiento, y el
// repartidor de que ganó o perdió por la tarjeta de la lista. Estos avisos
// viajan por el mismo canal (FeedbackOverlay), así que no rompen el estilo.

import { useEffect } from 'react'
import { getTrackingSocket } from '../ws/trackingSocket'
import { useAuthStore } from '../store/authStore'
import { useOrderStore } from '../store/orderStore'
import { notify } from '../store/feedbackStore'
import { formatCurrency } from '../utils'
import type {
  BidAcceptedEvent,
  BidNewEvent,
  BidRejectedEvent,
  OrderDeletedEvent,
  OrderStatusEvent,
} from '../ws/types'

/** Por qué se cayó la oferta. La tarjeta ya lo dice; acá es lo que el usuario ve si no está mirando la lista. */
const BID_REJECTED_REASON: Record<BidRejectedEvent['reason'], string> = {
  other_driver: 'Otro repartidor fue elegido para ese mandado',
  expired: 'Tu oferta venció antes de que el cliente decidiera',
  busy: 'Quedaste descartado por tener una entrega en curso',
}

export function useAppNotifications() {
  useEffect(() => {
    const socket = getTrackingSocket()

    // Solo el cliente recibe `order:status`: el repartidor no entra en la room
    // del pedido. Y solo interesan los hitos: los estados intermedios
    // (llegada al recojo, encargo recogido) son parte del avance que la
    // pantalla de seguimiento ya muestra por pasos.
    const handleOrderStatus = (data: OrderStatusEvent) => {
      if (useAuthStore.getState().user?.role !== 'CLIENT') return
      if (data.status === 'ASSIGNED') {
        notify.info('Repartidor asignado', 'Tu mandado ya tiene repartidor')
      } else if (data.status === 'IN_TRANSIT') {
        notify.info('Repartidor en camino', 'Tu mandado va hacia la entrega')
      } else if (data.status === 'DELIVERED') {
        notify.success('Mandado entregado', 'Confirma la entrega para cerrar el pedido')
      }
    }

    const handleBidNew = (data: BidNewEvent) => {
      if (useAuthStore.getState().user?.role !== 'CLIENT') return
      notify.info(
        'Nueva oferta',
        `Un repartidor propuso ${formatCurrency(data.bid.amount)} por tu mandado`,
      )
    }

    const handleBidAccepted = (_data: BidAcceptedEvent) => {
      if (useAuthStore.getState().user?.role !== 'DRIVER') return
      notify.success('¡Te eligieron!', 'Ve al punto de recojo de tu mandado')
    }

    const handleBidRejected = (data: BidRejectedEvent) => {
      if (useAuthStore.getState().user?.role !== 'DRIVER') return
      notify.info('Tu oferta no fue elegida', BID_REJECTED_REASON[data.reason])
    }

    const handleOrderDeleted = (data: OrderDeletedEvent) => {
      const role = useAuthStore.getState().user?.role
      if (role === 'DRIVER') {
        // La room `drivers` recibe la cancelación de TODOS los mandados, también
        // los que el repartidor solo vio en la lista. Avisar de cada uno sería
        // ruido: solo importa el que está en curso.
        const activeOrderId = useOrderStore.getState().activeOrder?.id
        if (data.orderId !== activeOrderId) return
        notify.warning('Mandado cancelado', 'El cliente canceló el mandado en curso')
      } else if (role === 'CLIENT') {
        notify.warning('Mandado cancelado', 'Tu mandado fue cancelado')
      }
    }

    // Plan 92: la promo de un pedido de Courier venció sin pagar. Se avisa esté
    // donde esté; la pantalla de pago, si está abierta, ya actualizó el monto.
    const handlePromoExpired = (data: { orderId: string; amount: number }) => {
      if (useAuthStore.getState().user?.role !== 'CLIENT') return
      notify.warning(
        'La promoción venció',
        `Tu pedido ahora cuesta S/ ${data.amount.toFixed(2)}. Págalo para que el local lo prepare.`,
      )
    }

    socket.on('order:status', handleOrderStatus)
    socket.on('bid:new', handleBidNew)
    socket.on('bid:accepted', handleBidAccepted)
    socket.on('bid:rejected', handleBidRejected)
    socket.on('order:deleted', handleOrderDeleted)
    socket.on('order:promo-expired', handlePromoExpired)

    return () => {
      socket.off('order:status', handleOrderStatus)
      socket.off('bid:new', handleBidNew)
      socket.off('bid:accepted', handleBidAccepted)
      socket.off('bid:rejected', handleBidRejected)
      socket.off('order:deleted', handleOrderDeleted)
      socket.off('order:promo-expired', handlePromoExpired)
    }
  }, [])
}
