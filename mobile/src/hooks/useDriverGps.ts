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

// watchPositionAsync dispara por tiempo O por distancia (cada 10 m), así que en
// moto puede emitir varias veces por segundo. El histórico no necesita ese
// detalle: un punto cada 30 s alcanza para reconstruir el recorrido.
const HISTORY_INTERVAL_MS = 30000

// Sin permiso o sin fix del GPS, el hook se queda en `disconnected` con
// `currentLocation` en null. Nunca inventa una posición: la que devuelve acá
// termina persistida en el servidor y alimentando "repartidores cerca".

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
      // Ojo: acá NO se toca la disponibilidad. Antes había un
      // `setOnlineStatus(false, PIURA_CENTER)` que, al terminar una entrega,
      // sacaba de línea al repartidor sin decírselo —su interruptor seguía en
      // "En línea"— y de paso le machacaba la última posición con el centro de
      // Piura. Quién está disponible lo decide el interruptor de la pantalla de
      // inicio, y nada más.
      return
    }

    let subscription: Location.LocationSubscription | null = null
    let cancelled = false

    const start = async () => {
      const { status: permStatus } = await Location.requestForegroundPermissionsAsync()
      if (permStatus !== 'granted' || cancelled) {
        setStatus('disconnected')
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
        // Sin fix inicial no se inventa una posición: `watchPositionAsync` da la
        // suya en cuanto el GPS enganche. Antes se emitía `PIURA_CENTER`, que se
        // guardaba en el servidor como si el repartidor estuviera en el centro
        // de la ciudad y falseaba las distancias de "repartidores cerca".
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
