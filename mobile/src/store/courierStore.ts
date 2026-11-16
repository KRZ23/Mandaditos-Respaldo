import { create } from 'zustand'
import { merchantService, orderService } from '../services'
import type { MerchantListItem, Merchant, MerchantMenu } from '../services'
import type { Order } from '../types'

interface CourierState {
  /** Comercios cacheados por clave de query ("lat,lng" o "lat,lng,kind"). */
  merchantsCache: Map<string, MerchantListItem[]>
  /** Detalle de comercio cacheado por id. */
  merchantDetailCache: Map<string, Merchant>
  /** Menú cacheado por id. */
  menuCache: Map<string, MerchantMenu>
  /** Pedidos del cliente (solo los de tipo MERCHANT). */
  orders: Order[]
  /** Último instante en que se cargaron comercios. */
  merchantsFetchedAt: number
  /** Timestamps por key para merchants. */
  merchantsCacheTs: Map<string, number>
  /** Último instante en que se cargaron pedidos. */
  ordersFetchedAt: number
  merchantsLoading: boolean
  ordersLoading: boolean

  /** Carga comercios (o sirve de caché si tiene <5 min). */
  fetchMerchants: (lat: number, lng: number, kind?: string) => Promise<MerchantListItem[]>
  /** Fuerza refetch ignorando caché. */
  refreshMerchants: (lat: number, lng: number, kind?: string) => Promise<MerchantListItem[]>
  /** Carga detalle de comercio. `forzar` ignora la caché. */
  fetchMerchantDetail: (id: string, forzar?: boolean) => Promise<Merchant>
  /** Carga menú. `forzar` ignora la caché. */
  fetchMenu: (id: string, forzar?: boolean, listId?: string | null) => Promise<MerchantMenu>
  /** Carga pedidos Courier (o sirve de caché si tiene <5 min). */
  fetchOrders: () => Promise<Order[]>
  /** Relee los pedidos ignorando la caché. */
  refreshOrders: () => Promise<Order[]>
  /** Precarga todo al entrar a Courier. */
  preload: (lat: number, lng: number) => Promise<void>
}

/** Freshness: reutilizar datos cargados hace menos de 5 min. */
const FRESH_MS = 5 * 60_000

/**
 * Redondea coordenadas a 3 decimales (~111 m).
 * Evita cache miss por jitter de GPS (e.g. -5.08921 vs -5.08919).
 */
function roundCoord(n: number): string {
  return n.toFixed(3)
}

function cacheKey(lat: number, lng: number, kind?: string): string {
  return `${roundCoord(lat)},${roundCoord(lng)}${kind ? `,${kind}` : ''}`
}

export const useCourierStore = create<CourierState>((set, get) => ({
  merchantsCache: new Map(),
  merchantDetailCache: new Map(),
  menuCache: new Map(),
  orders: [],
  merchantsFetchedAt: 0,
  merchantsCacheTs: new Map(),
  ordersFetchedAt: 0,
  merchantsLoading: false,
  ordersLoading: false,

  fetchMerchants: async (lat, lng, kind) => {
    const key = cacheKey(lat, lng, kind)
    const state = get()
    const cached = state.merchantsCache.get(key)
    const ts = state.merchantsCacheTs.get(key) ?? 0
    const fresh = Date.now() - ts < FRESH_MS

    // Las promociones son personales y los cupos cambian con cada pedido.

    set({ merchantsLoading: true })
    try {
      const data = await merchantService.getMerchants(lat, lng, kind)
      const next = new Map(state.merchantsCache)
      next.set(key, data)
      const nextTs = new Map(state.merchantsCacheTs)
      nextTs.set(key, Date.now())
      set({ merchantsCache: next, merchantsCacheTs: nextTs })
      return data
    } finally {
      set({ merchantsLoading: false })
    }
  },

  refreshMerchants: async (lat, lng, kind) => {
    const key = cacheKey(lat, lng, kind)
    set({ merchantsLoading: true })
    try {
      const data = await merchantService.getMerchants(lat, lng, kind)
      const state = get()
      const next = new Map(state.merchantsCache)
      next.set(key, data)
      const nextTs = new Map(state.merchantsCacheTs)
      nextTs.set(key, Date.now())
      set({ merchantsCache: next, merchantsCacheTs: nextTs })
      return data
    } finally {
      set({ merchantsLoading: false })
    }
  },

  refreshOrders: async () => {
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

  // Sin `forzar`, estas dos cachés no vencen nunca: un comercio que cierra o
  // cambia su carta seguiría viéndose igual el resto de la sesión.
  fetchMerchantDetail: async (id, forzar = false) => {
    const state = get()
    const cached = state.merchantDetailCache.get(id)
    if (cached && !forzar) return cached

    const data = await merchantService.getMerchant(id)
    const next = new Map(state.merchantDetailCache)
    next.set(id, data)
    set({ merchantDetailCache: next })
    return data
  },

  fetchMenu: async (id, forzar = false, listId = null) => {
    const state = get()

    const data = await merchantService.getMerchantMenu(id, listId)
    const next = new Map(state.menuCache)
    // Plan 84: dos cartas del mismo local son dos menús.
    next.set(listId ? `${id}:${listId}` : id, data)
    set({ menuCache: next })
    return data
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
    const key = cacheKey(lat, lng)
    const ts = state.merchantsCacheTs.get(key) ?? 0
    const fresh = Date.now() - ts < FRESH_MS
    if (fresh) return
    // Lanza en background sin bloquear la UI.
    get().fetchMerchants(lat, lng).catch(() => {})
    get().fetchOrders().catch(() => {})
  },
}))
