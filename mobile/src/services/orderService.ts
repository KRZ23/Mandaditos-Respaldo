import { ApiService } from './api'
import type { Order, OrderStatus, DeliveryStatus, Coordinates } from '../types'

export interface CreateOrderInput {
  itemDescription: string
  pickupAddress: string
  pickupCoordinates?: Coordinates
  deliveryAddress: string
  deliveryCoordinates?: Coordinates
  estimatedBudget: number
}

export interface UpdateOrderStatusInput {
  status: OrderStatus
}

export interface UpdateDeliveryStatusInput {
  deliveryStatus: DeliveryStatus
  receiptImageUrl?: string
}

export interface DriverLocationInput {
  latitude: number
  longitude: number
  timestamp: string
}

class OrderService {
  private api: ApiService

  constructor(api: ApiService) {
    this.api = api
  }

  async create(data: CreateOrderInput): Promise<Order> {
    return this.api.post<Order>('/orders', data)
  }

  async list(): Promise<Order[]> {
    return this.api.get<Order[]>('/orders')
  }

  async getById(orderId: string): Promise<Order> {
    return this.api.get<Order>(`/orders/${orderId}`)
  }

  async updateStatus(orderId: string, data: UpdateOrderStatusInput): Promise<Order> {
    return this.api.put<Order>(`/orders/${orderId}/status`, data)
  }

  async updateDeliveryStatus(orderId: string, data: UpdateDeliveryStatusInput): Promise<Order> {
    return this.api.put<Order>(`/orders/${orderId}/delivery-status`, data)
  }

  async getAvailable(): Promise<Order[]> {
    return this.api.get<Order[]>('/orders/available')
  }

  async accept(orderId: string): Promise<Order> {
    return this.api.post<Order>(`/orders/${orderId}/accept`, {})
  }

  async updateDriverLocation(orderId: string, data: DriverLocationInput): Promise<void> {
    return this.api.post<void>(`/orders/${orderId}/driver-location`, data)
  }
}

export { OrderService }
