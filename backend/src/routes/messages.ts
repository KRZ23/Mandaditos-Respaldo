import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { query, queryOne } from '../db'
import { requireAuth } from '../middleware/auth'
import {
  ChatError,
  assertCanChat,
  chatSendSchema,
  checkRateLimit,
  deliverMessage,
  getParticipants,
  getSenderName,
  markRead,
  persistMessage,
  toChatMessage,
} from '../services/chat'
import type { DbOrderMessage } from '../types/db'

const router = Router()

// Autorización del historial más estricta que GET /orders/:id: solo client_id o
// el driver_id de deliveries. Sin excepción para admin (Parte 5 del plan).
async function assertParticipant(orderId: string, userId: string): Promise<void> {
  const participants = await getParticipants(orderId)
  if (!participants) {
    throw new ChatError('NOT_FOUND', 'Order not found')
  }
  const isParticipant =
    participants.clientId === userId || participants.driverId === userId
  if (!isParticipant) throw new ChatError('NOT_PARTICIPANT', 'Not a participant')
}

// ── Fallback REST cuando el socket está caído (Parte 5) ──
// Misma lógica que chat:send; idempotente por clientMsgId (ON CONFLICT en
// persistMessage), así el replay de la cola offline envía una sola vez.
router.post('/orders/:id/messages', requireAuth, async (req: Request, res: Response) => {
  try {
    const payload = chatSendSchema.parse(req.body)
    const user = req.user!

    const ctx = await assertCanChat(payload.orderId, user.userId)
    if (!checkRateLimit(user.userId)) {
      res.status(429).json({ error: 'Rate limited', code: 'RATE_LIMITED' })
      return
    }

    const row = await persistMessage({
      orderId: ctx.orderId,
      senderId: user.userId,
      recipientId: ctx.recipientId,
      ciphertext: payload.ciphertext,
      nonce: payload.nonce,
      senderPublicKey: payload.senderPublicKey,
      clientMsgId: payload.clientMsgId,
    })

    const message = toChatMessage(row)
    await deliverMessage(message, await getSenderName(user.userId))
    res.status(201).json({ message })
  } catch (err) {
    if (err instanceof ChatError) {
      res.status(err.code === 'NOT_FOUND' ? 404 : 403).json({ error: err.message, code: err.code })
      return
    }
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Messages] send error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Historial, keyset paginado más nuevo primero, apoyado en el índice compuesto
// (order_id, created_at DESC, id DESC). No marca leídos: el read es PUT aparte
// para poder emitir el acuse por socket.
router.get('/orders/:id/messages', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = req.user!
    await assertParticipant(String(req.params.id), user.userId)

    const before =
      typeof req.query.before === 'string' && req.query.before
        ? req.query.before
        : null
    const beforeId = typeof req.query.beforeId === 'string' ? req.query.beforeId : null
    const limitRaw = Number(req.query.limit ?? 50)
    const limit = Math.min(Math.max(Number.isFinite(limitRaw) ? limitRaw : 50, 1), 100)

    const rows = await query<DbOrderMessage>(
      `SELECT id, order_id, sender_id, recipient_id, ciphertext, nonce,
              sender_public_key, client_msg_id, created_at, read_at
       FROM order_messages
       WHERE order_id = $1
         AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::uuid))
       ORDER BY created_at DESC, id DESC
       LIMIT $4`,
      [req.params.id, before, beforeId, limit]
    )

    res.json({ messages: rows.map(toChatMessage).reverse() })
  } catch (err) {
    if (err instanceof ChatError) {
      res.status(err.code === 'NOT_FOUND' ? 404 : 403).json({ error: err.message })
      return
    }
    console.error('[Messages] history error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Marca leídos los entrantes y emite chat:receipt al emisor.
router.put('/orders/:id/messages/read', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = req.user!
    await assertParticipant(String(req.params.id), user.userId)

    const result = await markRead(String(req.params.id), user.userId)
    res.json({ ok: true, ...result })
  } catch (err) {
    if (err instanceof ChatError) {
      res.status(err.code === 'NOT_FOUND' ? 404 : 403).json({ error: err.message })
      return
    }
    console.error('[Messages] read error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Badges al arrancar (Parte 5). Solo pedidos activos: el chat cerrado (DELIVERED
// y terminales) no debe marcar no leídos.
router.get('/messages/unread', requireAuth, async (req: Request, res: Response) => {
  try {
    const rows = await query<{ order_id: string; unread: string; last_message_at: string }>(
      `SELECT m.order_id,
              count(*)::int AS unread,
              max(m.created_at) AS last_message_at
       FROM order_messages m
       JOIN orders o ON o.id = m.order_id
       WHERE m.recipient_id = $1
         AND m.read_at IS NULL
         AND o.status IN ('ASSIGNED', 'PICKED_UP', 'IN_TRANSIT')
       GROUP BY m.order_id`,
      [req.user!.userId]
    )

    res.json(
      rows.map((r) => ({
        orderId: r.order_id,
        unreadCount: Number(r.unread),
        lastMessageAt: new Date(r.last_message_at).toISOString(),
      }))
    )
  } catch (err) {
    console.error('[Messages] unread error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Clave pública de la contraparte, solo si comparten un pedido activo (Parte 2).
// 404 sin distinguir usuario sin clave de usuario sin pedido compartido.
router.get('/users/:id/public-key', requireAuth, async (req: Request, res: Response) => {
  try {
    const row = await queryOne<{ public_key: string | null }>(
      `SELECT u.public_key
       FROM users u
       WHERE u.id = $1
         AND EXISTS (
           SELECT 1 FROM orders o
           LEFT JOIN deliveries d ON d.order_id = o.id
             AND (d.released_at IS NULL OR d.custody_state = 'PENDING_HANDOFF')
           WHERE o.status IN ('ASSIGNED', 'PICKED_UP', 'IN_TRANSIT')
             AND (o.client_id = $2 OR d.driver_id = $2)
             AND (o.client_id = u.id OR d.driver_id = u.id)
         )`,
      [req.params.id, req.user!.userId]
    )

    if (!row) {
      res.status(404).json({ error: 'Not found' })
      return
    }

    res.json({ publicKey: row.public_key })
  } catch (err) {
    console.error('[Messages] public-key error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
