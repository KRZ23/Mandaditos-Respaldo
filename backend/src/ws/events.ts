// ─── Socket.IO Event Types ───
// Shared between backend (socket.io) and mobile (socket.io-client)
// R4: editar los DOS archivos (backend/src/ws/events.ts y mobile/src/ws/types.ts)
// en el mismo commit o el contrato se desincroniza en silencio.

// ── Server → Client Events ──
export interface ServerToClientEvents {
  'driver:location': (data: DriverLocationEvent) => void
  'order:status': (data: OrderStatusEvent) => void
  'order:fee': (data: OrderFeeEvent) => void
  'order:deleted': (data: OrderDeletedEvent) => void
  'order:new': (data: AvailableOrderEvent) => void
  'order:taken': (data: OrderTakenEvent) => void
  'driver:offline': (data: DriverOfflineEvent) => void
  'chat:message': (data: ChatMessage) => void
  'chat:receipt': (data: ChatReceiptEvent) => void
  'chat:error': (data: ChatErrorEvent) => void
  'error': (data: { message: string }) => void
}

// ── Client → Server Events ──
export interface ClientToServerEvents {
  'driver:gps': (data: DriverGpsPayload) => void
  'client:subscribe': (data: SubscribePayload, ack?: (res: { ok: boolean; error?: string }) => void) => void
  'driver:status': (data: DriverStatusPayload) => void
  'chat:send': (data: ChatSendPayload, ack?: (res: ChatSendAck) => void) => void
  'chat:read': (data: { orderId: string }) => void
  'chat:presence': (data: { orderId: string | null }) => void
}

// ── Payloads ──
export interface DriverLocationEvent {
  driverId: string
  latitude: number
  longitude: number
  orderId: string | null
  timestamp: string
}

export interface OrderStatusEvent {
  orderId: string
  status: string
  timestamp: string
}

export interface OrderFeeEvent {
  orderId: string
  deliveryFee: number
  timestamp: string
}

/** Orden cancelada y borrada de la BD — la UI debe sacarla del store. */
export interface OrderDeletedEvent {
  orderId: string
}

/**
 * Mandado nuevo esperando repartidor. Va a la room `drivers`.
 *
 * Lleva el pedido entero y no solo el id porque es exactamente lo que devuelve
 * `GET /orders/available` —de hecho lo produce el mismo `mapOrder`, sin
 * `viewer`, así que tampoco expone el nombre del cliente— y ahorra un fetch por
 * cada mandado que aparece.
 */
export interface AvailableOrderEvent {
  id: string
  clientId: string
  status: string
  // Opcionales porque las columnas son nullable (hay pedidos viejos sin
  // dirección). El cliente les pone un valor por defecto al mostrarlos.
  itemDescription?: string
  pickupAddress?: string
  pickupLat: number | null
  pickupLng: number | null
  deliveryAddress?: string
  deliveryLat: number | null
  deliveryLng: number | null
  deliveryFee: number
  createdAt: string | Date
  // ── Detalles de la solicitud (ciclo 23) ──
  // Sin teléfonos: quien recibe esto todavía no aceptó el mandado. Lo que sí
  // va es lo que le sirve para decidir si lo acepta.
  deliveryMode?: string
  itemCategory?: string | null
  driverNotes?: string | null
  /** SELF | OTHER. Sin el nombre de quien recibe: eso es PII de un tercero. */
  recipientType?: string
}

/** Alguien lo aceptó: sale de la lista de disponibles de los demás. */
export interface OrderTakenEvent {
  orderId: string
}

/**
 * El servidor dio de baja la disponibilidad del repartidor.
 *
 * Hoy solo lo manda el barrido de presencia, cuando lleva demasiado tiempo sin
 * reportar posición. La app tiene que reflejarlo en el interruptor: si no, sigue
 * mostrando "En línea" mientras el servidor ya no lo cuenta para nada.
 */
export interface DriverOfflineEvent {
  reason: 'stale'
  timestamp: string
}

export interface DriverGpsPayload {
  latitude: number
  longitude: number
  orderId?: string
}

export interface SubscribePayload {
  orderId: string
}

export interface DriverStatusPayload {
  orderId: string
  status: string
}

export interface ChatMessage {
  id: string
  orderId: string
  senderId: string
  recipientId: string
  ciphertext: string
  nonce: string
  senderPublicKey: string
  clientMsgId: string
  createdAt: string
  readAt: string | null
}

export interface ChatSendPayload {
  orderId: string
  clientMsgId: string
  ciphertext: string
  nonce: string
  senderPublicKey: string
}

export type ChatSendAck =
  | { ok: true; message: ChatMessage }
  | { ok: false; code: 'NOT_PARTICIPANT' | 'ORDER_CLOSED' | 'NO_PUBLIC_KEY' | 'INVALID' | 'RATE_LIMITED'; message: string }

export interface ChatReceiptEvent {
  orderId: string
  readerId: string
  readAt: string
  messageIds: string[]
}

export interface ChatErrorEvent {
  orderId?: string
  clientMsgId?: string
  code: string
  message: string
}
