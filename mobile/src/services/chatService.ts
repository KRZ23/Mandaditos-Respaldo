// Chat REST (Ciclo 15, Parte 6). El socket es el canal primario; estos
// endpoints son el fallback de red, el historial y los badges de arranque.

import { ApiService } from './api'
import type { ChatMessage } from '../ws/types'

export interface UnreadSummary {
  orderId: string
  unreadCount: number
  lastMessageAt: string
}

/** Ciclo 79. Motivos de reporte; los mismos que acepta el servidor. */
export type ChatReportReason = 'ACOSO' | 'CONTENIDO_SEXUAL' | 'VIOLENCIA' | 'ESTAFA' | 'SPAM' | 'OTRO'

export interface ChatReportPayload {
  reason: ChatReportReason
  details?: string
  /** Texto ya descifrado en este teléfono que el usuario decidió adjuntar. */
  messageExcerpt?: string
  alsoBlock?: boolean
}

export interface BlockedUser {
  userId: string
  name: string
  createdAt: string
}

export interface ChatSendPayload {
  orderId: string
  clientMsgId: string
  ciphertext: string
  nonce: string
  senderPublicKey: string
}

class ChatService {
  private api: ApiService

  constructor(api: ApiService) {
    this.api = api
  }

  /** Historial keyset, ASC (el servidor ya dio vuelta la página DESC). */
  async getHistory(
    orderId: string,
    opts?: { before?: string; beforeId?: string; limit?: number },
  ): Promise<ChatMessage[]> {
    const params = new URLSearchParams()
    if (opts?.before) params.set('before', opts.before)
    if (opts?.beforeId) params.set('beforeId', opts.beforeId)
    if (opts?.limit) params.set('limit', String(opts.limit))
    const qs = params.toString()
    const res = await this.api.get<{ messages: ChatMessage[] }>(
      `/orders/${orderId}/messages${qs ? `?${qs}` : ''}`,
    )
    return res.messages
  }

  /** Fallback cuando el socket está caído. Idempotente por clientMsgId. */
  async send(orderId: string, payload: ChatSendPayload): Promise<ChatMessage> {
    const res = await this.api.post<{ message: ChatMessage }>(
      `/orders/${orderId}/messages`,
      payload,
    )
    return res.message
  }

  async markRead(orderId: string): Promise<void> {
    await this.api.put(`/orders/${orderId}/messages/read`, {})
  }

  async getUnreadSummary(): Promise<UnreadSummary[]> {
    return this.api.get<UnreadSummary[]>('/messages/unread')
  }

  // ── Reportar y bloquear (ciclo 79) ──
  // Cuelgan del pedido: el servidor resuelve quién es la otra persona, así la
  // app nunca manda un id de usuario ajeno para reportar o bloquear.

  async report(orderId: string, payload: ChatReportPayload): Promise<{ id: string; blocked: boolean }> {
    return this.api.post(`/orders/${orderId}/report`, payload)
  }

  async block(orderId: string): Promise<void> {
    await this.api.post(`/orders/${orderId}/block`, {})
  }

  async unblock(userId: string): Promise<void> {
    await this.api.delete(`/users/${userId}/block`)
  }

  async myBlocks(): Promise<BlockedUser[]> {
    return this.api.get<BlockedUser[]>('/me/blocks')
  }
}

export { ChatService }
