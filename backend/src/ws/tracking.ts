import { Server as HttpServer } from 'http'
import { Server, Socket } from 'socket.io'
import { z } from 'zod'
import { query } from '../db'
import { verifyToken, checkSession } from '../middleware/auth'
import type { ServerToClientEvents, ClientToServerEvents } from './events'
import { setIo, setActiveChat, clearActiveChat, DRIVERS_ROOM } from './io'
import {
  assertCanChat,
  checkRateLimit,
  clearRateLimit,
  chatSendSchema,
  deliverMessage,
  getSenderName,
  markRead,
  persistMessage,
  toChatMessage,
  ChatError,
} from '../services/chat'

// El secreto y las reglas de verificación viven en `middleware/auth.ts`. Acá
// había una segunda copia con SU PROPIO valor por defecto —y distinto del de
// allá—, así que sin `JWT_SECRET` en el entorno el HTTP y el socket firmaban con
// secretos diferentes: la sesión valía para uno y no para el otro, sin que nada
// lo dijera.

interface SocketData {
  userId: string
  role: string
  /** Cache de pedidos autorizados (Fase 0): obligatorio en driver:gps, son varios eventos por segundo. */
  orderIds?: Set<string>
}

// El GPS del repartidor llega cada 7s o cada 10 metros — en moto eso puede ser
// más de una vez por segundo. Persistir cada tick sería un UPDATE constante
// sobre la misma fila (bloat de MVCC + WAL + conexiones del pool). Para que un
// cliente vea al repartidor al abrir el seguimiento alcanza con una posición
// de hace unos segundos.
const GPS_PERSIST_INTERVAL_MS = 15000
const lastPersistedAt = new Map<string, number>()

/**
 * Fase 0 (fix de seguridad): valida que el socket pertenezca al pedido antes de
 * tocar su room. El resultado se cachea en socket.data.orderIds — obligatorio
 * en driver:gps, donde no puede haber una query por tick.
 */
async function authorizeOrder(socket: ServerSocket, orderId: string): Promise<boolean> {
  const data = socket.data as SocketData
  const cache = data.orderIds ?? new Set<string>()
  data.orderIds = cache

  if (cache.has(orderId)) return true

  const row = await query<{ client_id: string; driver_id: string | null }>(
    `SELECT o.client_id, d.driver_id
     FROM orders o
     LEFT JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
     WHERE o.id = $1`,
    [orderId]
  ).catch(() => [])

  const membership = row[0]
  const authorized =
    !!membership && (membership.client_id === data.userId || membership.driver_id === data.userId)

  if (authorized) cache.add(orderId)
  return authorized
}

type ServerSocket = Socket<ClientToServerEvents, ServerToClientEvents>

export function initTrackingWs(server: HttpServer) {
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(server, {
    cors: { origin: '*', methods: ['GET', 'POST'] },
    pingInterval: 25000,
    pingTimeout: 10000,
  })
  setIo(io)

  // ── Auth Middleware ──
  io.use(async (socket, next) => {
    // El token viaja SOLO por `socket.handshake.auth` (cuerpo del handshake).
    // Antes también se aceptaba por `handshake.query`: el token quedaba escrito
    // en los logs de cualquier proxy en medio. Era un respaldo de compatibilidad
    // que nunca llegó a hacer falta —el cliente lo manda por `auth` desde el
    // ciclo 8— y se retiró.
    const token = socket.handshake.auth?.token
    if (!token || typeof token !== 'string') {
      return next(new Error('Authentication required'))
    }
    try {
      const payload = verifyToken(token)
      // Misma regla que HTTP: un token emitido antes de un reset de contraseña
      // (ciclo 31) no abre el socket, y una cuenta suspendida (ciclo 39)
      // tampoco. Sin esta segunda mitad, el suspendido perdería el acceso a la
      // API pero seguiría recibiendo mandados nuevos por el socket, que es
      // justo lo que se le quiere quitar.
      const estado = await checkSession(payload.userId, payload.tokenVersion)
      if (estado !== 'ok') {
        return next(new Error(estado === 'suspended' ? 'Account suspended' : 'Invalid token'))
      }
      socket.data.userId = payload.userId
      socket.data.role = payload.role
      next()
    } catch {
      next(new Error('Invalid token'))
    }
  })

  io.on('connection', (socket) => {
    const { userId, role } = socket.data as SocketData
    console.log(`[WS] Connected: ${userId} (${role})`)

    // Room de usuario: el chat rutea por acá (Parte 4), nunca por la room del pedido.
    socket.join(`user:${userId}`)

    // Room de repartidores: los avisos sobre pedidos que todavía no tienen dueño
    // (hoy `order:fee`) no pueden ir por `order:${id}` —nadie está suscrito
    // todavía, `authorizeOrder` rechaza a quien no lo aceptó— pero tampoco por
    // un `io.emit` global, que se los manda también a los clientes.
    if (role === 'DRIVER') socket.join(DRIVERS_ROOM)

    // ── Driver: GPS Update ──
    socket.on('driver:gps', async (data) => {
      const { latitude, longitude, orderId } = data
      if (typeof latitude !== 'number' || typeof longitude !== 'number') return

      // Fase 0: si declara un pedido, tiene que ser uno asignado a él. Si no lo
      // es, no toca su room (el cache evita la query en los ticks normales).
      if (orderId) {
        const authorized = await authorizeOrder(socket, orderId)
        if (!authorized) return
      }

      const payload = {
        driverId: userId,
        latitude,
        longitude,
        orderId: orderId ?? null,
        timestamp: new Date().toISOString(),
      }

      // Sin pedido asignado la posición no se difunde a nadie: solo se persiste.
      //
      // Antes iba en `socket.broadcast.emit`, o sea la coordenada exacta del
      // repartidor a TODOS los sockets conectados, clientes incluidos. Ningún
      // consumidor la usaba —el cliente pinta al repartidor de SU pedido, que
      // llega por la room— y los puntitos de "repartidores cerca" se sirven por
      // `GET /orders/:id/nearby-drivers`, ya difuminados y sin identidad. El
      // broadcast entregaba en crudo justo lo que ese endpoint oculta.
      if (orderId) {
        io.to(`order:${orderId}`).emit('driver:location', payload)
      }

      // Persistimos la última posición (throttleada) para que un cliente que
      // abra el seguimiento vea al repartidor sin esperar el próximo tick.
      const now = Date.now()
      const lastWrite = lastPersistedAt.get(userId) ?? 0
      if (now - lastWrite >= GPS_PERSIST_INTERVAL_MS) {
        lastPersistedAt.set(userId, now)
        query(
          `INSERT INTO driver_gps_track (driver_id, last_lat, last_lng, is_online, updated_at)
           VALUES ($1, $2, $3, true, now())
           ON CONFLICT (driver_id)
           DO UPDATE SET last_lat = $2, last_lng = $3, updated_at = now()`,
          [userId, latitude, longitude]
        ).catch((err) => console.error('[WS] gps track upsert error:', err))
      }
    })

    // ── Client: Subscribe to order tracking ──
    socket.on('client:subscribe', async (data, ack) => {
      const { orderId } = data
      if (typeof orderId !== 'string') return

      const authorized = await authorizeOrder(socket, orderId)
      if (!authorized) {
        console.warn(`[WS] ${userId} tried to join order:${orderId} (denied)`)
        socket.emit('error', { message: 'Not your order' })
        ack?.({ ok: false, error: 'Not your order' })
        return
      }

      socket.join(`order:${orderId}`)
      ack?.({ ok: true })
      console.log(`[WS] ${userId} joined room order:${orderId}`)
    })

    // ── Driver: Status Update ──
    socket.on('driver:status', async (data) => {
      const { orderId, status } = data
      if (!orderId || !status) return

      const authorized = await authorizeOrder(socket, orderId)
      if (!authorized) return

      io.to(`order:${orderId}`).emit('order:status', {
        orderId,
        status,
        timestamp: new Date().toISOString(),
      })
    })

    // ── Merchant: Join room (fase 3 — web dashboard) ──
    socket.on('merchant:join', async (data, ack) => {
      const { merchantId } = data
      if (!merchantId || typeof merchantId !== 'string') {
        ack?.({ ok: false, error: 'merchantId required' })
        return
      }

      // Verify the user is a member of this merchant
      const row = await query<{ merchant_id: string }>(
        `SELECT merchant_id FROM merchant_users WHERE user_id = $1 AND merchant_id = $2`,
        [userId, merchantId],
      ).catch(() => [])

      if (row.length === 0) {
        console.warn(`[WS] ${userId} tried to join merchant:${merchantId} (denied)`)
        ack?.({ ok: false, error: 'Not a member of this merchant' })
        return
      }

      socket.join(`merchant:${merchantId}`)
      console.log(`[WS] ${userId} joined room merchant:${merchantId}`)
      ack?.({ ok: true })
    })

    // ── Chat ──
    socket.on('chat:send', async (payload, ack) => {
      const parsed = chatSendSchema.safeParse(payload)
      if (!parsed.success) {
        ack?.({ ok: false, code: 'INVALID', message: parsed.error.errors[0]?.message ?? 'Invalid payload' })
        return
      }
      if (!checkRateLimit(userId)) {
        ack?.({ ok: false, code: 'RATE_LIMITED', message: 'Too many messages, slow down' })
        return
      }

      const { orderId, clientMsgId, ciphertext, nonce, senderPublicKey } = parsed.data
      try {
        const ctx = await assertCanChat(orderId, userId)
        const row = await persistMessage({
          orderId,
          senderId: userId,
          recipientId: ctx.recipientId,
          ciphertext,
          nonce,
          senderPublicKey,
          clientMsgId,
        })
        const message = toChatMessage(row)
        const senderName = await getSenderName(userId)
        await deliverMessage(message, senderName)
        ack?.({ ok: true, message })
      } catch (err) {
        if (err instanceof ChatError) {
          ack?.({
            ok: false,
            code: err.code === 'NOT_FOUND' ? 'NOT_PARTICIPANT' : err.code,
            message: err.message,
          })
          return
        }
        console.error('[WS] chat:send error:', err)
        ack?.({ ok: false, code: 'INVALID', message: 'Internal error' })
      }
    })

    socket.on('chat:read', async (data) => {
      const parsed = z.object({ orderId: z.string().uuid() }).safeParse(data)
      if (!parsed.success) return
      await markRead(parsed.data.orderId, userId)
    })

    socket.on('chat:presence', (data) => {
      const parsed = z.object({ orderId: z.string().uuid().nullable() }).safeParse(data)
      if (!parsed.success) return
      setActiveChat(socket.id, parsed.data.orderId)
    })

    socket.on('disconnect', (reason) => {
      lastPersistedAt.delete(userId)
      clearActiveChat(socket.id)
      clearRateLimit(userId)
      console.log(`[WS] Disconnected: ${userId} (${reason})`)
    })
  })

  console.log('[WS] Socket.IO tracking ready')
}
