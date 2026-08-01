import { io, Socket } from 'socket.io-client'
import type { ServerToClientEvents, ClientToServerEvents } from './types'
import { useAuthStore } from '../store/authStore'
import { API_BASE_URL } from '../services'

type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>

let socket: TypedSocket | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | undefined

export function getTrackingSocket(): TypedSocket {
  if (socket && socket.connected) return socket
  if (socket) return socket

  const token = useAuthStore.getState().token

  socket = io(API_BASE_URL, {
    auth: { token: token || '' },
    autoConnect: false,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
    timeout: 20000,
    transports: ['polling', 'websocket'],
    extraHeaders: { 'ngrok-skip-browser-warning': 'true' },
  })

  socket.on('connect', () => {
    console.log('[SocketIO] Connected:', socket?.id)
  })

  socket.on('disconnect', (reason) => {
    console.log('[SocketIO] Disconnected:', reason)
  })

  socket.on('connect_error', (err) => {
    if (err.message.includes('Authentication')) {
      console.warn('[SocketIO] Auth required, will retry with token:', err.message)
    } else {
      console.error('[SocketIO] Connection error:', err.message)
    }
  })

  if (token) socket.connect()

  return socket
}

export function disconnectTrackingSocket(): void {
  if (socket) {
    socket.disconnect()
    socket = null
  }
  clearTimeout(reconnectTimer)
}

export function updateSocketToken(): void {
  const token = useAuthStore.getState().token
  if (socket) {
    socket.auth = { token: token || '' }
    socket.disconnect()
    socket.connect()
  }
}
