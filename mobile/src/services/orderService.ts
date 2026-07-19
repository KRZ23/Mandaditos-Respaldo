import { ApiService } from './api'
import { useAuthStore } from '../store/authStore'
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
    return this.api.post<Order>('/orders', {
      itemDescription: data.itemDescription,
      pickupAddress: data.pickupAddress,
      pickupLat: data.pickupCoordinates?.latitude,
      pickupLng: data.pickupCoordinates?.longitude,
      deliveryAddress: data.deliveryAddress,
      deliveryLat: data.deliveryCoordinates?.latitude,
      deliveryLng: data.deliveryCoordinates?.longitude,
      estimatedBudget: data.estimatedBudget,
      deliveryFee: 0,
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

  async updateDeliveryStatus(orderId: string, data: UpdateDeliveryStatusInput): Promise<Order> {
    return this.api.put<Order>(`/orders/${orderId}/delivery-status`, { status: data.deliveryStatus })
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

  async uploadReceipt(orderId: string, imageUri: string, actualProductCost?: number): Promise<{ receiptUrl: string; actualProductCost?: number }> {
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

    const token = useAuthStore.getState().token
    const baseURL = __DEV__ ? 'http://localhost:3000' : 'https://api.mandaditos.pe'

    const response = await fetch(`${baseURL}/orders/${orderId}/receipt`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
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
