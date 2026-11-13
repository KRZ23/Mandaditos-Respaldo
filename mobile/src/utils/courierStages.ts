import type { Order } from '../types'
import { DELIVERY_STEPS, DELIVERY_STATUS_INDEX, deliveryStatusForOrder } from '../config/deliveryProgress'

import type { PasoHorizontal } from '../components/DeliveryStepIndicator'

/** Los pasos de la cocina con su ícono, para `PasosHorizontales`. */
export const PASOS_COCINA: PasoHorizontal[] = [
  { label: 'Pago', icon: 'card' },
  { label: 'Preparando', icon: 'restaurant' },
  { label: 'Listo', icon: 'bag-check' },
]
/**
 * Plan 93 — pedido rápido: sin paso de preparación. Tiene que tener los mismos
 * pasos que `courierStages(...).kitchen` para ese pedido; con `PASOS_COCINA`
 * la posición 1 ("Listo para recoger") caía sobre el ícono "Preparando".
 */
export const PASOS_COCINA_RAPIDO: PasoHorizontal[] = [
  { label: 'Pago', icon: 'card' },
  { label: 'Listo', icon: 'bag-check' },
]
/** Lo que pasa antes de tener repartidor, ya con la comida lista. */
export const PASOS_ANTES_DEL_REPARTO: PasoHorizontal[] = [
  { label: 'Confirmar destino', icon: 'location' },
  { label: 'Elegir repartidor', icon: 'people' },
]

/** Dónde va una lista de pasos: el actual, o todos hechos (`length`), o ninguno (`-1`). */
export function posicionDe(pasos: { state: 'done' | 'current' | 'pending' }[]): number {
  const actual = pasos.findIndex((p) => p.state === 'current')
  if (actual >= 0) return actual
  return pasos.length > 0 && pasos.every((p) => p.state === 'done') ? pasos.length : -1
}

export type CourierStep = { label: string; state: 'done' | 'current' | 'pending' }
const steps = (labels: string[], position: number): CourierStep[] => labels.map((label, index) => ({
  label,
  state: index < position ? 'done' : index === position ? 'current' : 'pending',
}))

/**
 * La preparación acaba en listo. El traslado usa los estados de Mandaditos.
 *
 * Plan 93 — pedido rápido: un comercio sin cocina (`quickOrder`) no tiene paso
 * de preparación. Su pedido pasa a LISTO solo al pagarse, así que mostrar "En
 * preparación" sería prometer una espera que no existe.
 */
export function courierStages(order: Pick<Order, 'status' | 'merchantStatus' | 'paymentStatus' | 'courierDeliveryPending' | 'driverAtDropoff' | 'quickOrder'>) {
  const handedOver = order.merchantStatus === 'PICKED_UP'
  const kitchen = order.quickOrder
    ? steps(['Confirmación del pago', 'Listo para recoger'], order.paymentStatus !== 'paid' ? 0 : handedOver ? 2 : 1)
    : steps(
        ['Confirmación del pago', 'En preparación', 'Listo para recoger'],
        order.paymentStatus !== 'paid' ? 0 : handedOver ? 3 : order.merchantStatus === 'READY' ? 2 : 1,
      )
  const canConfirmDestination = !!order.courierDeliveryPending && order.merchantStatus === 'READY' && order.paymentStatus === 'paid' && order.status === 'PREPARING'
  const deliveryStatus = deliveryStatusForOrder(order)
  const deliveryPosition = order.courierDeliveryPending ? (canConfirmDestination ? 0 : -1)
    : order.status === 'PENDING_ASSIGNMENT' ? 1
    : deliveryStatus ? 2 + DELIVERY_STATUS_INDEX[deliveryStatus] : -1
  const delivery = steps(['Confirmar destino y ofrecer precio', 'Elegir una oferta', ...DELIVERY_STEPS.map(step => step.label)], deliveryPosition)
  return { kitchen, delivery, deliveryStatus, canConfirmDestination }
}
