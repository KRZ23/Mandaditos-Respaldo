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
  // Ciclo 44 (Courier): solo pedidos MERCHANT nacen acá — pagados y en cocina.
  // El estado de cocina fino vive en `merchant_orders.status`; este es el que
  // ve el repartidor.
  'PREPARING',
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
 * `ASSIGNED → PENDING_ASSIGNMENT` es la vuelta a la bolsa del ciclo 38: el
 * repartidor se cayó del mandado —por percance propio o porque el barrido lo
 * dio por muerto— y el mandado sigue vivo buscando a otro. El cliente lo pidió
 * igual; lo que falló fue quien iba a hacerlo.
 *
 * Cancelar después de `PICKED_UP` sigue sin ser un movimiento cualquiera, pero
 * ahora existe: quién puede hacerlo lo decide `TRANSICIONES_POR_ACTOR`, no esta
 * tabla. Acá solo se dice qué es alcanzable desde dónde.
 */
const TRANSICIONES: Record<OrderStatus, readonly OrderStatus[]> = {
  // Ciclo 44: PREPARING es del pedido MERCHANT pagado. A `PENDING_ASSIGNMENT`
  // lo mueve el panel (carta lista) o el barrido (publicar al estar lista);
  // El dueño también puede cancelar sin reembolso con confirmación explícita
  // en `cancelarCourierPagado`; no abre PREPARING para Mandados.
  PREPARING: ['PENDING_ASSIGNMENT', 'CANCELLED'],
  PENDING_ASSIGNMENT: ['ASSIGNED', 'CANCELLED'],
  ASSIGNED: ['PICKED_UP', 'CANCELLED', 'PENDING_ASSIGNMENT'],
  PICKED_UP: ['IN_TRANSIT', 'CANCELLED', 'PENDING_ASSIGNMENT'],
  IN_TRANSIT: ['DELIVERED', 'CANCELLED', 'PENDING_ASSIGNMENT'],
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

// ============================================================
// Quién puede hacer qué (ciclo 38)
// ============================================================
// `canTransition` responde "¿es alcanzable?". Ya no alcanza, porque los mismos
// dos destinos —`CANCELLED` y la vuelta a la bolsa— se abren desde estados
// distintos según quién empuje.
//
// El caso que lo obliga: un cliente puede cancelar en `PICKED_UP` asumiendo
// que pierde el encargo (D12), pero un repartidor NO puede cancelar ahí: lo
// suyo es soltarlo, que devuelve el mandado a la bolsa con el paquete en su
// poder. Mismo estado de partida, permisos distintos.

/** Desde qué estados puede CANCELAR el cliente dueño del mandado. */
const CLIENTE_PUEDE_CANCELAR: readonly OrderStatus[] = [
  'PENDING_ASSIGNMENT',
  'ASSIGNED',
  // Ciclo 38: acá el encargo ya está en la moto. Se permite, pero le cuesta el
  // encargo y la tarifa — y hay que decírselo ANTES de que confirme.
  'PICKED_UP',
  'IN_TRANSIT',
]

/** Desde qué estados puede SOLTAR el repartidor el mandado que tiene asignado. */
const DRIVER_PUEDE_SOLTAR: readonly OrderStatus[] = [
  'ASSIGNED',
  'PICKED_UP',
  'IN_TRANSIT',
]

/**
 * Estados en los que el encargo ya está físicamente en la moto.
 *
 * Marca la diferencia entre soltar un mandado y soltar un mandado *con algo de
 * alguien dentro*: lo primero devuelve el mandado a la bolsa y ahí acaba; lo
 * segundo abre el relevo, con custodia y traspaso verificado.
 */
export const ESTADOS_CON_ENCARGO_EN_MANO: readonly OrderStatus[] = ['PICKED_UP', 'IN_TRANSIT']

export function canClientCancel(status: string): boolean {
  return isOrderStatus(status) && CLIENTE_PUEDE_CANCELAR.includes(status)
}

export function canDriverRelease(status: string): boolean {
  return isOrderStatus(status) && DRIVER_PUEDE_SOLTAR.includes(status)
}

/** ¿Soltar desde acá arrastra el encargo del cliente? */
export function tieneEncargoEnMano(status: string): boolean {
  return isOrderStatus(status) && ESTADOS_CON_ENCARGO_EN_MANO.includes(status)
}
