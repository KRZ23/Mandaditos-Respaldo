import { ApiService } from './api'
import type { BidPayload } from '../ws/types'

/**
 * Ofertas (ciclo 27).
 *
 * El tipo de una oferta es el mismo que viaja por socket (`BidPayload`): la
 * lista del cliente se alimenta de las dos fuentes y tener dos formas del mismo
 * objeto era pedir que se desincronizaran.
 */
export type Bid = BidPayload

export interface AcceptBidResponse {
  orderId: string
  deliveryId: string
  driverName: string | null
  deliveryFee: number
}

class BidService {
  private api: ApiService

  constructor(api: ApiService) {
    this.api = api
  }

  /** Ofertar. `amount` igual a la tarifa publicada es el botón "Aceptar". */
  /** 2026-11-09: el cliente rechaza una oferta; al repartidor le llega en el acto. */
  async reject(orderId: string, bidId: string): Promise<void> {
    await this.api.post(`/orders/${orderId}/bids/${bidId}/reject`, {})
  }

  async place(orderId: string, amount: number): Promise<Bid> {
    return this.api.post<Bid>(`/orders/${orderId}/bids`, { amount })
  }

  async withdraw(orderId: string): Promise<void> {
    return this.api.delete<void>(`/orders/${orderId}/bids/mine`)
  }

  /** Mis ofertas vivas, para pintar la lista de disponibles al abrir la app. */
  async listMine(): Promise<Bid[]> {
    return this.api.get<Bid[]>('/bids/mine')
  }

  /**
   * Las ofertas que recibió un mandado. Solo su dueño.
   *
   * 404 silencioso: se consulta mientras el cliente espera, y cancelar el
   * mandado lo borra del servidor — una consulta que sale justo antes vuelve
   * 404, que acá significa "ya no hay nada que consultar".
   */
  async listForOrder(orderId: string): Promise<Bid[]> {
    return this.api.get<Bid[]>(`/orders/${orderId}/bids`, { silentStatuses: [404] })
  }

  async accept(orderId: string, bidId: string): Promise<AcceptBidResponse> {
    return this.api.post<AcceptBidResponse>(`/orders/${orderId}/bids/${bidId}/accept`, {})
  }
}

export { BidService }
