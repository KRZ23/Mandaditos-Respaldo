import { useState, useEffect, useRef } from 'react'
import { mapsService, haversineMeters } from '../services/maps'
import type { Coordinates } from '../types'

// Nominatim permite 1 req/s y clasifica el tráfico periódico sin debounce como
// "bulk geocoding". Arrastrar el mapa emite coordenadas a ritmo de frame, así
// que el debounce aquí no es cosmético: es la política de uso.
const DEBOUNCE_MS = 600

// Por debajo de esta distancia la dirección resuelta es la misma — no gastamos
// un request en un reajuste de un par de metros.
export const MIN_MOVE_METERS = 15

// Si Nominatim no responde (sin red, o 429 por pasarse del límite) se vuelve a
// intentar con estas esperas. Agotadas, el punto queda con una etiqueta de
// coordenadas: sin dirección, "Confirmar" se quedaba apagado para siempre y la
// persona no podía seguir (pasó tras cancelar un mandado).
const RETRY_DELAYS_MS = [1_500, 4_000]

/** Lo que se muestra cuando no hay dirección: el punto sigue siendo el correcto. */
export function etiquetaDeCoordenadas(coords: Coordinates): string {
  return `Punto en el mapa (${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)})`
}

interface UseReverseGeocodeResult {
  /** Dirección resuelta para el último punto, o `null` mientras no haya ninguna. */
  address: string | null
  /** Las coordenadas a las que corresponde `address` (null si es la etiqueta de respaldo). */
  addressFor: Coordinates | null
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
  const [addressFor, setAddressFor] = useState<Coordinates | null>(null)
  const [isResolving, setIsResolving] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const requestIdRef = useRef(0)
  const resolvedForRef = useRef<Coordinates | null>(null)

  useEffect(() => {
    clearTimeout(debounceRef.current)

    if (!coords) {
      setAddress(null)
      setAddressFor(null)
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

    const intentar = async (intento: number) => {
      try {
        const found = await mapsService.reverseGeocode(coords)
        if (requestIdRef.current !== requestId) return
        resolvedForRef.current = coords
        setAddress(found)
        setAddressFor(coords)
        setIsResolving(false)
      } catch {
        if (requestIdRef.current !== requestId) return
        const espera = RETRY_DELAYS_MS[intento]
        if (espera !== undefined) {
          debounceRef.current = setTimeout(() => void intentar(intento + 1), espera)
          return
        }
        // Sin red o Nominatim caído. Si ya había una dirección a la vista, se
        // queda (es de un punto cercano); si no, la etiqueta con coordenadas
        // deja seguir. No se marca como resuelto: el próximo movimiento lo
        // vuelve a intentar.
        setAddress((anterior) => anterior ?? etiquetaDeCoordenadas(coords))
        setIsResolving(false)
      }
    }

    debounceRef.current = setTimeout(() => void intentar(0), DEBOUNCE_MS)

    return () => clearTimeout(debounceRef.current)
  }, [coords?.latitude, coords?.longitude])

  return { address, addressFor, isResolving }
}
