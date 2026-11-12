import type { Order } from '../types'
import { DELIVERY_STEPS, DELIVERY_STATUS_INDEX, deliveryStatusForOrder } from '../config/deliveryProgress'

export type CourierStep = { label: string; state: 'done' | 'current' | 'pending' }
const steps = (labels: string[], position: number): CourierStep[] => labels.map((label, index) => ({
  label,
  state: index < position ? 'done' : index === position ? 'current' : 'pending',
}))

/** La preparación acaba en listo. El traslado usa los estados de Mandaditos. */
export function courierStages(order: Pick<Order, 'status' | 'merchantStatus' | 'paymentStatus' | 'courierDeliveryPending' | 'driverAtDropoff'>) {
  const handedOver = order.merchantStatus === 'PICKED_UP'
  const kitchenPosition = order.paymentStatus !== 'paid' ? 0 : handedOver ? 3 : order.merchantStatus === 'READY' ? 2 : 1
  const kitchen = steps(['Confirmación del pago', 'En preparación', 'Listo para recoger'], kitchenPosition)
  const canConfirmDestination = !!order.courierDeliveryPending && order.merchantStatus === 'READY' && order.paymentStatus === 'paid' && order.status === 'PREPARING'
  const deliveryStatus = deliveryStatusForOrder(order)
  const deliveryPosition = order.courierDeliveryPending ? (canConfirmDestination ? 0 : -1)
    : order.status === 'PENDING_ASSIGNMENT' ? 1
    : deliveryStatus ? 2 + DELIVERY_STATUS_INDEX[deliveryStatus] : -1
  const delivery = steps(['Confirmar destino y ofrecer precio', 'Elegir una oferta', ...DELIVERY_STEPS.map(step => step.label)], deliveryPosition)
  return { kitchen, delivery, deliveryStatus, canConfirmDestination }
}
