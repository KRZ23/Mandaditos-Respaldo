import { useState, useEffect } from 'react'
import { mapsService, decodePolyline, type RouteInfo } from '../services/maps'
import type { Coordinates } from '../types'

interface UseRoutePreviewResult {
  /** Trazado decodificado, listo para `RoutePolyline`. Vacío mientras no haya ruta. */
  route: Coordinates[]
  /** Distancia y duración que devolvió OSRM, para mostrarlas en la hoja. */
  info: RouteInfo | null
}

/**
 * Trazado del recorrido compra → entrega. Devuelve vacío mientras falte alguno
 * de los dos puntos o si OSRM no responde (el mapa se queda con los dos pines,
 * que ya dicen lo esencial).
 */
export function useRoutePreview(
  origin: Coordinates | null,
  destination: Coordinates | null,
): UseRoutePreviewResult {
  const [route, setRoute] = useState<Coordinates[]>([])
  const [info, setInfo] = useState<RouteInfo | null>(null)

  useEffect(() => {
    if (!origin || !destination) {
      setRoute([])
      setInfo(null)
      return
    }

    let cancelled = false
    mapsService
      .calculateRoute(origin, destination)
      .then((result) => {
        if (cancelled) return
        setRoute(decodePolyline(result.polyline))
        setInfo(result)
      })
      .catch(() => {
        if (cancelled) return
        setRoute([])
        setInfo(null)
      })

    return () => {
      cancelled = true
    }
  }, [origin?.latitude, origin?.longitude, destination?.latitude, destination?.longitude])

  return { route, info }
}
