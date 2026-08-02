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
    let timer: ReturnType<typeof setInterval> | null = null

    /** 404 = el pedido ya no existe (lo cancelaron): dejar de preguntar. */
    const isGone = (result: PromiseSettledResult<unknown>): boolean =>
      result.status === 'rejected' &&
      (result.reason as { status?: number } | null)?.status === 404

    const poll = async () => {
      const [nearbyResult, suggestionResult] = await Promise.allSettled([
        orderService.getNearbyDrivers(orderId),
        orderService.getFeeSuggestion(orderId),
      ])
      if (cancelled) return

      // Quien saca de la espera es la reconciliación del HomeScreen; esto solo
      // corta el sondeo, para no quedar preguntando cada 15 s por un mandado
      // borrado si aquella no llegara a correr.
      if (isGone(nearbyResult) || isGone(suggestionResult)) {
        if (timer) clearInterval(timer)
        return
      }

      // Los fallos no rompen la pantalla, pero sí se registran: descartarlos en
      // silencio dejaba la hoja mostrando el texto genérico sin ninguna pista
      // de por qué, que es exactamente lo que costó diagnosticar la primera vez.
      if (nearbyResult.status === 'fulfilled') {
        setNearby(nearbyResult.value)
      } else {
        console.warn('[SearchInsights] nearby-drivers falló:', nearbyResult.reason)
      }

      if (suggestionResult.status === 'fulfilled') {
        setSuggestion(suggestionResult.value)
        console.log(
          `[SearchInsights] reason=${suggestionResult.value.reason} ` +
            `nearby=${suggestionResult.value.nearbyCount} ` +
            `avg=${suggestionResult.value.acceptedAverage} ` +
            `sample=${suggestionResult.value.sampleSize}`,
        )
      } else {
        console.warn('[SearchInsights] fee-suggestion falló:', suggestionResult.reason)
      }
    }

    void poll()
    timer = setInterval(poll, POLL_MS)
    return () => {
      cancelled = true
      if (timer) clearInterval(timer)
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
