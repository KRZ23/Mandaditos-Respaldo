import { useState, useEffect, useRef } from 'react'
import type { Coordinates, Order } from '../types'
import { useTrackingSocket } from './useTrackingSocket'

type ConnectionStatus = 'connected' | 'disconnected'

interface DriverInfo {
  driverId: string
  firstName: string
  lastName: string
}

interface UseClientTrackingResult {
  driverLocation: Coordinates | null
  driverInfo: DriverInfo | null
  connectionStatus: ConnectionStatus
  lastUpdateAgo: number | null
  route: Coordinates[]
  currentStep: number
}

export function useClientTracking(order: Order | null | undefined): UseClientTrackingResult {
  const isActive = !!order && order.status !== 'COMPLETED_CONFIRMED' && order.status !== 'CANCELLED'
  const [driverLocation, setDriverLocation] = useState<Coordinates | null>(null)
  const [route, setRoute] = useState<Coordinates[]>([])
  const [lastUpdateAgo, setLastUpdateAgo] = useState<number | null>(null)
  const lastUpdateRef = useRef<number | null>(null)

  const { isConnected } = useTrackingSocket({
    orderId: order?.id,
    enabled: isActive,
    onDriverLocation: (latitude, longitude) => {
      const coord = { latitude, longitude }
      setDriverLocation(coord)
      setRoute((prev) => [...prev, coord])
      lastUpdateRef.current = Date.now()
      setLastUpdateAgo(0)
    },
  })

  useEffect(() => {
    if (!isActive) {
      setDriverLocation(null)
      setRoute([])
      lastUpdateRef.current = null
      setLastUpdateAgo(null)
    }
  }, [isActive])

  useEffect(() => {
    const id = setInterval(() => {
      if (lastUpdateRef.current) {
        setLastUpdateAgo(Math.floor((Date.now() - lastUpdateRef.current) / 1000))
      }
    }, 10000)
    return () => clearInterval(id)
  }, [])

  const driverInfo: DriverInfo | null =
    isActive && order?.driverId
      ? {
          driverId: order.driverId,
          firstName: order.driverName?.split(' ')[0] ?? 'Repartidor',
          lastName: order.driverName?.split(' ').slice(1).join(' ') ?? '',
        }
      : null

  return {
    driverLocation,
    driverInfo,
    connectionStatus: isConnected ? 'connected' : 'disconnected',
    lastUpdateAgo,
    route,
    currentStep: Math.max(route.length - 1, 0),
  }
}
