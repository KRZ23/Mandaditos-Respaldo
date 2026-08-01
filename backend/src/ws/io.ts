import { Server } from 'socket.io'
import type { ServerToClientEvents, ClientToServerEvents } from './events'

export type TypedIo = Server<ClientToServerEvents, ServerToClientEvents>

let io: TypedIo | null = null

/**
 * Repartidores conectados, sin importar qué pedido miran.
 *
 * Existe para los avisos sobre pedidos que todavía no tienen repartidor: no
 * pueden viajar por `order:${id}` porque nadie está suscrito ahí hasta que
 * alguien acepta. La alternativa que había —`io.emit` a todo el mundo— también
 * se los mandaba a los clientes.
 */
export const DRIVERS_ROOM = 'drivers'

export function setIo(server: TypedIo): void {
  io = server
}

export function getIo(): TypedIo {
  if (!io) throw new Error('[io] Socket.IO server not initialized')
  return io
}

/**
 * Presencia del chat por usuario: socketId → orderId que tiene abierto.
 * La puebla `chat:presence` y se limpia en disconnect. Un usuario puede tener
 * varios sockets (multi-dispositivo); basta con que uno declare el chat.
 */
const activeChatBySocket = new Map<string, string | null>()

export function setActiveChat(socketId: string, orderId: string | null): void {
  if (orderId === null) activeChatBySocket.delete(socketId)
  else activeChatBySocket.set(socketId, orderId)
}

export function clearActiveChat(socketId: string): void {
  activeChatBySocket.delete(socketId)
}

export function isUserOnline(userId: string, forOrderId?: string): boolean {
  const sockets = io?.sockets.adapter.rooms.get(`user:${userId}`)
  if (!sockets || sockets.size === 0) return false
  // Sin orderId: alcanza con que exista un socket conectado.
  if (forOrderId === undefined) return true
  for (const socketId of sockets) {
    if (activeChatBySocket.get(socketId) === forOrderId) return true
  }
  return false
}
