import { Server as HttpServer } from 'http'
import { Server } from 'socket.io'
import jwt from 'jsonwebtoken'
import type { ServerToClientEvents, ClientToServerEvents } from './events'

const JWT_SECRET = process.env.JWT_SECRET || 'mandaditos-dev-secret'

interface SocketData {
  userId: string
  role: string
}

export function initTrackingWs(server: HttpServer) {
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(server, {
    path: '/tracking',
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
      console.log(`[WS] Disconnected: ${userId} (${reason})`)
    })
  })

  console.log('[WS] Socket.IO tracking ready on /tracking')
}
