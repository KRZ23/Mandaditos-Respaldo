import { useEffect, useCallback, useState, useRef } from 'react'
import { getTrackingSocket } from '../ws/trackingSocket'
import type { Socket } from 'socket.io-client'
import type { ServerToClientEvents, ClientToServerEvents } from '../ws/types'

type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>

interface UseTrackingSocketOptions {
  orderId?: string
  onDriverLocation?: (latitude: number, longitude: number) => void
  onOrderStatus?: (status: string) => void
  enabled?: boolean
}

export function useTrackingSocket({
  orderId,
  onDriverLocation,
  onOrderStatus,
  enabled = true,
}: UseTrackingSocketOptions = {}) {
  const [isConnected, setIsConnected] = useState(false)
  const socketRef = useRef<TypedSocket | null>(null)
  const callbacksRef = useRef({ onDriverLocation, onOrderStatus })
  callbacksRef.current = { onDriverLocation, onOrderStatus }

  useEffect(() => {
    if (!enabled) return

    const socket = getTrackingSocket()
    socketRef.current = socket

    setIsConnected(socket.connected)

    socket.on('connect', () => {
      setIsConnected(true)
      if (orderId) {
        socket.emit('client:subscribe', { orderId })
      }
    })

    socket.on('disconnect', () => {
      setIsConnected(false)
    })

    socket.on('driver:location', (data) => {
      callbacksRef.current.onDriverLocation?.(data.latitude, data.longitude)
    })

    socket.on('order:status', (data) => {
      callbacksRef.current.onOrderStatus?.(data.status)
    })

    if (orderId && socket.connected) {
      socket.emit('client:subscribe', { orderId })
    }

    return () => {
      socket.off('connect')
      socket.off('disconnect')
      socket.off('driver:location')
      socket.off('order:status')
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
