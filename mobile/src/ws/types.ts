// ─── Socket.IO Event Types ───
// Shared between backend (socket.io) and mobile (socket.io-client)
// ⚠ Duplicado a propósito de backend/src/ws/events.ts — mantener sincronizados
// (ver R4 en plan/15-chat.md).

// ── Server → Client Events ──
export interface ServerToClientEvents {
  'driver:location': (data: DriverLocationEvent) => void
  'order:status': (data: OrderStatusEvent) => void
  'order:fee': (data: OrderFeeEvent) => void
  'order:deleted': (data: OrderDeletedEvent) => void
  'order:new': (data: AvailableOrderEvent) => void
  'order:taken': (data: OrderTakenEvent) => void
  'bid:new': (data: BidNewEvent) => void
  'bid:gone': (data: BidGoneEvent) => void
  'bid:accepted': (data: BidAcceptedEvent) => void
  'bid:rejected': (data: BidRejectedEvent) => void
  'driver:offline': (data: DriverOfflineEvent) => void
  'error': (data: { message: string }) => void
  'chat:message': (data: ChatMessage) => void
  'chat:receipt': (data: ChatReceiptEvent) => void
  'chat:error': (data: ChatErrorEvent) => void
}

// ── Client → Server Events ──
export interface ClientToServerEvents {
  'driver:gps': (data: DriverGpsPayload) => void
  'client:subscribe': (data: SubscribePayload, ack?: (res: SubscribeAck) => void) => void
  'driver:status': (data: DriverStatusPayload) => void
  'chat:send': (data: ChatSendPayload, ack?: (res: ChatSendAck) => void) => void
  'chat:read': (data: { orderId: string }) => void
  'chat:presence': (data: { orderId: string | null }) => void
}

// ── Chat Types (idénticos a backend/src/ws/events.ts) ──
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
 * Mandado nuevo esperando repartidor, para la lista de disponibles.
 *
 * Mismo shape que un elemento de `GET /orders/available`: lo produce el mismo
 * `mapOrder` del servidor. Sin `clientName` — esa PII solo la ve el repartidor
 * ya asignado.
 */
export interface AvailableOrderEvent {
  id: string
  clientId: string
  status: string
  // Opcionales porque las columnas son nullable en el servidor (hay pedidos
  // viejos sin dirección). Se normalizan antes de entrar al store.
  itemDescription?: string
  pickupAddress?: string
  pickupLat: number | null
  pickupLng: number | null
  deliveryAddress?: string
  deliveryLat: number | null
  deliveryLng: number | null
  deliveryFee: number
  createdAt: string
  // ── Detalles de la solicitud (ciclo 23) ──
  // Sin teléfonos: el mandado todavía no tiene repartidor asignado.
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

// ── Ofertas (ciclo 27) ──
//
// `bid:new` y `bid:gone` llegan por la room del pedido, donde mientras no tiene
// dueño solo está el cliente. `bid:accepted` y `bid:rejected` llegan por la room
// de usuario: el repartidor que ofertó no entra en la del pedido hasta que se lo
// asignan, y así se entera de que ganó sin ver lo que ofertan los demás.

/**
 * Oferta tal como la ve el cliente. Sin teléfono ni apellido completo: quien
 * ofertó todavía no tiene nada que ver con este pedido.
 */
export interface BidPayload {
  id: string
  orderId: string
  driverId: string
  amount: number
  publishedFee: number
  createdAt: string
  expiresAt: string
  /** "Carlos L." */
  driverName: string
  completedErrands: number
  distanceKm: number | null
  etaMinutes: number | null
}

export interface BidNewEvent {
  bid: BidPayload
}

/** Sale de la lista del cliente. El motivo cambia lo que se le dice al que ofertó. */
export interface BidGoneEvent {
  orderId: string
  bidId: string
  reason: 'withdrawn' | 'expired' | 'rejected'
}

/** Te eligieron. La app del repartidor navega a la entrega. */
export interface BidAcceptedEvent {
  orderId: string
  bidId: string
  amount: number
  deliveryId: string
}

/** Eligieron a otro, o el mandado ya no está. */
export interface BidRejectedEvent {
  orderId: string
  bidId: string
  reason: 'other_driver' | 'expired' | 'busy'
}

/**
 * El servidor dio de baja la disponibilidad del repartidor por falta de
 * reportes de GPS. El interruptor de la pantalla de inicio tiene que bajar:
 * seguir mostrando "En línea" es mentirle sobre por qué no le llegan mandados.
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

export interface SubscribeAck {
  ok: boolean
  error?: string
}

export interface DriverStatusPayload {
  orderId: string
  status: string
}

// ─── Queue Types ───

export interface QueuedRequest {
  id: string
  url: string
  method: 'POST' | 'PUT' | 'DELETE'
  body: Record<string, unknown>
  headers: Record<string, string>
  timestamp: number
  retryCount: number
  maxRetries: number
  ttl: number // ms, default 300000 (5 min)
}

export interface QueuedSocketEvent {
  event: string
  payload: Record<string, unknown>
  timestamp: number
}
