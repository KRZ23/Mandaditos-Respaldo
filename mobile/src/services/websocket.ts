type WsEvent = 'gps:update' | 'status:change' | 'driver:location' | 'delivery:status' | 'driver:assigned' | 'connected' | 'disconnected'

type WsCallback = (data: Record<string, unknown>) => void

interface WsMessage {
  event: WsEvent
  data: Record<string, unknown>
}

class WebSocketService {
  private ws: WebSocket | null = null
  private url: string
  private listeners = new Map<string, Set<WsCallback>>()
  private reconnectAttempts = 0
  private maxReconnectAttempts = 10
  private reconnectDelay = 1000
  private shouldReconnect = false

  constructor(url: string) {
    this.url = url
  }

  connect() {
    if (this.ws?.readyState === WebSocket.OPEN) return

    this.shouldReconnect = true

    try {
      this.ws = new WebSocket(this.url)

      this.ws.onopen = () => {
        this.reconnectAttempts = 0
        this.emit('connected', {})
      }

      this.ws.onmessage = (event) => {
        try {
          const msg: WsMessage = JSON.parse(event.data)
          this.emit(msg.event, msg.data)
        } catch {
          console.warn('[WS] Invalid message:', event.data)
        }
      }

      this.ws.onclose = () => {
        this.emit('disconnected', {})
        this.tryReconnect()
      }

      this.ws.onerror = () => {
        this.ws?.close()
      }
    } catch (err) {
      console.warn('[WS] Connection error:', err)
      this.tryReconnect()
    }
  }

  disconnect() {
    this.shouldReconnect = false
    this.reconnectAttempts = 0
    this.ws?.close()
    this.ws = null
  }

  send(event: WsEvent, data: Record<string, unknown>) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      const msg: WsMessage = { event, data }
      this.ws.send(JSON.stringify(msg))
    }
  }

  on(event: WsEvent, callback: WsCallback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set())
    }
    this.listeners.get(event)!.add(callback)

    return () => {
      this.listeners.get(event)?.delete(callback)
    }
  }

  private emit(event: WsEvent, data: Record<string, unknown>) {
    this.listeners.get(event)?.forEach((cb) => cb(data))
  }

  get isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN
  }

  private tryReconnect() {
    if (!this.shouldReconnect) return
    if (this.reconnectAttempts >= this.maxReconnectAttempts) return

    const delay = this.reconnectDelay * Math.pow(1.5, this.reconnectAttempts)
    this.reconnectAttempts++

    setTimeout(() => {
      this.connect()
    }, delay)
  }
}

export { WebSocketService }
export type { WsEvent, WsCallback }
