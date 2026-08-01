import { useState, useEffect, useRef } from 'react'
import * as Location from 'expo-location'
import type { Coordinates } from '../types'
import { gpsService } from '../services'
import { PIURA_CENTER } from '../components/MapViewSafe'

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

// watchPositionAsync dispara por tiempo O por distancia (cada 10 m), así que en
// moto puede emitir varias veces por segundo. El histórico no necesita ese
// detalle: un punto cada 30 s alcanza para reconstruir el recorrido.
const HISTORY_INTERVAL_MS = 30000

// El fallback (`PIURA_CENTER`) solo entra si se niega el permiso o falla el GPS
// del dispositivo.

export function useDriverGps({ isActive, orderId, onLocationChange, sendLocation }: UseDriverGpsOptions): UseDriverGpsResult {
  const [currentLocation, setCurrentLocation] = useState<Coordinates | null>(null)
  const [status, setStatus] = useState<ConnectionStatus>('disconnected')
  const [route, setRoute] = useState<Coordinates[]>([])
  const orderIdRef = useRef(orderId)
  orderIdRef.current = orderId
  const lastHistoryAt = useRef(0)

  useEffect(() => {
    if (!isActive) {
      setStatus('disconnected')
      setCurrentLocation(null)
      setRoute([])
      // Así el primer punto de la próxima entrega se registra sin esperar.
      lastHistoryAt.current = 0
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

      // Algunos fixes de Android llegan con NaN/Infinity (o 0,0 antes de fijar
      // satélite). Si uno entra al rastro, el LineString queda con geometría
      // inválida y MapLibre tira "Invalid geometry in line layer" en cada
      // render. Puntos inválidos se descartan en silencio.
      const isValid = (c: Coordinates): boolean =>
        Number.isFinite(c.latitude) &&
        Number.isFinite(c.longitude) &&
        c.latitude >= -90 &&
        c.latitude <= 90 &&
        c.longitude >= -180 &&
        c.longitude <= 180

      const emit = (coord: Coordinates) => {
        if (cancelled || !isValid(coord)) return
        setCurrentLocation(coord)
        setRoute((prev) => [...prev, coord])
        onLocationChange?.(coord)
        // El socket ya persiste la última posición del lado del servidor
        // (throttleada), así que no hace falta un POST /gps/online por tick.
        sendLocation?.(coord)

        const currentOrderId = orderIdRef.current
        const now = Date.now()
        if (currentOrderId && now - lastHistoryAt.current >= HISTORY_INTERVAL_MS) {
          lastHistoryAt.current = now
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
