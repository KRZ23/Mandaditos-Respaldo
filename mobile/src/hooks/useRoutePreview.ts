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
 * Esperas entre reintentos si OSRM no responde. El servidor público de
 * demostración corta por límite de uso o por red: sin reintentos, un solo fallo
 * dejaba el mapa sin ruta (y sin "km · min") hasta que la persona moviera un
 * punto, y desde la hoja de detalles no hay cómo hacerlo.
 */
const RETRY_DELAYS_MS = [1_500, 4_000, 8_000]

/**
 * Trazado del recorrido recojo → entrega. Devuelve vacío mientras falte alguno
 * de los dos puntos o si OSRM no responde tras los reintentos (el mapa se queda
 * con los dos pines, que ya dicen lo esencial).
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
    let timer: ReturnType<typeof setTimeout> | undefined

    const intentar = (intento: number) => {
      mapsService
        .calculateRoute(origin, destination)
        .then((result) => {
          if (cancelled) return
          setRoute(decodePolyline(result.polyline))
          setInfo(result)
        })
        .catch(() => {
          if (cancelled) return
          const espera = RETRY_DELAYS_MS[intento]
          if (espera !== undefined) {
            timer = setTimeout(() => intentar(intento + 1), espera)
            return
          }
          setRoute([])
          setInfo(null)
        })
    }
    intentar(0)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [origin?.latitude, origin?.longitude, destination?.latitude, destination?.longitude])

  return { route, info }
}
