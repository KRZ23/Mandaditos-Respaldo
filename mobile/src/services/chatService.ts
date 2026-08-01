// Chat REST (Ciclo 15, Parte 6). El socket es el canal primario; estos
// endpoints son el fallback de red, el historial y los badges de arranque.

import { ApiService } from './api'
import type { ChatMessage } from '../ws/types'

export interface UnreadSummary {
  orderId: string
  unreadCount: number
  lastMessageAt: string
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
}

export { ChatService }
