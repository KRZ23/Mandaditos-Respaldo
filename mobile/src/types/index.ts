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
  /** Solo presente para el repartidor asignado (PII protegida en el servidor). */
  clientName?: string
  paymentStatus?: PaymentStatus
  /** Cómo pagará el cliente: YAPE | PLIN | TARJETA | EFECTIVO (cobro externo). */
  paymentMethod?: PaymentMethod
}

/** Respuesta de GET /orders/:id/contact — solo la contraparte, nunca ambos. */
export interface OrderContact {
  counterpartRole: 'CLIENT' | 'DRIVER'
  counterpartId: string
  name: string
  phone: string
  canCall: boolean
}

export type DeliveryStatus =
  | 'ASSIGNED'
  | 'ARRIVED_TO_STORE'
  | 'IN_TRANSIT'
  | 'DELIVERED'

export type PaymentStatus = 'pending' | 'paid' | 'failed'

/** Método elegido por el cliente al crear el mandado. El cobro es externo (repartidor + receptor). */
export type PaymentMethod = 'YAPE' | 'PLIN' | 'TARJETA' | 'EFECTIVO'

export interface Coordinates {
  latitude: number
  longitude: number
}
