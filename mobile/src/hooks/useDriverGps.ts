import { useState, useEffect, useRef } from 'react'
import { AppState } from 'react-native'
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

/**
 * Cuánto tiene que moverse el repartidor para que se emita una posición nueva.
 *
 * Es lo que manda de verdad: `watchPositionAsync` dispara por tiempo O por
 * distancia, y en moto la distancia se cumple mucho antes que los 7 s. A 30 km/h
 * son ~8 m/s, así que con 10 m salía más de una emisión por segundo, cada una
 * con su callback en JS y su viaje por el socket.
 *
 * A 20 m se reparte a la mitad. El punto en el mapa del cliente se mueve a
 * saltos más largos; el recorrido que se dibuja apenas cambia, porque en calle
 * dos puntos cada 20 m siguen describiendo la misma línea.
 */
const GPS_DISTANCE_M = 20

/**
 * Cada cuánto se reenvía la última posición aunque el repartidor no se mueva.
 *
 * `watchPositionAsync` con `distanceInterval` solo dispara cuando hay
 * desplazamiento, así que quien espera la comida en el local, hace cola o está
 * en un semáforo deja de reportar. El servidor apaga a los cinco minutos sin
 * noticias (`DRIVER_STALE_MINUTES`), y el repartidor aparecía desconectado
 * justo mientras trabajaba.
 *
 * Dos minutos deja margen de sobra frente a ese corte sin cargar la red: es el
 * mismo punto, no una lectura nueva del GPS.
 */
const HEARTBEAT_MS = 120_000

// watchPositionAsync dispara por tiempo O por distancia, así que en moto puede
// emitir varias veces por minuto. El histórico no necesita ese detalle: un punto
// cada 30 s alcanza para reconstruir el recorrido.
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
  /** Última posición válida, para el latido de presencia. */
  const lastCoordRef = useRef<Coordinates | null>(null)

  useEffect(() => {
    if (!isActive) {
      setStatus('disconnected')
      setCurrentLocation(null)
      setRoute([])
      lastCoordRef.current = null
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
    let appStateSub: { remove: () => void } | null = null
    let heartbeat: ReturnType<typeof setInterval> | null = null
    let cancelled = false

    const start = async () => {
      const { status: permStatus } = await Location.requestForegroundPermissionsAsync()
      if (permStatus !== 'granted' || cancelled) {
        setStatus('disconnected')
        return
      }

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
        setStatus('connected')
        lastCoordRef.current = coord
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

      // Latido de presencia: mantiene viva la fila del servidor cuando no hay
      // movimiento. No pide posición nueva, reenvía la última conocida.
      heartbeat = setInterval(() => {
        const ultima = lastCoordRef.current
        if (cancelled || !ultima) return
        sendLocation?.(ultima)
      }, HEARTBEAT_MS)

      // Una lectura inicial puede quedar pendiente indefinidamente; no debe
      // bloquear la suscripción que recibe los siguientes puntos del GPS.
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
        .then((initial) => {
          if (!lastCoordRef.current) emit({ latitude: initial.coords.latitude, longitude: initial.coords.longitude })
        })
        .catch(() => {})

      const watcher = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.High,
          timeInterval: GPS_INTERVAL_MS,
          distanceInterval: GPS_DISTANCE_M,
        },
        (loc) => emit({ latitude: loc.coords.latitude, longitude: loc.coords.longitude })
      )
      if (cancelled) {
        watcher.remove()
        return
      }
      subscription = watcher

      // Volver de otra app —típicamente del navegador— reporta al instante.
      //
      // `watchPositionAsync` es de primer plano: mientras el repartidor mira
      // Google Maps no llega ni un punto, y al volver habría que esperar a que
      // se mueva otros `GPS_DISTANCE_M` para que el cliente lo viera saltar. Con
      // esto, el salto ocurre en cuanto la app vuelve a estar en pantalla.
      appStateSub = AppState.addEventListener('change', (state) => {
        if (state !== 'active' || cancelled) return
        Location.getCurrentPositionAsync({})
          .then((loc) => emit({ latitude: loc.coords.latitude, longitude: loc.coords.longitude }))
          .catch(() => {})
      })
    }

    start().catch(() => {
      if (!cancelled) setStatus('disconnected')
    })

    return () => {
      cancelled = true
      subscription?.remove()
      appStateSub?.remove()
      if (heartbeat) clearInterval(heartbeat)
    }
  }, [isActive, onLocationChange, sendLocation])

  return { currentLocation, status, route }
}
