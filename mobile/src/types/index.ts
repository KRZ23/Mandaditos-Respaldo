export type UserRole = 'CLIENT' | 'DRIVER' | 'PLATFORM_ADMIN'

export interface User {
  id: string
  email: string
  firstName: string
  lastName: string
  phone: string
  role: UserRole
}

export type OrderStatus =
  | 'PENDING_ASSIGNMENT'
  | 'ASSIGNED'
  | 'PURCHASING'
  | 'IN_TRANSIT'
  | 'DELIVERED'
  | 'COMPLETED_CONFIRMED'
  | 'CANCELLED'

export interface Order {
  id: string
  clientId: string
  status: OrderStatus
  itemDescription: string
  pickupAddress: string
  pickupLat?: number | null
  pickupLng?: number | null
  deliveryAddress: string
  deliveryLat?: number | null
  deliveryLng?: number | null
  estimatedBudget: number
  actualProductCost?: number
  deliveryFee: number
  receiptImageUrl?: string | null
  createdAt: string
  driverId?: string
  driverName?: string
  paymentStatus?: PaymentStatus
}

export type DeliveryStatus =
  | 'ASSIGNED'
  | 'ARRIVED_TO_STORE'
  | 'IN_TRANSIT'
  | 'DELIVERED'

export type PaymentStatus = 'AUTHORIZED' | 'CAPTURED' | 'REFUNDED' | 'FAILED'

export interface Coordinates {
  latitude: number
  longitude: number
}
