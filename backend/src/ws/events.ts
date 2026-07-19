// ─── Socket.IO Event Types ───
// Shared between backend (socket.io) and mobile (socket.io-client)

// ── Server → Client Events ──
export interface ServerToClientEvents {
  'driver:location': (data: DriverLocationEvent) => void
  'order:status': (data: OrderStatusEvent) => void
  'error': (data: { message: string }) => void
}

// ── Client → Server Events ──
export interface ClientToServerEvents {
  'driver:gps': (data: DriverGpsPayload) => void
  'client:subscribe': (data: SubscribePayload) => void
  'driver:status': (data: DriverStatusPayload) => void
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
