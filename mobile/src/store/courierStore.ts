import { create } from 'zustand'
import { merchantService, orderService } from '../services'
import type { MerchantListItem } from '../services'
import type { Order } from '../types'

interface CourierState {
  /** Comercios cacheados por clave de query ("lat,lng" o "lat,lng,kind"). */
  merchantsCache: Map<string, MerchantListItem[]>
  /** Pedidos del cliente (solo los de tipo MERCHANT). */
  orders: Order[]
  /** Último instante en que se cargaron comercios. */
  merchantsFetchedAt: number
  /** Último instante en que se cargaron pedidos. */
  ordersFetchedAt: number
  merchantsLoading: boolean
  ordersLoading: boolean

  /** Carga comercios (o sirve de caché si tiene <60s). */
  fetchMerchants: (lat: number, lng: number, kind?: string) => Promise<MerchantListItem[]>
  /** Carga pedidos Courier (o sirve de caché si tiene <60s). */
  fetchOrders: () => Promise<Order[]>
  /** Precarga todo al entrar a Courier. */
  preload: (lat: number, lng: number) => Promise<void>
}

/** Freshness: reutilizar datos cargados hace menos de 60 s. */
const FRESH_MS = 60_000

function cacheKey(lat: number, lng: number, kind?: string): string {
  return `${lat.toFixed(4)},${lng.toFixed(4)}${kind ? `,${kind}` : ''}`
}

export const useCourierStore = create<CourierState>((set, get) => ({
  merchantsCache: new Map(),
  orders: [],
  merchantsFetchedAt: 0,
  ordersFetchedAt: 0,
  merchantsLoading: false,
  ordersLoading: false,

  fetchMerchants: async (lat, lng, kind) => {
    const key = cacheKey(lat, lng, kind)
    const state = get()
    const cached = state.merchantsCache.get(key)
    const fresh = Date.now() - state.merchantsFetchedAt < FRESH_MS

    if (cached && fresh) return cached

    set({ merchantsLoading: true })
    try {
      const data = await merchantService.getMerchants(lat, lng, kind)
      const next = new Map(state.merchantsCache)
      next.set(key, data)
      set({ merchantsCache: next, merchantsFetchedAt: Date.now() })
      return data
    } finally {
      set({ merchantsLoading: false })
    }
  },

  fetchOrders: async () => {
    const state = get()
    const fresh = Date.now() - state.ordersFetchedAt < FRESH_MS
    if (fresh && state.orders.length > 0) return state.orders

    set({ ordersLoading: true })
    try {
      const all = await orderService.list()
      const merchantOrders = all.filter((o) => o.orderKind === 'MERCHANT')
      set({ orders: merchantOrders, ordersFetchedAt: Date.now() })
      return merchantOrders
    } finally {
      set({ ordersLoading: false })
    }
  },

  preload: async (lat, lng) => {
    const state = get()
    const fresh = Date.now() - state.merchantsFetchedAt < FRESH_MS
    if (fresh) return
    // Lanza en background sin bloquear la UI.
    get().fetchMerchants(lat, lng).catch(() => {})
    get().fetchOrders().catch(() => {})
  },
}))
