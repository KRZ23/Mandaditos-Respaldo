import { create } from 'zustand'
import type { Order, OrderStatus, DeliveryStatus } from '../types'
import { orderService } from '../services'
import { stripeService } from '../services/stripe'

interface CreateOrderInput {
  itemDescription: string
  pickupAddress: string
  deliveryAddress: string
  estimatedBudget: number
  deliveryFee: number
}

interface OrderState {
  orders: Order[]
  activeOrder: Order | null
  isLoading: boolean

  fetchOrders: () => Promise<void>
  createOrder: (data: CreateOrderInput) => Promise<string | null>
  acceptOrder: (orderId: string) => Promise<void>
  updateOrderStatus: (orderId: string, status: OrderStatus) => Promise<void>
  updateDeliveryStatus: (orderId: string, status: DeliveryStatus) => Promise<void>
  authorizePayment: (orderId: string) => Promise<'succeeded' | 'canceled' | 'failed'>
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

  createOrder: async (data) => {
    set({ isLoading: true })
    try {
      const order = await orderService.create({
        itemDescription: data.itemDescription,
        pickupAddress: data.pickupAddress,
        deliveryAddress: data.deliveryAddress,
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

  authorizePayment: async (orderId) => {
    try {
      const { clientSecret } = await stripeService.createPaymentIntent(orderId, 0)
      await stripeService.preparePaymentSheet(clientSecret, 'Mandaditos SAC')
      return await stripeService.presentPaymentSheet()
    } catch {
      return 'failed'
    }
  },

  confirmDelivery: async (orderId) => {
    set({ isLoading: true })
    try {
      await stripeService.confirmDelivery(orderId)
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
