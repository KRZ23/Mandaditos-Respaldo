import { useEffect, useRef, useState } from 'react'
import { mapsService, decodePolyline, haversineMeters } from '../services/maps'
import type { Coordinates } from '../types'

// El demo server de OSRM permite ~1 req/s; el GPS del repartidor emite mucho
// más seguido. Solo recalculamos si se movió lo suficiente para que la ruta
// cambie de verdad.
const RECALC_DISTANCE_M = 150

/**
 * Calcula la ruta navegable entre dos puntos y la mantiene actualizada a
 * medida que el origen se mueve.
 */
export function useNavigationRoute(
  origin: Coordinates | null,
  destination: Coordinates | null,
): Coordinates[] {
  const [route, setRoute] = useState<Coordinates[]>([])
  const lastOrigin = useRef<Coordinates | null>(null)
  const lastDestination = useRef<Coordinates | null>(null)

  useEffect(() => {
    if (!origin || !destination) {
      setRoute([])
      lastOrigin.current = null
      lastDestination.current = null
      return
    }

    const destinationChanged =
      lastDestination.current?.latitude !== destination.latitude ||
      lastDestination.current?.longitude !== destination.longitude

    if (
      !destinationChanged &&
      lastOrigin.current &&
      haversineMeters(lastOrigin.current, origin) < RECALC_DISTANCE_M
    ) {
      return
    }

    lastOrigin.current = origin
    lastDestination.current = destination

    let cancelled = false
    mapsService
      .calculateRoute(origin, destination)
      .then((info) => {
        if (!cancelled) setRoute(decodePolyline(info.polyline))
      })
      .catch(() => {
        // Sin ruta: el mapa sigue mostrando pines y posición, solo sin trazado.
        if (!cancelled) setRoute([])
      })

    return () => {
      cancelled = true
    }
  }, [origin?.latitude, origin?.longitude, destination?.latitude, destination?.longitude])

  return route
}
