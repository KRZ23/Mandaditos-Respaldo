import { Server as HttpServer } from 'http'
import { Server } from 'socket.io'
import jwt from 'jsonwebtoken'
import { query } from '../db'
import type { ServerToClientEvents, ClientToServerEvents } from './events'

const JWT_SECRET = process.env.JWT_SECRET || 'mandaditos-dev-secret'

interface SocketData {
  userId: string
  role: string
}

// El GPS del repartidor llega cada 7s o cada 10 metros — en moto eso puede ser
// más de una vez por segundo. Persistir cada tick sería un UPDATE constante
// sobre la misma fila (bloat de MVCC + WAL + conexiones del pool). Para que un
// cliente vea al repartidor al abrir el seguimiento alcanza con una posición
// de hace unos segundos.
const GPS_PERSIST_INTERVAL_MS = 15000
const lastPersistedAt = new Map<string, number>()

export function initTrackingWs(server: HttpServer) {
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(server, {
    cors: { origin: '*', methods: ['GET', 'POST'] },
    pingInterval: 25000,
    pingTimeout: 10000,
  })

  // ── Auth Middleware ──
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.query?.token
    if (!token || typeof token !== 'string') {
      return next(new Error('Authentication required'))
    }
    try {
      const payload = jwt.verify(token, JWT_SECRET) as { userId: string; role: string }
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

    // ── Driver: GPS Update ──
    socket.on('driver:gps', (data) => {
      const { latitude, longitude, orderId } = data
      if (typeof latitude !== 'number' || typeof longitude !== 'number') return

      const payload = {
        driverId: userId,
        latitude,
        longitude,
        orderId: orderId ?? null,
        timestamp: new Date().toISOString(),
      }

      if (orderId) {
        io.to(`order:${orderId}`).emit('driver:location', payload)
      } else {
        socket.broadcast.emit('driver:location', payload)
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
    socket.on('client:subscribe', (data) => {
      const { orderId } = data
      if (typeof orderId !== 'string') return

      socket.join(`order:${orderId}`)
      console.log(`[WS] ${userId} joined room order:${orderId}`)
    })

    // ── Driver: Status Update ──
    socket.on('driver:status', (data) => {
      const { orderId, status } = data
      if (!orderId || !status) return

      io.to(`order:${orderId}`).emit('order:status', {
        orderId,
        status,
        timestamp: new Date().toISOString(),
      })
    })

    socket.on('disconnect', (reason) => {
      lastPersistedAt.delete(userId)
      console.log(`[WS] Disconnected: ${userId} (${reason})`)
    })
  })

  console.log('[WS] Socket.IO tracking ready')
}
