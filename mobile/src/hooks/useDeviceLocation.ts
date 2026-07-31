import { useState, useEffect, useCallback, useRef } from 'react'
import * as Location from 'expo-location'
import { PIURA_CENTER } from '../components/MapViewSafe'
import type { Coordinates } from '../types'

interface UseDeviceLocationResult {
  /** `null` hasta que se resuelve el permiso; nunca vuelve a null después. */
  location: Coordinates | null
  /** `false` si el permiso fue denegado o el GPS falló (se usó el fallback). */
  isReal: boolean
  /** Vuelve a leer la posición — el botón "mi ubicación" del mapa. */
  refresh: () => Promise<Coordinates>
}

/**
 * Ubicación del cliente: una sola lectura al montar, más lecturas puntuales a
 * pedido. A diferencia del repartidor (`useDriverGps`) el cliente no necesita
 * `watchPositionAsync`: solo quiere que el mapa abra donde está parado.
 */
export function useDeviceLocation(): UseDeviceLocationResult {
  const [location, setLocation] = useState<Coordinates | null>(null)
  const [isReal, setIsReal] = useState(false)
  const mountedRef = useRef(true)

  const read = useCallback(async (): Promise<Coordinates> => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync()
      if (status !== 'granted') throw new Error('permiso denegado')

      const position = await Location.getCurrentPositionAsync({})
      const coords = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      }
      if (mountedRef.current) {
        setLocation(coords)
        setIsReal(true)
      }
      return coords
    } catch {
      if (mountedRef.current) {
        setLocation(PIURA_CENTER)
        setIsReal(false)
      }
      return PIURA_CENTER
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    read()
    return () => {
      mountedRef.current = false
    }
  }, [read])

  return { location, isReal, refresh: read }
}
