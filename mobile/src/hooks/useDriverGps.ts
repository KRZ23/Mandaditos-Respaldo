import { useState, useEffect, useRef } from 'react'
import type { Coordinates } from '../types'
import { gpsService } from '../services'

type ConnectionStatus = 'connected' | 'disconnected'

interface UseDriverGpsOptions {
  isActive: boolean
  orderId?: string | null
  onLocationChange?: (coords: Coordinates) => void
  sendLocation?: (coords: Coordinates) => void
}

interface UseDriverGpsResult {
  currentLocation: Coordinates | null
  status: ConnectionStatus
  route: Coordinates[]
}

const GPS_INTERVAL_MS = 7000

// Fallback location: Piura center
const PIURA_CENTER: Coordinates = { latitude: -5.1945, longitude: -80.6328 }

export function useDriverGps({ isActive, orderId, onLocationChange, sendLocation }: UseDriverGpsOptions): UseDriverGpsResult {
  const [currentLocation, setCurrentLocation] = useState<Coordinates | null>(null)
  const [status, setStatus] = useState<ConnectionStatus>('disconnected')
  const [route, setRoute] = useState<Coordinates[]>([])
  const stepRef = useRef(0)
  const orderIdRef = useRef(orderId)
  orderIdRef.current = orderId

  useEffect(() => {
    if (!isActive) {
      setStatus('disconnected')
      setCurrentLocation(null)
      setRoute([])
      stepRef.current = 0
      // Mark offline
      gpsService.setOnlineStatus(false, PIURA_CENTER).catch(() => {})
      return
    }

    setStatus('connected')

    // Mark online with fallback location
    gpsService.setOnlineStatus(true, PIURA_CENTER).catch(() => {})

    const tick = async () => {
      // Use fallback location (real expo-location integration TODO)
      const coord = PIURA_CENTER
      setCurrentLocation(coord)
      onLocationChange?.(coord)
      sendLocation?.(coord)

      // Report to backend if on active delivery
      const currentOrderId = orderIdRef.current
      if (currentOrderId) {
        gpsService
          .reportLocation(currentOrderId, coord, new Date().toISOString())
          .catch(() => {})
      }

      stepRef.current++
    }

    tick()
    const id = setInterval(tick, GPS_INTERVAL_MS)
    return () => clearInterval(id)
  }, [isActive, onLocationChange, sendLocation])

  return { currentLocation, status, route }
}
