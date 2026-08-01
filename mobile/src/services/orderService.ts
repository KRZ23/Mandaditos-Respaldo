import { ApiService } from './api'
import type { Order, OrderStatus, DeliveryStatus, Coordinates, OrderContact, PaymentMethod } from '../types'

const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://192.168.1.8:3000'

export interface CreateOrderInput {
  itemDescription: string
  pickupAddress: string
  pickupCoordinates?: Coordinates
  deliveryAddress: string
  deliveryCoordinates?: Coordinates
  estimatedBudget: number
  deliveryFee: number
  paymentMethod: PaymentMethod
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

export interface CompletedDelivery {
  id: string
  description: string
  date: string
  earnings: number
}

class OrderService {
  private api: ApiService

  constructor(api: ApiService) {
    this.api = api
  }

  async create(data: CreateOrderInput): Promise<Order> {
    return this.api.post<Order>('/orders', {
      itemDescription: data.itemDescription,
      pickupAddress: data.pickupAddress,
      pickupLat: data.pickupCoordinates?.latitude,
      pickupLng: data.pickupCoordinates?.longitude,
      deliveryAddress: data.deliveryAddress,
      deliveryLat: data.deliveryCoordinates?.latitude,
      deliveryLng: data.deliveryCoordinates?.longitude,
      estimatedBudget: data.estimatedBudget,
      deliveryFee: data.deliveryFee,
      paymentMethod: data.paymentMethod,
    })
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

  async updateDeliveryFee(orderId: string, deliveryFee: number): Promise<Order> {
    return this.api.put<Order>(`/orders/${orderId}/fee`, { deliveryFee })
  }

  async updateDeliveryStatus(orderId: string, data: UpdateDeliveryStatusInput): Promise<Order> {
    return this.api.put<Order>(`/orders/${orderId}/delivery-status`, { status: data.deliveryStatus })
  }

  async getAvailable(): Promise<Order[]> {
    return this.api.get<Order[]>('/orders/available')
  }

  async accept(orderId: string): Promise<Order> {
    return this.api.post<Order>(`/orders/${orderId}/accept`, {})
  }

  async getDriverEarnings(): Promise<CompletedDelivery[]> {
    return this.api.get<CompletedDelivery[]>('/orders/driver/earnings')
  }

  /** Contacto de la contraparte — el servidor decide a quién se lo muestra. */
  async getContact(orderId: string): Promise<OrderContact> {
    return this.api.get<OrderContact>(`/orders/${orderId}/contact`)
  }

  /** Fase 8: pedido activo del repartidor (R1 — sobrevive al reinicio). */
  async getDriverActive(): Promise<Order | null> {
    return this.api.get<Order | null>('/orders/driver/active')
  }

  async updateDriverLocation(orderId: string, data: DriverLocationInput): Promise<void> {
    return this.api.post<void>(`/orders/${orderId}/driver-location`, data)
  }

  async uploadReceipt(orderId: string, imageUri: string, actualProductCost?: number, token?: string): Promise<{ receiptUrl: string; actualProductCost?: number }> {
    const formData = new FormData()
    const filename = imageUri.split('/').pop() || 'receipt.jpg'
    const ext = filename.split('.').pop()?.toLowerCase() || 'jpg'
    const mimeType = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'

    formData.append('receipt', {
      uri: imageUri,
      name: filename,
      type: mimeType,
    } as unknown as Blob)

    if (actualProductCost !== undefined) {
      formData.append('actualProductCost', String(actualProductCost))
    }

    const response = await fetch(`${API_BASE_URL}/orders/${orderId}/receipt`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'ngrok-skip-browser-warning': 'true',
      },
      body: formData,
    })

    if (!response.ok) {
      const err = await response.json().catch(() => ({ error: 'Upload failed' }))
      throw new Error(err.error || 'Upload failed')
    }

    return response.json()
  }
}

export { OrderService }
