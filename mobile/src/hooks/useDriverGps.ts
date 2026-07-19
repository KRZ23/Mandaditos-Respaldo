import { useState, useEffect, useRef } from 'react'
import type { Coordinates } from '../types'
import { createMockDeliveryRoute } from '../lib/mockGps'

type ConnectionStatus = 'connected' | 'disconnected'

interface UseDriverGpsOptions {
  isActive: boolean
  onLocationChange?: (coords: Coordinates) => void
  sendLocation?: (coords: Coordinates) => void
}

interface UseDriverGpsResult {
  currentLocation: Coordinates | null
  status: ConnectionStatus
  route: Coordinates[]
}

const GPS_INTERVAL_MS = 7000

export function useDriverGps({ isActive, onLocationChange, sendLocation }: UseDriverGpsOptions): UseDriverGpsResult {
  const [currentLocation, setCurrentLocation] = useState<Coordinates | null>(null)
  const [status, setStatus] = useState<ConnectionStatus>('disconnected')
  const [route, setRoute] = useState<Coordinates[]>([])
  const stepRef = useRef(0)

  useEffect(() => {
    if (!isActive) {
      setStatus('disconnected')
      stepRef.current = 0
      return
    }

    setStatus('connected')
    const deliveryRoute = createMockDeliveryRoute()
    setRoute(deliveryRoute)
    stepRef.current = 0

    const tick = () => {
      const idx = Math.min(stepRef.current, deliveryRoute.length - 1)
      const coord = deliveryRoute[idx]
      setCurrentLocation(coord)
      onLocationChange?.(coord)
      sendLocation?.(coord)
      stepRef.current++
    }

    tick()
    const id = setInterval(tick, GPS_INTERVAL_MS)
    return () => clearInterval(id)
  }, [isActive, onLocationChange, sendLocation])

  return { currentLocation, status, route }
}
