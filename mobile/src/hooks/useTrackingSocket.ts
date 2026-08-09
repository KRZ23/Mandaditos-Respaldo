import { useEffect, useCallback, useState, useRef } from 'react'
import { getTrackingSocket } from '../ws/trackingSocket'
import type { Socket } from 'socket.io-client'
import type {
  ServerToClientEvents,
  ClientToServerEvents,
  DriverLocationEvent,
  OrderStatusEvent,
  OrderDeletedEvent,
  OrderReleasedEvent,
  OrderCancelledEvent,
} from '../ws/types'

type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>

interface UseTrackingSocketOptions {
  orderId?: string
  onDriverLocation?: (latitude: number, longitude: number) => void
  onOrderStatus?: (status: string) => void
  /** Orden cancelada y borrada en el servidor. */
  onOrderDeleted?: (orderId: string) => void
  /**
   * El mandado volvió a la bolsa (ciclo 38): el repartidor se cayó de él.
   *
   * Llega antes que cualquier `order:status`, y la pantalla de seguimiento se
   * queda sin nada que seguir — hay que devolver al cliente a la espera.
   */
  onOrderReleased?: (data: OrderReleasedEvent) => void
  /** Se acabó, y con el motivo. Llega justo antes de `order:deleted`. */
  onOrderCancelled?: (data: OrderCancelledEvent) => void
  enabled?: boolean
}

export function useTrackingSocket({
  orderId,
  onDriverLocation,
  onOrderStatus,
  onOrderDeleted,
  onOrderReleased,
  onOrderCancelled,
  enabled = true,
}: UseTrackingSocketOptions = {}) {
  const [isConnected, setIsConnected] = useState(false)
  const socketRef = useRef<TypedSocket | null>(null)
  const callbacksRef = useRef({
    onDriverLocation,
    onOrderStatus,
    onOrderDeleted,
    onOrderReleased,
    onOrderCancelled,
  })
  callbacksRef.current = {
    onDriverLocation,
    onOrderStatus,
    onOrderDeleted,
    onOrderReleased,
    onOrderCancelled,
  }

  useEffect(() => {
    if (!enabled) return

    const socket = getTrackingSocket()
    socketRef.current = socket

    setIsConnected(socket.connected)

    const handleConnect = () => {
      setIsConnected(true)
      if (orderId) {
        socket.emit('client:subscribe', { orderId })
      }
    }
    const handleDisconnect = () => {
      setIsConnected(false)
    }
    // El socket es uno solo para toda la app, así que sus eventos llegan a
    // TODOS los consumidores del hook. Sin este filtro, un evento de un pedido
    // ajeno dispara los callbacks de quien está mirando otro:
    //
    //   · La pantalla de espera recibía el `order:status` del pedido que se
    //     estaba siguiendo en otra pestaña, lo leía como "ya lo aceptaron",
    //     borraba el borrador y navegaba. El mandado seguía esperando en el
    //     servidor y aparecía en la lista, pero desaparecía del mapa.
    //   · Lo mismo con `order:deleted`: cancelar un pedido sacaba de la espera
    //     a otro que no tenía nada que ver.
    //
    // Cada evento trae su `orderId`; comparar es todo lo que hacía falta.
    const isForThisOrder = (eventOrderId: string | null) =>
      !orderId || eventOrderId === orderId

    const handleDriverLocation = (data: DriverLocationEvent) => {
      // `orderId: null` es GPS de un repartidor sin pedido asignado. Antes se
      // dejaba pasar, y como el servidor lo difundía a todos, el mapa del
      // cliente podía terminar pintando a un repartidor que no era el suyo.
      // El servidor ya no lo difunde; acá se descarta igual, porque quien mira
      // un pedido concreto no tiene nada que hacer con la posición de otro.
      if (!isForThisOrder(data.orderId)) return
      callbacksRef.current.onDriverLocation?.(data.latitude, data.longitude)
    }
    const handleOrderStatus = (data: OrderStatusEvent) => {
      if (!isForThisOrder(data.orderId)) return
      callbacksRef.current.onOrderStatus?.(data.status)
    }
    const handleOrderDeleted = (data: OrderDeletedEvent) => {
      if (!isForThisOrder(data.orderId)) return
      callbacksRef.current.onOrderDeleted?.(data.orderId)
    }

    const handleOrderReleased = (data: OrderReleasedEvent) => {
      if (!isForThisOrder(data.orderId)) return
      callbacksRef.current.onOrderReleased?.(data)
    }
    const handleOrderCancelled = (data: OrderCancelledEvent) => {
      if (!isForThisOrder(data.orderId)) return
      callbacksRef.current.onOrderCancelled?.(data)
    }

    socket.on('connect', handleConnect)
    socket.on('disconnect', handleDisconnect)
    socket.on('driver:location', handleDriverLocation)
    socket.on('order:status', handleOrderStatus)
    socket.on('order:deleted', handleOrderDeleted)
    socket.on('order:released', handleOrderReleased)
    socket.on('order:cancelled', handleOrderCancelled)

    if (orderId && socket.connected) {
      socket.emit('client:subscribe', { orderId })
    }

    return () => {
      socket.off('connect', handleConnect)
      socket.off('disconnect', handleDisconnect)
      socket.off('driver:location', handleDriverLocation)
      socket.off('order:status', handleOrderStatus)
      socket.off('order:deleted', handleOrderDeleted)
      socket.off('order:released', handleOrderReleased)
      socket.off('order:cancelled', handleOrderCancelled)
    }
  }, [orderId, enabled])

  const emit = useCallback((event: string, payload: Record<string, unknown>) => {
    socketRef.current?.emit(event as any, payload as any)
  }, [])

  const reportLocation = useCallback((latitude: number, longitude: number) => {
    socketRef.current?.emit('driver:gps', { latitude, longitude, orderId })
  }, [orderId])

  const reportStatus = useCallback((status: string) => {
    if (orderId) {
      socketRef.current?.emit('driver:status', { orderId, status })
    }
  }, [orderId])

  return { isConnected, emit, reportLocation, reportStatus }
}
