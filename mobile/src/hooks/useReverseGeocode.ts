import { useState, useEffect, useRef } from 'react'
import { mapsService, haversineMeters } from '../services/maps'
import type { Coordinates } from '../types'

// Nominatim permite 1 req/s y clasifica el tráfico periódico sin debounce como
// "bulk geocoding". Arrastrar el mapa emite coordenadas a ritmo de frame, así
// que el debounce aquí no es cosmético: es la política de uso.
const DEBOUNCE_MS = 600

// Por debajo de esta distancia la dirección resuelta es la misma — no gastamos
// un request en un reajuste de un par de metros.
const MIN_MOVE_METERS = 15

interface UseReverseGeocodeResult {
  /** Dirección resuelta para el último punto, o `null` mientras no haya ninguna. */
  address: string | null
  isResolving: boolean
}

/**
 * Resuelve la dirección del punto que el usuario está eligiendo en el mapa.
 *
 * Devuelve la última dirección conocida mientras llega la nueva, para que el
 * campo de texto no parpadee a vacío en cada arrastre.
 */
export function useReverseGeocode(coords: Coordinates | null): UseReverseGeocodeResult {
  const [address, setAddress] = useState<string | null>(null)
  const [isResolving, setIsResolving] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const requestIdRef = useRef(0)
  const resolvedForRef = useRef<Coordinates | null>(null)

  useEffect(() => {
    clearTimeout(debounceRef.current)

    if (!coords) {
      setAddress(null)
      setIsResolving(false)
      resolvedForRef.current = null
      return
    }

    const resolvedFor = resolvedForRef.current
    if (resolvedFor && haversineMeters(resolvedFor, coords) < MIN_MOVE_METERS) {
      // Volvimos a un punto ya resuelto: descartamos lo que estuviera en vuelo
      // hacia otro punto, si no el spinner se queda encendido para siempre.
      requestIdRef.current++
      setIsResolving(false)
      return
    }

    setIsResolving(true)
    const requestId = ++requestIdRef.current

    debounceRef.current = setTimeout(async () => {
      try {
        const found = await mapsService.reverseGeocode(coords)
        if (requestIdRef.current === requestId) {
          resolvedForRef.current = coords
          setAddress(found)
        }
      } catch {
        // Sin red o Nominatim caído: nos quedamos con la última dirección
        // buena en vez de vaciar el campo que el usuario ya vio.
      } finally {
        if (requestIdRef.current === requestId) setIsResolving(false)
      }
    }, DEBOUNCE_MS)

    return () => clearTimeout(debounceRef.current)
  }, [coords?.latitude, coords?.longitude])

  return { address, isResolving }
}
