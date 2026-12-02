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
import { useOfertasStore } from '../store/ofertasStore'
import { useBidStore } from '../store/bidStore'
import type {
  BidAcceptedEvent,
  BidNewEvent,
  BidRejectedEvent,
  OrderCancelledEvent,
  OrderDeletedEvent,
  OrderReleasedEvent,
  OrderStatusEvent,
  StaleWarningEvent,
} from '../ws/types'

/** Minutos que faltan hasta `iso`, nunca menos de 1 (un aviso de "0 min" no se entiende). */
const minutosHasta = (iso: string) =>
  Math.max(1, Math.round((new Date(iso).getTime() - Date.now()) / 60_000))

/** Por qué se cayó la oferta. La tarjeta ya lo dice; acá es lo que el usuario ve si no está mirando la lista. */
const BID_REJECTED_REASON: Record<BidRejectedEvent['reason'], string> = {
  other_driver: 'Otro repartidor fue elegido para ese mandado',
  expired: 'Tu oferta venció antes de que el cliente decidiera',
  busy: 'Quedaste descartado por tener una entrega en curso',
  client_rejected: 'El cliente rechazó tu oferta. Puedes ofertar otro precio.',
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
      if (data.courierReady) {
        notify.success('Tu pedido está listo', 'Confirma la entrega en el mapa, ofrece tu precio y elige repartidor.')
      } else if (data.status === 'ASSIGNED') {
        notify.info('Repartidor asignado', 'Ya va hacia el punto de recojo')
      } else if (data.status === 'ARRIVED_TO_PICKUP' || data.status === 'PICKED_UP') {
        notify.info('Tu repartidor está en el recojo', 'En breve sale hacia la entrega')
      } else if (data.status === 'IN_TRANSIT') {
        notify.info('Repartidor en camino', 'Ya va hacia la entrega')
      } else if (data.status === 'ARRIVED_TO_DROPOFF') {
        notify.success('Tu repartidor llegó', 'Sal a recibirlo. Genera el código de entrega y díctaselo en persona')
      } else if (data.status === 'DELIVERED') {
        // Solo pedidos de antes del 2026-11-12: los nuevos se cierran directo.
        notify.success('Entregado', 'Confirma la entrega para cerrar el pedido')
      } else if (data.status === 'COMPLETED_CONFIRMED') {
        notify.success('Entregado', '¡Gracias por usar Mandaditos!')
      }
    }

    const handleBidNew = (data: BidNewEvent) => {
      if (useAuthStore.getState().user?.role !== 'CLIENT') return
      // En Courier lo que se reparte es un pedido de comida, no un mandado.
      const esComida = useOfertasStore.getState().rubroPorPedido[data.bid.orderId] === 'MERCHANT'
      notify.info(
        'Nueva oferta',
        `Un repartidor propuso ${formatCurrency(data.bid.amount)} por ${esComida ? 'el reparto de tu pedido' : 'tu mandado'}`,
      )
    }

    const handleBidAccepted = (data: BidAcceptedEvent) => {
      if (useAuthStore.getState().user?.role !== 'DRIVER') return
      // Con el nombre del comercio, el repartidor que lo conoce sale sin mirar el mapa.
      notify.success(
        '¡Te eligieron!',
        data.merchantName ? `Ve a recoger el pedido a ${data.merchantName}` : 'Ve al punto de recojo de tu mandado',
      )
    }

    const handleBidRejected = (data: BidRejectedEvent) => {
      if (useAuthStore.getState().user?.role !== 'DRIVER') return
      // El rechazo del cliente se dice tal cual, en ámbar: no es "no te
      // eligieron", es que no le sirvió el precio.
      if (data.reason === 'client_rejected') {
        notify.warning('El cliente rechazó tu oferta', BID_REJECTED_REASON.client_rejected)
        return
      }
      notify.info('Tu oferta no fue elegida', BID_REJECTED_REASON[data.reason])
    }

    // 2026-12-01: el repartidor tiene que saber que la cancelación fue del
    // cliente, y por qué si lo eligió. Antes el mandado se le iba de la lista
    // (o de la entrega) y parecía que la app lo había cancelado sola. Llega por
    // la room del pedido y por la suya: se avisa una vez.
    const canceladosAvisados = new Set<string>()
    const handleOrderCancelled = (data: OrderCancelledEvent) => {
      if (useAuthStore.getState().user?.role !== 'DRIVER') return
      if (canceladosAvisados.has(data.orderId)) return
      const esMiEntrega = useOrderStore.getState().activeOrder?.id === data.orderId
      const teniaOferta = !!useBidStore.getState().byOrderId[data.orderId]
      if (!esMiEntrega && !teniaOferta) return
      canceladosAvisados.add(data.orderId)
      if (teniaOferta) useBidStore.getState().clear(data.orderId)
      // Con el encargo encima, `ActiveDeliveryScreen` ya abre su diálogo.
      if (data.reason === 'CLIENTE_DESISTIO_CON_ENCARGO') return
      const porCliente = data.reason.startsWith('CLIENTE_DESISTIO')
      const motivo = data.motivo ? ` Motivo: ${data.motivo}.` : ''
      notify.warning(
        porCliente ? 'El cliente canceló el mandado' : 'Mandado cancelado',
        esMiEntrega
          ? `Ya no tienes que hacer esta entrega.${motivo}`
          : `Tu oferta ya no corre.${motivo}`,
      )
    }

    const handleOrderDeleted = (data: OrderDeletedEvent) => {
      const role = useAuthStore.getState().user?.role
      if (role === 'DRIVER') {
        // La room `drivers` recibe la cancelación de TODOS los mandados, también
        // los que el repartidor solo vio en la lista. Avisar de cada uno sería
        // ruido: solo importa el que está en curso. Si ya llegó el
        // `order:cancelled`, ese aviso (con el motivo) basta.
        const activeOrderId = useOrderStore.getState().activeOrder?.id
        if (data.orderId !== activeOrderId || canceladosAvisados.has(data.orderId)) return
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
        `Tu pedido ahora cuesta S/\u00A0${data.amount.toFixed(2)}. Págalo para que el local lo prepare.`,
      )
    }

    // 2026-11-09: el repartidor no avanza y el barrido está por quitarle el
    // mandado. Antes nadie se enteraba hasta que pasaba.
    const handleStaleWarning = (data: StaleWarningEvent) => {
      const role = useAuthStore.getState().user?.role
      const min = minutosHasta(data.releaseAt)
      // El pedido guarda el plazo: así la franja de la pantalla lo cuenta igual.
      useOrderStore.getState().patchOrder(data.orderId, {
        releaseAt: data.releaseAt,
        releaseWarnAt: new Date().toISOString(),
      })
      if (role === 'DRIVER') {
        notify.error(
          data.reason === 'offline' ? 'No recibimos tu ubicación' : 'No estás avanzando al recojo',
          data.reason === 'offline'
            ? `Activa el GPS. En ${min} min el mandado vuelve a la lista y cuenta como abandono.`
            : `Sigue hacia el recojo. Si en ${min} min no te acercas, el mandado vuelve a la lista y cuenta como abandono.`,
        )
      } else if (role === 'CLIENT') {
        notify.warning(
          'Tu repartidor no avanza',
          `Si en ${min} min no se acerca al recojo, buscaremos otro repartidor. No tienes que hacer nada.`,
        )
      }
    }

    // 2026-11-12: volvió a acercarse al recojo. El aviso anterior ya no corre,
    // y la franja roja tiene que irse sola, sin esperar a otra lectura.
    const handleStaleCleared = (data: { orderId: string }) => {
      useOrderStore.getState().patchOrder(data.orderId, { releaseAt: null, releaseWarnAt: null })
    }

    // Volvió a la lista. Va acá y no en el seguimiento: el cliente puede estar
    // en el mapa, en Courier o en otra pantalla, y antes no se enteraba.
    const handleReleased = (data: OrderReleasedEvent) => {
      if (useAuthStore.getState().user?.role !== 'CLIENT') return
      notify.warning(
        data.isHandoff ? 'Tu repartidor tuvo un percance' : 'Cambiamos de repartidor',
        data.isHandoff
          ? 'Buscamos a otro para que recoja tu encargo donde quedó. Tu mandado sigue en pie.'
          : data.reason === 'DRIVER_INACTIVO'
            ? 'El anterior no llegó al recojo a tiempo. Ya estamos ofreciendo tu mandado a otros repartidores.'
            : 'Ya estamos ofreciendo tu mandado a los demás repartidores.',
      )
    }

    socket.on('order:status', handleOrderStatus)
    socket.on('order:stale-warning', handleStaleWarning)
    socket.on('delivery:stale-warning', handleStaleWarning)
    socket.on('order:stale-cleared', handleStaleCleared)
    socket.on('delivery:stale-cleared', handleStaleCleared)
    socket.on('order:released', handleReleased)
    socket.on('bid:new', handleBidNew)
    socket.on('bid:accepted', handleBidAccepted)
    socket.on('bid:rejected', handleBidRejected)
    socket.on('order:cancelled', handleOrderCancelled)
    socket.on('order:deleted', handleOrderDeleted)
    socket.on('order:promo-expired', handlePromoExpired)

    return () => {
      socket.off('order:status', handleOrderStatus)
      socket.off('order:stale-warning', handleStaleWarning)
      socket.off('delivery:stale-warning', handleStaleWarning)
      socket.off('order:stale-cleared', handleStaleCleared)
      socket.off('delivery:stale-cleared', handleStaleCleared)
      socket.off('order:released', handleReleased)
      socket.off('bid:new', handleBidNew)
      socket.off('bid:accepted', handleBidAccepted)
      socket.off('bid:rejected', handleBidRejected)
      socket.off('order:cancelled', handleOrderCancelled)
      socket.off('order:deleted', handleOrderDeleted)
      socket.off('order:promo-expired', handlePromoExpired)
    }
  }, [])
}
