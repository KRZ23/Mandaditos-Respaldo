import { File, Paths } from 'expo-file-system'
import { API_BASE_URL } from '../config/api'
import type { ApiService } from './api'

// ============================================================
// Chat con el local y estado del reembolso (plan 100)
// ============================================================
// No es el chat cifrado del repartidor: el texto viaja tal cual y lo atiende
// el equipo del local desde el panel.

export interface EstadoReembolso {
  id: string
  amount: number
  kind: 'TOTAL' | 'PARCIAL'
  method: 'TARJETA' | 'YAPE' | 'PLIN'
  status: 'PENDING' | 'SENT' | 'DONE' | 'FAILED'
  createdAt: string
  completedAt: string | null
  hasProof: boolean
}

export interface MensajeLocal {
  id: string
  senderSide: 'CLIENT' | 'MERCHANT'
  senderName: string
  body: string
  clientMsgId: string
  createdAt: string
  readByClientAt: string | null
  readByMerchantAt: string | null
  /** La captura de una devolución: se baja con `comprobante()`. */
  refundId: string | null
}

export interface ConversacionLocal {
  orderId: string
  merchantId: string
  merchantName: string
  orderStatus: string
  open: boolean
  /** `null`: abierto sin fecha (pedido vivo o reembolso sin terminar). */
  closesAt: string | null
  refunds: EstadoReembolso[]
  messages: MensajeLocal[]
}

export class MerchantChatService {
  constructor(private api: ApiService) {}

  obtener(orderId: string): Promise<ConversacionLocal> {
    return this.api.get(`/orders/${orderId}/merchant-chat`)
  }

  enviar(orderId: string, body: string, clientMsgId: string): Promise<MensajeLocal> {
    return this.api.post(`/orders/${orderId}/merchant-chat`, { body, clientMsgId })
  }

  marcarLeido(orderId: string): Promise<void> {
    return this.api.put(`/orders/${orderId}/merchant-chat/read`, {})
  }

  /**
   * La captura de la devolución, bajada con sesión a la caché (`<Image>` no
   * manda cabeceras en Android). `null` si no se pudo.
   */
  async comprobante(orderId: string, refundId: string): Promise<string | null> {
    const destino = new File(Paths.cache, `devolucion_${refundId}`)
    if (destino.exists) return destino.uri
    try {
      const token = await this.api.getValidToken()
      if (!token) return null
      await File.downloadFileAsync(`${API_BASE_URL}/orders/${orderId}/refunds/${refundId}/proof`, destino, {
        headers: { Authorization: `Bearer ${token}` },
        idempotent: true,
      })
      return destino.uri
    } catch {
      return null
    }
  }
}
