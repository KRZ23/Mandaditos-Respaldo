import { useEffect } from 'react'
import { pricingService } from '../services'
import { useErrandDraftStore } from '../store/errandDraftStore'
import type { Coordinates } from '../types'

/**
 * Pide al servidor la banda de tarifa para el tramo actual (ciclo 70).
 *
 * Corre cuando cambian los puntos, no en cada render: la clave del efecto son
 * las cuatro coordenadas. Si falla, se queda sin banda y la hoja muestra el
 * precio de siempre sin badge — una sugerencia que no llega no es motivo para
 * interrumpir a nadie.
 */
export function useTarifaSugerida(
  pickup: Coordinates | null,
  delivery: Coordinates | null,
): void {
  const aplicarTarifa = useErrandDraftStore((s) => s.aplicarTarifa)

  const clave =
    pickup && delivery
      ? `${pickup.latitude},${pickup.longitude},${delivery.latitude},${delivery.longitude}`
      : null

  useEffect(() => {
    if (!clave || !pickup || !delivery) return
    let vivo = true
    pricingService
      .quote(pickup, delivery)
      .then((banda) => {
        if (vivo) aplicarTarifa(banda)
      })
      .catch(() => {})
    return () => {
      vivo = false
    }
    // `clave` resume las coordenadas: con los objetos en las dependencias, una
    // referencia nueva con los mismos números volvería a pedirlo todo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, aplicarTarifa])
}
