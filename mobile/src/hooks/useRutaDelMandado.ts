import type { Coordinates, Order } from '../types'
import { useNavigationRoute } from './useNavigationRoute'

/**
 * En qué parte del mandado está el repartidor (2026-11-09).
 *
 * - `AL_RECOJO`: aceptó y va hacia el encargo.
 * - `EN_RECOJO`: dijo "llegué" en el recojo (`PICKED_UP` en la base: el nombre
 *   es viejo, significa "en el punto", no "ya lo tiene").
 * - `A_LA_ENTREGA`: ya tiene el encargo y va al destino.
 * - `EN_ENTREGA`: dijo "llegué" en la puerta; falta el código.
 * - `TERMINADO`: entregado o confirmado.
 */
export type FaseEntrega = 'AL_RECOJO' | 'EN_RECOJO' | 'A_LA_ENTREGA' | 'EN_ENTREGA' | 'TERMINADO'

export function faseDeEntrega(order: Pick<Order, 'status' | 'driverAtDropoff'>): FaseEntrega {
  switch (order.status) {
    case 'PICKED_UP':
      return 'EN_RECOJO'
    case 'IN_TRANSIT':
      return order.driverAtDropoff ? 'EN_ENTREGA' : 'A_LA_ENTREGA'
    case 'DELIVERED':
    case 'COMPLETED_CONFIRMED':
      return 'TERMINADO'
    default:
      return 'AL_RECOJO'
  }
}

/** Antes de tener el encargo el destino es el recojo; después, la entrega. */
export const vaAlRecojo = (fase: FaseEntrega) => fase === 'AL_RECOJO' || fase === 'EN_RECOJO'

const coords = (lat: number | null | undefined, lng: number | null | undefined): Coordinates | null =>
  lat != null && lng != null ? { latitude: lat, longitude: lng } : null

/**
 * Lo que el mapa de un mandado en curso tiene que dibujar, igual para el
 * repartidor y para el cliente.
 *
 * Una sola meta a la vez: mientras va al recojo se ve solo el paquete y la ruta
 * hasta él; con el encargo en la moto, solo la bandera y la ruta a la entrega.
 * Los dos puntos a la vez confundían hacia dónde había que ir.
 */
export function useRutaDelMandado(order: Order | null | undefined, posicion: Coordinates | null) {
  const fase = order ? faseDeEntrega(order) : 'AL_RECOJO'
  const alRecojo = vaAlRecojo(fase)
  const recojo = order?.isHandoff
    ? coords(order.handoffLat, order.handoffLng) ?? coords(order.pickupLat, order.pickupLng)
    : coords(order?.pickupLat, order?.pickupLng)
  const entrega = coords(order?.deliveryLat, order?.deliveryLng)
  const terminado = fase === 'TERMINADO'

  const rutaAlRecojo = useNavigationRoute(
    !terminado && alRecojo ? posicion : null,
    !terminado && alRecojo ? recojo : null,
  )
  // Sin posición del repartidor todavía, la ruta a la entrega sale del recojo:
  // es por donde va a pasar igual.
  const rutaALaEntrega = useNavigationRoute(
    !terminado && !alRecojo ? (posicion ?? recojo) : null,
    !terminado && !alRecojo ? entrega : null,
  )

  // 2026-11-12: terminado, el mapa cuenta el viaje entero —del punto A al B,
  // con la ruta—. Antes mostraba solo el punto donde se dejó.
  const viajeCompleto = useNavigationRoute(terminado ? recojo : null, terminado ? entrega : null)

  return {
    fase,
    /** Hacia dónde va ahora. */
    destino: alRecojo ? recojo : entrega,
    mapProps: {
      storeCoords: terminado || alRecojo ? recojo : null,
      deliveryCoords: terminado || !alRecojo ? entrega : null,
      routeToStore: rutaAlRecojo,
      routeToDelivery: rutaALaEntrega,
      tripRoute: viajeCompleto,
      markerStyle: 'errand' as const,
      fitAll: true,
    },
  }
}
