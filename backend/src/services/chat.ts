import { z } from 'zod'
import { query, queryOne } from '../db'
import { getIo, isUserOnline } from '../ws/io'
import { notifyUser } from './notifications'
import { hayBloqueo } from './blocks'
import type { DbOrderMessage } from '../types/db'
import type { ChatMessage } from '../ws/events'

// ── Errores ──
export type ChatErrorCode =
  | 'NOT_PARTICIPANT'
  | 'ORDER_CLOSED'
  | 'NO_PUBLIC_KEY'
  | 'INVALID'
  | 'RATE_LIMITED'
  | 'NOT_FOUND'
  /** Ciclo 79: uno de los dos bloqueó al otro. */
  | 'BLOCKED'

export class ChatError extends Error {
  constructor(
    public code: ChatErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'ChatError'
  }
}

// ── Participantes ──
export interface ChatParticipants {
  clientId: string
  driverId: string | null
  status: string
}

export async function getParticipants(orderId: string): Promise<ChatParticipants | null> {
  return queryOne<ChatParticipants>(
    // El chat es el único sitio donde una entrega ya liberada sigue contando
    // (ciclo 38): quien soltó el mandado con el encargo encima necesita hablar
    // con el cliente para devolverlo o coordinar el relevo. Cerrarle la
    // conversación al soltarlo sería dejar un paquete ajeno en la calle sin
    // forma de resolverlo.
    //
    // El orden importa: si ya hay repartidor nuevo, manda el nuevo. Por eso la
    // entrega viva va primero y solo se cae a la custodia cuando no hay otra.
    `SELECT o.client_id AS "clientId", d.driver_id AS "driverId", o.status
     FROM orders o
     LEFT JOIN LATERAL (
       SELECT dd.driver_id
         FROM deliveries dd
        WHERE dd.order_id = o.id
          AND (dd.released_at IS NULL OR dd.custody_state = 'PENDING_HANDOFF')
        ORDER BY dd.released_at NULLS FIRST
        LIMIT 1
     ) d ON true
     WHERE o.id = $1`,
    [orderId]
  )
}

export interface ChatContext {
  recipientId: string
  status: string
  orderId: string
}

/**
 * El emisor debe ser el cliente dueño o el repartidor asignado; el estado no
 * puede ser PENDING_ASSIGNMENT (no hay repartidor) ni terminal (sin gracia,
 * decisión 3). Lanza ChatError con código para el ack/HTTP.
 */
export async function assertCanChat(orderId: string, userId: string): Promise<ChatContext> {
  const participants = await getParticipants(orderId)
  if (!participants) throw new ChatError('NOT_FOUND', 'Order not found')

  const { clientId, driverId, status } = participants

  const isSender = userId === clientId || userId === driverId
  if (!isSender) throw new ChatError('NOT_PARTICIPANT', 'Not a participant of this order')

  if (!driverId) throw new ChatError('ORDER_CLOSED', 'Order has no driver assigned')

  const closed = status === 'COMPLETED_CONFIRMED' || status === 'CANCELLED'
  if (closed) throw new ChatError('ORDER_CLOSED', 'Conversation closed')
  if (status === 'PENDING_ASSIGNMENT') throw new ChatError('ORDER_CLOSED', 'Order not assigned yet')

  const recipientId = userId === clientId ? driverId : clientId

  // Ciclo 79. Antes que la clave pública: bloqueado no es "todavía no", es no.
  if (await hayBloqueo(userId, recipientId)) {
    throw new ChatError('BLOCKED', 'Conversation blocked')
  }

  const recipient = await queryOne<{ public_key: string | null }>(
    'SELECT public_key FROM users WHERE id = $1',
    [recipientId]
  )
  if (!recipient?.public_key) {
    throw new ChatError('NO_PUBLIC_KEY', 'Recipient has no public key')
  }

  return { recipientId, status, orderId }
}

// ── Persistencia ──
export const chatSendSchema = z.object({
  orderId: z.string().uuid(),
  clientMsgId: z.string().min(8).max(64),
  ciphertext: z.string().min(1).max(4000),
  nonce: z.string().min(1).max(48),
  senderPublicKey: z.string().min(1).max(64),
})

// Idempotente: el mismo mensaje puede llegar por socket, por retry REST y por el
// replay de la cola offline. El DO UPDATE no-op hace que RETURNING devuelva la
// fila original también en el caso de conflicto.
export async function persistMessage(data: {
  orderId: string
  senderId: string
  recipientId: string
  ciphertext: string
  nonce: string
  senderPublicKey: string
  clientMsgId: string
}): Promise<DbOrderMessage> {
  const row = await queryOne<DbOrderMessage>(
    `INSERT INTO order_messages
       (order_id, sender_id, recipient_id, ciphertext, nonce, sender_public_key, client_msg_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (sender_id, client_msg_id)
       DO UPDATE SET ciphertext = order_messages.ciphertext
     RETURNING *`,
    [data.orderId, data.senderId, data.recipientId, data.ciphertext, data.nonce, data.senderPublicKey, data.clientMsgId]
  )
  if (!row) throw new ChatError('INVALID', 'Failed to persist message')
  return row
}

export function toChatMessage(row: DbOrderMessage): ChatMessage {
  return {
    id: row.id,
    orderId: row.order_id,
    senderId: row.sender_id,
    recipientId: row.recipient_id,
    ciphertext: row.ciphertext,
    nonce: row.nonce,
    senderPublicKey: row.sender_public_key,
    clientMsgId: row.client_msg_id,
    createdAt: new Date(row.created_at).toISOString(),
    readAt: row.read_at ? new Date(row.read_at).toISOString() : null,
  }
}

// ── Entrega ──
export async function deliverMessage(message: ChatMessage, senderName: string): Promise<void> {
  const io = getIo()
  // El mensaje le llega al emisor (echo, deduplica por clientMsgId) y al
  // destinatario. Rooms de usuario, no del pedido: ver Parte 4 del plan.
  io.to(`user:${message.senderId}`).to(`user:${message.recipientId}`).emit('chat:message', message)

  // Sin preview del contenido: el servidor no puede leerlo (decisión 5).
  // El push solo sale si el destinatario no tiene el chat abierto.
  if (!isUserOnline(message.recipientId, message.orderId)) {
    notifyUser(
      message.recipientId,
      'Nuevo mensaje',
      `Nuevo mensaje de ${senderName}`,
      { type: 'chat_message', orderId: message.orderId }
    ).catch(() => {})
  }
}

export async function getSenderName(senderId: string): Promise<string> {
  const row = await queryOne<{ first_name: string }>('SELECT first_name FROM users WHERE id = $1', [senderId])
  return row?.first_name ?? 'repartidor'
}

// ── Leído ──
export async function markRead(orderId: string, readerId: string): Promise<{ readerId: string; readAt: string; messageIds: string[] }> {
  const updated = await query<{ id: string }>(
    `UPDATE order_messages SET read_at = now()
     WHERE order_id = $1 AND recipient_id = $2 AND read_at IS NULL
     RETURNING id`,
    [orderId, readerId]
  )
  if (updated.length === 0) return { readerId, readAt: new Date().toISOString(), messageIds: [] }

  // El acuse va al emisor de esos mensajes: la contraparte del lector.
  const participants = await getParticipants(orderId)
  const counterpartId = participants && participants.clientId === readerId
    ? participants.driverId
    : participants?.clientId

  const readAt = new Date().toISOString()
  if (counterpartId) {
    getIo().to(`user:${counterpartId}`).emit('chat:receipt', {
      orderId,
      readerId,
      readAt,
      messageIds: updated.map((r) => r.id),
    })
  }

  return { readerId, readAt, messageIds: updated.map((r) => r.id) }
}

// ── Rate limit (anti-abuso, ventana deslizante 20 msgs / 10 s) ──
// En memoria del proceso, como los de `middleware/rateLimit.ts`: vale para una
// sola instancia. Si se escala a varias, este Map tiene que pasar a un store
// compartido o cada nodo contaría 20 mensajes por su lado.
const sendTimestamps = new Map<string, number[]>()

export function checkRateLimit(userId: string): boolean {
  const now = Date.now()
  const windowStart = now - 10_000
  const timestamps = (sendTimestamps.get(userId) ?? []).filter((t) => t > windowStart)
  if (timestamps.length >= 20) {
    sendTimestamps.set(userId, timestamps)
    return false
  }
  timestamps.push(now)
  sendTimestamps.set(userId, timestamps)
  return true
}

// Limpia la memoria del rate limit cuando el usuario se desconecta.
export function clearRateLimit(userId: string): void {
  sendTimestamps.delete(userId)
}
