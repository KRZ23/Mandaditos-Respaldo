import { useState, useEffect, useRef } from 'react'
import * as Location from 'expo-location'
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

// Fallback location: Piura center — solo si se niega el permiso o falla el GPS del dispositivo
const PIURA_CENTER: Coordinates = { latitude: -5.1945, longitude: -80.6328 }

export function useDriverGps({ isActive, orderId, onLocationChange, sendLocation }: UseDriverGpsOptions): UseDriverGpsResult {
  const [currentLocation, setCurrentLocation] = useState<Coordinates | null>(null)
  const [status, setStatus] = useState<ConnectionStatus>('disconnected')
  const [route, setRoute] = useState<Coordinates[]>([])
  const orderIdRef = useRef(orderId)
  orderIdRef.current = orderId

  useEffect(() => {
    if (!isActive) {
      setStatus('disconnected')
      setCurrentLocation(null)
      setRoute([])
      gpsService.setOnlineStatus(false, PIURA_CENTER).catch(() => {})
      return
    }

    let subscription: Location.LocationSubscription | null = null
    let cancelled = false

    const start = async () => {
      const { status: permStatus } = await Location.requestForegroundPermissionsAsync()
      if (permStatus !== 'granted' || cancelled) {
        setStatus('disconnected')
        gpsService.setOnlineStatus(true, PIURA_CENTER).catch(() => {})
        return
      }

      setStatus('connected')

      const emit = (coord: Coordinates) => {
        if (cancelled) return
        setCurrentLocation(coord)
        setRoute((prev) => [...prev, coord])
        onLocationChange?.(coord)
        sendLocation?.(coord)

        gpsService.setOnlineStatus(true, coord).catch(() => {})

        const currentOrderId = orderIdRef.current
        if (currentOrderId) {
          gpsService
            .reportLocation(currentOrderId, coord, new Date().toISOString())
            .catch(() => {})
        }
      }

      try {
        const initial = await Location.getCurrentPositionAsync({})
        emit({ latitude: initial.coords.latitude, longitude: initial.coords.longitude })
      } catch {
        emit(PIURA_CENTER)
      }

      subscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.High,
          timeInterval: GPS_INTERVAL_MS,
          distanceInterval: 10,
        },
        (loc) => emit({ latitude: loc.coords.latitude, longitude: loc.coords.longitude })
      )
    }

    start()

    return () => {
      cancelled = true
      subscription?.remove()
    }
  }, [isActive, onLocationChange, sendLocation])

  return { currentLocation, status, route }
}
