import { create } from 'zustand'
import type { Order, OrderStatus, DeliveryStatus, Coordinates } from '../types'
import { orderService } from '../services'

interface CreateOrderInput {
  itemDescription: string
  pickupAddress: string
  pickupCoordinates?: Coordinates
  deliveryAddress: string
  deliveryCoordinates?: Coordinates
  estimatedBudget: number
  deliveryFee: number
}

interface OrderState {
  orders: Order[]
  activeOrder: Order | null
  isLoading: boolean

  fetchOrders: () => Promise<void>
  fetchAvailableOrders: () => Promise<void>
  createOrder: (data: CreateOrderInput) => Promise<string | null>
  acceptOrder: (orderId: string) => Promise<void>
  updateOrderStatus: (orderId: string, status: OrderStatus) => Promise<void>
  applyRemoteStatus: (orderId: string, status: OrderStatus) => void
  updateDeliveryStatus: (orderId: string, status: DeliveryStatus) => Promise<void>
  confirmDelivery: (orderId: string) => Promise<void>
  uploadReceipt: (orderId: string, imageUri: string, actualProductCost?: number) => Promise<boolean>
}

export const selectAvailableOrders = (state: OrderState) =>
  state.orders.filter((o) => o.status === 'PENDING_ASSIGNMENT')

export const useOrderStore = create<OrderState>((set, get) => ({
  orders: [],
  activeOrder: null,
  isLoading: false,

  fetchOrders: async () => {
    set({ isLoading: true })
    try {
      const orders = await orderService.list()
      set({ orders, isLoading: false })
    } catch {
      set({ isLoading: false })
    }
  },

  // El repartidor no es dueño de ningún pedido, así que GET /orders (filtrado
  // por client_id) le devuelve vacío — necesita el listado de disponibles.
  fetchAvailableOrders: async () => {
    set({ isLoading: true })
    try {
      const orders = await orderService.getAvailable()
      set({ orders, isLoading: false })
    } catch {
      set({ isLoading: false })
    }
  },

  createOrder: async (data) => {
    set({ isLoading: true })
    try {
      const order = await orderService.create({
        itemDescription: data.itemDescription,
        pickupAddress: data.pickupAddress,
        pickupCoordinates: data.pickupCoordinates,
        deliveryAddress: data.deliveryAddress,
        deliveryCoordinates: data.deliveryCoordinates,
        estimatedBudget: data.estimatedBudget,
        deliveryFee: data.deliveryFee,
      })

      set((state) => ({
        orders: [...state.orders, order],
        activeOrder: order,
        isLoading: false,
      }))

      return order.id
    } catch {
      set({ isLoading: false })
      return null
    }
  },

  acceptOrder: async (orderId) => {
    set({ isLoading: true })
    try {
      await orderService.accept(orderId)
      const updated = await orderService.getById(orderId)
      set((state) => ({
        orders: state.orders.map((o) => (o.id === orderId ? updated : o)),
        activeOrder: updated,
        isLoading: false,
      }))
    } catch {
      set({ isLoading: false })
    }
  },

  updateOrderStatus: async (orderId, status) => {
    set({ isLoading: true })
    try {
      await orderService.updateStatus(orderId, { status })

      set((state) => ({
        orders: state.orders.map((o) =>
          o.id === orderId ? { ...o, status } : o
        ),
        activeOrder:
          state.activeOrder?.id === orderId
            ? { ...state.activeOrder, status }
            : state.activeOrder,
        isLoading: false,
      }))
    } catch {
      set({ isLoading: false })
    }
  },

  // El estado ya cambió en el servidor y nos llegó por socket: solo reflejarlo
  // en local, sin volver a llamar al backend.
  applyRemoteStatus: (orderId, status) => {
    set((state) => ({
      orders: state.orders.map((o) => (o.id === orderId ? { ...o, status } : o)),
      activeOrder:
        state.activeOrder?.id === orderId
          ? { ...state.activeOrder, status }
          : state.activeOrder,
    }))
  },

  updateDeliveryStatus: async (orderId, deliveryStatus) => {
    set({ isLoading: true })
    try {
      await orderService.updateDeliveryStatus(orderId, { deliveryStatus })
      const updated = await orderService.getById(orderId)
      set((state) => ({
        orders: state.orders.map((o) => (o.id === orderId ? updated : o)),
        activeOrder: updated,
        isLoading: false,
      }))
    } catch {
      set({ isLoading: false })
    }
  },

  confirmDelivery: async (orderId) => {
    set({ isLoading: true })
    try {
      await orderService.updateStatus(orderId, { status: 'COMPLETED_CONFIRMED' })
      set((state) => ({
        orders: state.orders.map((o) =>
          o.id === orderId ? { ...o, status: 'COMPLETED_CONFIRMED' } : o
        ),
        activeOrder:
          state.activeOrder?.id === orderId
            ? { ...state.activeOrder, status: 'COMPLETED_CONFIRMED' }
            : state.activeOrder,
        isLoading: false,
      }))
    } catch {
      set({ isLoading: false })
    }
  },

  uploadReceipt: async (orderId, imageUri, actualProductCost) => {
    set({ isLoading: true })
    try {
      const { useAuthStore } = await import('./authStore')
      const token = useAuthStore.getState().token
      const result = await orderService.uploadReceipt(orderId, imageUri, actualProductCost, token ?? undefined)
      set((state) => ({
        orders: state.orders.map((o) =>
          o.id === orderId ? { ...o, receiptImageUrl: result.receiptUrl } : o
        ),
        activeOrder:
          state.activeOrder?.id === orderId
            ? { ...state.activeOrder, receiptImageUrl: result.receiptUrl }
            : state.activeOrder,
        isLoading: false,
      }))
      return true
    } catch {
      set({ isLoading: false })
      return false
    }
  },
}))
