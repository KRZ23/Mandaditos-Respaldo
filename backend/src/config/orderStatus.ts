// ============================================================
// MANDADITOS SAC - Transiciones válidas de un pedido (ciclo 22)
// ============================================================
// Ni `PUT /orders/:id/status` ni `PUT /orders/:id/delivery-status` miraban el
// estado actual antes de escribir el nuevo, y el body se validaba con
// `z.string().min(1)`: cualquier texto pasaba. Un pedido podía saltar de
// `ASSIGNED` a `COMPLETED_CONFIRMED` sin que nadie lo recogiera ni lo
// entregara, y de hecho pasó — el pedido `ad5c538a` de la base quedó
// "completado y confirmado" con su entrega todavía en `ASSIGNED` y sin
// `delivered_at`.
//
// Esto es la fuente única de qué puede seguir a qué.

export const ORDER_STATUSES = [
  'PENDING_ASSIGNMENT',
  'ASSIGNED',
  'PICKED_UP',
  'IN_TRANSIT',
  'DELIVERED',
  'COMPLETED_CONFIRMED',
  'CANCELLED',
] as const

export type OrderStatus = (typeof ORDER_STATUSES)[number]

/**
 * El camino del mandado. Cada estado lista a cuáles puede pasar.
 *
 * `COMPLETED_CONFIRMED` y `CANCELLED` son terminales: de ahí no se sale. Un
 * pedido cancelado además se borra (ciclo 18), así que en la práctica solo se
 * llega a esa fila desde datos anteriores a ese cambio.
 *
 * Cancelar solo se permite mientras nadie salió a hacer el mandado: en
 * `PICKED_UP` o más adelante el repartidor ya invirtió el viaje, y anularlo
 * ahí es una disputa, no un cambio de estado.
 */
const TRANSICIONES: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING_ASSIGNMENT: ['ASSIGNED', 'CANCELLED'],
  ASSIGNED: ['PICKED_UP', 'CANCELLED'],
  PICKED_UP: ['IN_TRANSIT'],
  IN_TRANSIT: ['DELIVERED'],
  DELIVERED: ['COMPLETED_CONFIRMED'],
  COMPLETED_CONFIRMED: [],
  CANCELLED: [],
}

export function isOrderStatus(value: string): value is OrderStatus {
  return (ORDER_STATUSES as readonly string[]).includes(value)
}

/**
 * Repetir el estado actual se acepta a propósito.
 *
 * La cola offline reenvía eventos que pudieron haberse aplicado ya: si marcar
 * dos veces `DELIVERED` respondiera con error, el evento se quedaría atascado
 * reintentando algo que en realidad está hecho.
 */
export function canTransition(from: string, to: OrderStatus): boolean {
  if (from === to) return true
  if (!isOrderStatus(from)) return false
  return TRANSICIONES[from].includes(to)
}

/**
 * Lo único que el cliente decide por su cuenta: dar la entrega por buena, o
 * cancelar mientras todavía se puede. El resto del recorrido lo mueve el
 * repartidor por `delivery-status`, y `ASSIGNED` lo pone `accept`.
 */
export const CLIENT_SETTABLE_STATUSES: readonly OrderStatus[] = [
  'COMPLETED_CONFIRMED',
  'CANCELLED',
]
