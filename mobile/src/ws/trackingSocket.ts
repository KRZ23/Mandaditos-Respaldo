import { io, Socket } from 'socket.io-client'
import type { ServerToClientEvents, ClientToServerEvents } from './types'
import { useAuthStore } from '../store/authStore'
import { API_BASE_URL, apiService } from '../services'

type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>

let socket: TypedSocket | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | undefined
/** Evita encadenar renovaciones si el servidor rechaza el token varias veces seguidas. */
let renovandoPorRechazo = false

/**
 * Pedidos a cuya room estamos unidos (ciclo 68).
 *
 * El servidor manda `bid:new` y `bid:gone` SOLO a `order:<id>`, así que sin
 * estar en la room no hay ofertas ni aviso de ofertas. Hasta acá la única que
 * se unía era la pantalla de seguimiento, al montarse: quien pagaba y volvía a
 * la portada no se enteraba de nada, y la oferta se vencía sola.
 *
 * El conjunto vive en el módulo y no en un componente a propósito: al
 * reconectar, el servidor no recuerda en qué rooms estaba este socket —es otro
 * socket—, y quien tiene que volver a pedirlas es el cliente.
 */
const pedidosSeguidos = new Set<string>()

export function getTrackingSocket(): TypedSocket {
  if (socket && socket.connected) return socket
  if (socket) return socket

  const token = useAuthStore.getState().token

  socket = io(API_BASE_URL, {
    // Ciclo 80: función y no objeto. Con un objeto, cada reconexión mandaba el
    // token que había al crear el socket; con un acceso de 15 minutos, al caerse
    // la red en una entrega larga el servidor lo rechazaba y no se reconectaba.
    auth: (cb) => cb({ token: useAuthStore.getState().token || '' }),
    autoConnect: false,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
    timeout: 20000,
    transports: ['polling', 'websocket'],
  })

  socket.on('connect', () => {
    console.log('[SocketIO] Connected:', socket?.id)
    // Rooms de nuevo: la conexión anterior se las llevó.
    for (const orderId of pedidosSeguidos) {
      socket?.emit('client:subscribe', { orderId })
    }
  })

  socket.on('disconnect', (reason) => {
    console.log('[SocketIO] Disconnected:', reason)
  })

  socket.on('connect_error', (err) => {
    if (err.message === 'Invalid token') {
      // El handshake rechazó el token —casi siempre porque venció— y tras un
      // rechazo del servidor Socket.IO no reintenta solo. Se renueva con el
      // refresh compartido y se vuelve a conectar una vez (ciclo 80).
      if (renovandoPorRechazo) return
      renovandoPorRechazo = true
      apiService
        .refreshSession()
        .then((ok) => {
          if (ok) socket?.connect()
        })
        .finally(() => {
          renovandoPorRechazo = false
        })
    } else if (err.message.includes('Authentication')) {
      console.warn('[SocketIO] Auth required, will retry with token:', err.message)
    } else {
      // `log` y no `error`: un corte de red o el servidor reiniciándose es
      // normal, el socket se reconecta solo (backoff) y la app ya avisa sin
      // conexión con `OfflineBanner`. En desarrollo `console.error` abría la
      // pantalla roja de LogBox cada vez que el backend se recargaba.
      console.log('[SocketIO] Sin conexión, reintentando:', err.message)
    }
  })

  if (token) socket.connect()

  return socket
}

/** ¿Hay un socket y está conectado? No lo crea: solo mira (lo usa `useNetworkStatus`). */
export function isTrackingSocketConnected(): boolean {
  return socket?.connected ?? false
}

export function disconnectTrackingSocket(): void {
  // Se desconecta pero NO se descarta (2026-11-13). Los oyentes globales
  // (`useNotifications`, `useAppNotifications`, el chat, las ofertas
  // entrantes) se registran una sola vez, al montar la app, sobre esta
  // instancia. Con `socket = null` el siguiente login creaba otra y esos
  // oyentes quedaban colgados de la muerta: tras cerrar sesión y volver a
  // entrar, al repartidor no le llegaba "te eligieron" y no pasaba a la
  // entrega. El token se lee en cada conexión, así que la misma instancia
  // sirve para la cuenta que entra (`updateSocketToken` la reconecta).
  socket?.disconnect()
  // Se limpia acá y no al reconectar: esto lo llama el cierre de sesión, y las
  // rooms del usuario que se fue no son del que entra. El servidor las
  // rechazaría igual —comprueba que el pedido sea suyo—, pero pedirlas sería
  // dejar en su log un intento de entrar a un pedido ajeno por cada uno.
  pedidosSeguidos.clear()
  clearTimeout(reconnectTimer)
}

/**
 * Empezar a recibir lo que pase en un pedido: ofertas, estado, ubicación.
 *
 * Es idempotente —`socket.join` del lado del servidor también lo es—, así que
 * se puede llamar sin comprobar si ya estábamos.
 */
export function seguirPedido(orderId: string): void {
  if (!orderId) return
  pedidosSeguidos.add(orderId)
  const s = getTrackingSocket()
  if (s.connected) s.emit('client:subscribe', { orderId })
}

/** Dejar de seguirlo. Se usa cuando el pedido termina o se cancela. */
export function dejarDePedido(orderId: string): void {
  pedidosSeguidos.delete(orderId)
}

/**
 * Reconectar con el token nuevo. El `auth` del socket ya lee el token del
 * store en cada conexión; acá solo se fuerza la reconexión para que el
 * servidor vea al usuario actual (login, o un refresh tras un rechazo).
 */
export function updateSocketToken(): void {
  if (socket) {
    socket.disconnect()
    socket.connect()
  }
}
