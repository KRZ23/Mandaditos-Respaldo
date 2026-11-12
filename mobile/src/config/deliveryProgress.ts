import type { DeliveryStatus, Order } from '../types'

/** Los mismos pasos para Mandaditos y Courier, después de elegir repartidor. */
export const DELIVERY_STEPS = [
  { key: 'ASSIGNED', label: 'Asignado', icon: 'checkmark-circle-outline' },
  { key: 'ARRIVED_TO_PICKUP', label: 'En el punto', icon: 'cube-outline' },
  { key: 'IN_TRANSIT', label: 'En camino', icon: 'car-outline' },
  // 2026-11-12: el repartidor ya está en la puerta. Ya no es "en camino", y es
  // el momento en que el cliente tiene que salir.
  { key: 'ARRIVED_TO_DROPOFF', label: 'Llegó', icon: 'location-outline' },
  { key: 'DELIVERED', label: 'Entregado', icon: 'home-outline' },
] as const

export const DELIVERY_STATUS_INDEX: Record<DeliveryStatus, number> = {
  ASSIGNED: 0,
  ARRIVED_TO_PICKUP: 1,
  IN_TRANSIT: 2,
  ARRIVED_TO_DROPOFF: 3,
  DELIVERED: 4,
}

/** PICKED_UP en orders significa llegada al recojo; la salida es IN_TRANSIT. */
export function deliveryStatusForOrder(order: Pick<Order, 'status' | 'driverAtDropoff'>): DeliveryStatus | null {
  switch (order.status) {
    case 'ASSIGNED': return 'ASSIGNED'
    case 'PICKED_UP': return 'ARRIVED_TO_PICKUP'
    case 'IN_TRANSIT': return order.driverAtDropoff ? 'ARRIVED_TO_DROPOFF' : 'IN_TRANSIT'
    case 'DELIVERED':
    case 'COMPLETED_CONFIRMED': return 'DELIVERED'
    default: return null
  }
}
