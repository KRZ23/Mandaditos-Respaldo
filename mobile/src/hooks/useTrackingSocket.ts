import { useEffect, useCallback, useState, useRef } from 'react'
import { getTrackingSocket } from '../ws/trackingSocket'
import type { Socket } from 'socket.io-client'
import type { ServerToClientEvents, ClientToServerEvents, DriverLocationEvent, OrderStatusEvent, OrderDeletedEvent } from '../ws/types'

type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>

interface UseTrackingSocketOptions {
  orderId?: string
  onDriverLocation?: (latitude: number, longitude: number) => void
  onOrderStatus?: (status: string) => void
  /** Orden cancelada y borrada en el servidor. */
  onOrderDeleted?: (orderId: string) => void
  enabled?: boolean
}

export function useTrackingSocket({
  orderId,
  onDriverLocation,
  onOrderStatus,
  onOrderDeleted,
  enabled = true,
}: UseTrackingSocketOptions = {}) {
  const [isConnected, setIsConnected] = useState(false)
  const socketRef = useRef<TypedSocket | null>(null)
  const callbacksRef = useRef({ onDriverLocation, onOrderStatus, onOrderDeleted })
  callbacksRef.current = { onDriverLocation, onOrderStatus, onOrderDeleted }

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
    const handleDriverLocation = (data: DriverLocationEvent) => {
      callbacksRef.current.onDriverLocation?.(data.latitude, data.longitude)
    }
    const handleOrderStatus = (data: OrderStatusEvent) => {
      callbacksRef.current.onOrderStatus?.(data.status)
    }
    const handleOrderDeleted = (data: OrderDeletedEvent) => {
      callbacksRef.current.onOrderDeleted?.(data.orderId)
    }

    socket.on('connect', handleConnect)
    socket.on('disconnect', handleDisconnect)
    socket.on('driver:location', handleDriverLocation)
    socket.on('order:status', handleOrderStatus)
    socket.on('order:deleted', handleOrderDeleted)

    if (orderId && socket.connected) {
      socket.emit('client:subscribe', { orderId })
    }

    return () => {
      socket.off('connect', handleConnect)
      socket.off('disconnect', handleDisconnect)
      socket.off('driver:location', handleDriverLocation)
      socket.off('order:status', handleOrderStatus)
      socket.off('order:deleted', handleOrderDeleted)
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
