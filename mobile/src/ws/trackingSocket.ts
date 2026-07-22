import { io, Socket } from 'socket.io-client'
import type { ServerToClientEvents, ClientToServerEvents } from './types'
import { useAuthStore } from '../store/authStore'

const WS_URL = __DEV__ ? 'http://localhost:3000' : 'https://api.mandaditos.pe'

type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>

let socket: TypedSocket | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | undefined

export function getTrackingSocket(): TypedSocket {
  if (socket && socket.connected) return socket
  if (socket) return socket

  const token = useAuthStore.getState().token

  socket = io(WS_URL, {
    path: '/tracking',
    auth: { token: token || '' },
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
    timeout: 10000,
    transports: ['websocket', 'polling'],
  })

  socket.on('connect', () => {
    console.log('[SocketIO] Connected:', socket?.id)
  })

  socket.on('disconnect', (reason) => {
    console.log('[SocketIO] Disconnected:', reason)
  })

  socket.on('connect_error', (err) => {
    console.error('[SocketIO] Connection error:', err.message)
  })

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
