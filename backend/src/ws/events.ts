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
