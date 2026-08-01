import { useEffect, useState } from 'react'
import { orderService } from '../services'
import type { FeeSuggestion, NearbyDrivers } from '../services/orderService'
import type { Coordinates } from '../types'

/** D2: cada 15 s. Un intervalo más corto no muestra nada nuevo y multiplica las consultas. */
const POLL_MS = 15_000

interface UseSearchInsightsResult {
  /** Puntos difuminados para dibujar en el mapa. Vacío si no hay nadie cerca. */
  nearbyPoints: Coordinates[]
  /** Conteo real de repartidores en el radio. */
  nearbyCount: number
  suggestion: FeeSuggestion | null
}

/**
 * Lo que alimenta la espera: repartidores cerca y recomendación de tarifa.
 *
 * Ambas cosas se consultan juntas en el mismo tick — dependen de los mismos
 * datos y separarlas solo duplicaría las llamadas.
 *
 * Los errores se tragan a propósito: esto es información complementaria, y una
 * caída de red no debe romper la pantalla de espera. Lo que sí importa —saber
 * si alguien aceptó— viaja por socket y tiene su propio respaldo.
 */
export function useSearchInsights(
  orderId: string | null,
  enabled: boolean,
): UseSearchInsightsResult {
  const [nearby, setNearby] = useState<NearbyDrivers | null>(null)
  const [suggestion, setSuggestion] = useState<FeeSuggestion | null>(null)

  useEffect(() => {
    if (!enabled || !orderId) {
      setNearby(null)
      setSuggestion(null)
      return
    }

    let cancelled = false

    const poll = async () => {
      const [nearbyResult, suggestionResult] = await Promise.allSettled([
        orderService.getNearbyDrivers(orderId),
        orderService.getFeeSuggestion(orderId),
      ])
      if (cancelled) return
      if (nearbyResult.status === 'fulfilled') setNearby(nearbyResult.value)
      if (suggestionResult.status === 'fulfilled') setSuggestion(suggestionResult.value)
    }

    void poll()
    const id = setInterval(poll, POLL_MS)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [orderId, enabled])

  return {
    // D3: los puntos saltan de una posición a otra entre consultas, sin
    // interpolar. Suavizar el salto sería inventar un movimiento que no
    // medimos, y para eso ya está el difuminado del servidor.
    nearbyPoints: (nearby?.points ?? []).map((p) => ({ latitude: p.lat, longitude: p.lng })),
    nearbyCount: nearby?.count ?? 0,
    suggestion,
  }
}
