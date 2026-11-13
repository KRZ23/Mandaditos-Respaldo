import { create } from 'zustand'
import type { Order, OrderStatus, DeliveryStatus, Coordinates, PaymentMethod } from '../types'
import type { CancelMotivo } from '../services/orderService'
import { orderService } from '../services'
import { seguirPedido } from '../ws/trackingSocket'
import { useOfertasStore } from './ofertasStore'
import { notifyError } from '../utils/errorMessage'

interface CreateOrderInput {
  /** Ciclo 73: km de la ruta que midió el mapa. El servidor los acota. */
  routeKm?: number
  itemDescription: string
  pickupAddress: string
  pickupCoordinates?: Coordinates
  deliveryAddress: string
  deliveryCoordinates?: Coordinates
  deliveryFee: number
  paymentMethod: PaymentMethod
  // ── Detalles de la solicitud (ciclo 23) — todos opcionales ──
  deliveryMode?: string
  itemCategory?: string
  senderPhone?: string
  recipientPhone?: string
  driverNotes?: string
  // ── Para quién es el mandado (ciclo 26) ──
  recipientType?: string
  recipientName?: string
}

interface OrderState {
  orders: Order[]
  activeOrder: Order | null
  isLoading: boolean
  /**
   * Cuándo llegó la última lista completa (ms). La pantalla de carga posterior
   * al login la deja puesta, y el drawer del cliente la mira para no volver a
   * pedir lo mismo un instante después.
   */
  ordersFetchedAt: number | null

  fetchOrders: () => Promise<void>
  /**
   * Lo mismo que `fetchOrders`, pero sin avisos y relanzando el error: la usa
   * la pantalla de carga, que decide si reintenta o muestra "tarda más".
   */
  preloadOrders: () => Promise<void>
  fetchAvailableOrders: () => Promise<void>
  setActiveOrder: (order: Order | null) => void
  /** Plan 91: código del último rechazo de `createOrder` (`too_many_active`, `cooldown`…). */
  ultimoRechazoAlCrear: string | null
  createOrder: (data: CreateOrderInput) => Promise<string | null>
  /** Ganó una oferta: trae el pedido entero y lo deja como entrega activa. */
  adoptWonOrder: (orderId: string) => Promise<boolean>
  /**
   * `lateCancelAck` (ciclo 77): el cliente aceptó el aviso de la cláusula 5. El
   * servidor lo exige para cancelar con el encargo ya recogido.
   */
  updateOrderStatus: (
    orderId: string,
    status: OrderStatus,
    opts?: { lateCancelAck?: true; cancelMotivo?: CancelMotivo; cancelNotas?: string; soloSiBuscando?: true },
  ) => Promise<boolean>
  /** Orden cancelada/borrada en el servidor: sale del store (historial limpio). */
  removeOrder: (orderId: string) => void
  /** Mandado nuevo anunciado por socket: entra en la lista de disponibles. */
  addAvailableOrder: (order: Order) => void
  /** Lo tomó otro repartidor: sale de la lista, sin tocar lo que ya es mío. */
  removeAvailableOrder: (orderId: string) => void
  applyRemoteStatus: (orderId: string, status: OrderStatus) => void
  /** Cambia campos sueltos de un pedido que avisó el servidor (sin pedirlo de nuevo). */
  patchOrder: (orderId: string, patch: Partial<Order>) => void
  updateDeliveryFee: (orderId: string, fee: number) => Promise<boolean>
  applyRemoteFee: (orderId: string, fee: number) => void
  updateDeliveryStatus: (orderId: string, status: DeliveryStatus, coordinates?: Coordinates) => Promise<void>
  confirmDelivery: (orderId: string) => Promise<void>
  /** @deprecated Ciclo 19 — la app ya no lo llama. Vuelve como prueba de recojo por chat (D3). */
  uploadReceipt: (orderId: string, imageUri: string) => Promise<boolean>
}


export const selectAvailableOrders = (state: OrderState) =>
  state.orders.filter((o) => o.status === 'PENDING_ASSIGNMENT')

/**
 * Lo que ve el cliente en "Mis Mandados". Un pedido cancelado deja de existir
 * para él: el servidor lo borra, pero esto cubre la ventana entre la
 * cancelación y el refresco, y el caso de que lo cancele la otra parte.
 *
 * Devuelve un array nuevo en cada llamada: consumir con `useShallow`.
 */
export const selectVisibleOrders = (state: OrderState) =>
  state.orders.filter((o) => o.status !== 'CANCELLED')

/**
 * Lo que se ve en "Mis Mandados": los mandados y nada más.
 *
 * `GET /orders` devuelve TODOS los pedidos del cliente, y desde el ciclo 44 eso
 * incluye los de comercio. Sin este filtro un pedido de comida aparecía en la
 * lista de mandados, con su tarjeta de recojo y entrega, en el otro módulo.
 * El seguimiento sí los admite: una vez asignado, un pedido de comercio se
 * sigue igual que un mandado.
 */
export const selectErrandOrders = (state: OrderState) =>
  state.orders.filter((o) => o.status !== 'CANCELLED' && o.orderKind !== 'MERCHANT')

/** Estados de un mandado que el cliente todavía tiene entre manos. */
const EN_CURSO_CLIENTE: OrderStatus[] = ['PENDING_ASSIGNMENT', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED']

/**
 * 2026-11-12: los mandados vivos del cliente, que pueden ser varios (hasta
 * `MAX_MANDADOS_VIVOS`). Sin Courier, que se sigue desde su módulo. Incluye
 * `DELIVERED` porque falta confirmarlo, aunque ya no ocupe hueco para el tope.
 *
 * Arma un array nuevo: se usa con `useShallow`, que compara elemento por
 * elemento, para no re-renderizar en cada cambio del store.
 */
export const selectMandadosEnCurso = (state: OrderState): Order[] =>
  state.orders.filter((o) => o.orderKind !== 'MERCHANT' && EN_CURSO_CLIENTE.includes(o.status))

/** Estados en los que ya hay un repartidor trabajando el pedido. */
const TRACKABLE: OrderStatus[] = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED']

/**
 * Se puede seguir en vivo: hay un repartidor asignado y en movimiento.
 *
 * Seguir un mandado que todavía nadie tomó no tiene sentido —no hay posición ni
 * avance que mostrar—, así que el seguimiento se ofrece solo a partir de acá.
 */
export const isTrackable = (order: Order | null | undefined): boolean =>
  !!order && TRACKABLE.includes(order.status)

/**
 * El mandado en curso al que se vuelve desde el aviso de "Pedir".
 *
 * Devuelve una referencia del array, no un objeto nuevo, así que se consume sin
 * `useShallow`. El más reciente si hay varios: es el que el usuario acaba de
 * dejar.
 */
export const selectTrackableOrder = (state: OrderState): Order | null => {
  // Solo mandados: un pedido de Courier se sigue desde Courier. Con él acá, el
  // aviso de "Pedir" llevaba al seguimiento de Mandados, y si el repartidor
  // lo soltaba, la espera de Mandados se armaba con un pedido de comida.
  const esMandado = (o: Order | null | undefined) => isTrackable(o) && o!.orderKind !== 'MERCHANT'
  if (esMandado(state.activeOrder)) return state.activeOrder
  for (let i = state.orders.length - 1; i >= 0; i--) {
    if (esMandado(state.orders[i])) return state.orders[i]
  }
  return null
}

export const useOrderStore = create<OrderState>((set, get) => ({
  orders: [],
  activeOrder: null,
  isLoading: false,
  ultimoRechazoAlCrear: null,
  ordersFetchedAt: null,

  fetchOrders: async () => {
    set({ isLoading: true })
    try {
      const orders = await orderService.list()
      set({ orders, isLoading: false, ordersFetchedAt: Date.now() })
    } catch (err) {
      set({ isLoading: false })
      // Una lectura que falla deja la lista como estaba, así que el aviso es lo
      // único que distingue "no tienes mandados" de "no pudimos consultarlos".
      notifyError(err, 'No pudimos cargar tus mandados')
    }
  },

  preloadOrders: async () => {
    const orders = await orderService.list()
    set({ orders, ordersFetchedAt: Date.now() })
  },

  // El repartidor no es dueño de ningún pedido, así que GET /orders (filtrado
  // por client_id) le devuelve vacío — necesita el listado de disponibles.
  fetchAvailableOrders: async () => {
    set({ isLoading: true })
    try {
      const orders = await orderService.getAvailable()
      set({ orders, isLoading: false })
    } catch (err) {
      set({ isLoading: false })
      notifyError(err, 'No pudimos cargar los mandados disponibles')
    }
  },

  // Fase 8 (R1): restaura la entrega en curso tras reiniciar la app.
  setActiveOrder: (order) => {
    set((state) => ({
      orders: order && !state.orders.some((o) => o.id === order.id)
        ? [...state.orders, order]
        : state.orders,
      activeOrder: order,
    }))
  },

  createOrder: async (data) => {
    set({ ultimoRechazoAlCrear: null })
    set({ isLoading: true })
    try {
      const order = await orderService.create({
        itemDescription: data.itemDescription,
        pickupAddress: data.pickupAddress,
        pickupCoordinates: data.pickupCoordinates,
        deliveryAddress: data.deliveryAddress,
        deliveryCoordinates: data.deliveryCoordinates,
        deliveryFee: data.deliveryFee,
        routeKm: data.routeKm,
        paymentMethod: data.paymentMethod,
        deliveryMode: data.deliveryMode,
        itemCategory: data.itemCategory,
        senderPhone: data.senderPhone,
        recipientPhone: data.recipientPhone,
        driverNotes: data.driverNotes,
        recipientType: data.recipientType,
        recipientName: data.recipientName,
      })

      set((state) => ({
        orders: [...state.orders, order],
        activeOrder: order,
        isLoading: false,
      }))

      // Ciclo 68: entrar ya a su room. Las ofertas van ahí, y esperar a que el
      // cliente abra el seguimiento era perderse las primeras.
      seguirPedido(order.id)
      useOfertasStore.getState().registrarRubro(order.id, 'ERRAND')

      return order.id
    } catch (err) {
      // Antes devolvía `null` en silencio y la hoja mostraba un "No se pudo
      // crear el pedido" fijo, sin decir por qué. El motivo lo tiene el
      // servidor —un teléfono inválido, una tarifa por debajo del mínimo— y
      // desde el ciclo 28 llega hasta acá intacto.
      // Plan 91: el código del rechazo queda a mano para que el mapa ofrezca
      // "Ver tus mandados" con `too_many_active`.
      set({ isLoading: false, ultimoRechazoAlCrear: (err as { code?: string })?.code ?? null })
      notifyError(err, 'No se pudo crear el mandado')
      return null
    }
  },

  /**
   * El mandado que acabo de ganar (ciclo 27).
   *
   * Sustituye a `acceptOrder`: aceptar ya no lo decide el repartidor, así que
   * lo único que queda de aquel camino es traerse el pedido entero cuando el
   * servidor avisa por `bid:accepted`.
   */
  adoptWonOrder: async (orderId) => {
    try {
      const order = await orderService.getById(orderId)
      set((state) => ({
        orders: state.orders.some((o) => o.id === orderId)
          ? state.orders.map((o) => (o.id === orderId ? order : o))
          : [...state.orders, order],
        activeOrder: order,
      }))
      return true
    } catch (err) {
      notifyError(err, 'Ganaste el mandado, pero no pudimos cargarlo. Revisa tu conexión')
      return false
    }
  },

  updateOrderStatus: async (orderId, status, opts) => {
    set({ isLoading: true })
    try {
      await orderService.updateStatus(orderId, { status, ...opts })

      if (status === 'CANCELLED') {
        // El servidor borró la orden: se va del store para siempre.
        set((state) => ({
          orders: state.orders.filter((o) => o.id !== orderId),
          activeOrder: state.activeOrder?.id === orderId ? null : state.activeOrder,
          isLoading: false,
        }))
      } else {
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
      }
      return true
    } catch (err) {
      set({ isLoading: false })
      notifyError(err, 'No se pudo actualizar el mandado')
      return false
    }
  },

  removeOrder: (orderId) => {
    set((state) => ({
      orders: state.orders.filter((o) => o.id !== orderId),
      activeOrder: state.activeOrder?.id === orderId ? null : state.activeOrder,
    }))
  },

  addAvailableOrder: (order) => {
    set((state) =>
      state.orders.some((o) => o.id === order.id)
        ? state
        : { orders: [order, ...state.orders] },
    )
  },

  // Solo saca pedidos que siguen esperando repartidor. El que acepta recibe su
  // propio `order:taken`, y sin este filtro se borraría a sí mismo el pedido
  // que acaba de tomar: para entonces ya está en ASSIGNED.
  removeAvailableOrder: (orderId) => {
    set((state) => ({
      orders: state.orders.filter(
        (o) => o.id !== orderId || o.status !== 'PENDING_ASSIGNMENT',
      ),
    }))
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

  patchOrder: (orderId, patch) => {
    set((state) => ({
      orders: state.orders.map((o) => (o.id === orderId ? { ...o, ...patch } : o)),
      activeOrder:
        state.activeOrder?.id === orderId ? { ...state.activeOrder, ...patch } : state.activeOrder,
    }))
  },

  // Optimista: el fee se refleja al toque; el server confirma por socket.
  // Sin isLoading — los taps de fee no deben parpadear el spinner global.
  updateDeliveryFee: async (orderId, fee) => {
    const { orders, activeOrder } = get()
    set({
      orders: orders.map((o) => (o.id === orderId ? { ...o, deliveryFee: fee } : o)),
      activeOrder:
        activeOrder?.id === orderId ? { ...activeOrder, deliveryFee: fee } : activeOrder,
    })
    try {
      await orderService.updateDeliveryFee(orderId, fee)
      return true
    } catch (err) {
      // Se revierte al valor anterior. Sin esto, la pantalla se quedaba
      // mostrando una tarifa que el servidor nunca aceptó: el cliente creía
      // haber subido su oferta y los repartidores seguían viendo la de antes.
      set({ orders, activeOrder })
      notifyError(err, 'No se pudo cambiar la tarifa')
      return false
    }
  },

  // Fee ya persistido en el servidor y recibido por socket: solo reflejarlo.
  applyRemoteFee: (orderId, fee) => {
    set((state) => ({
      orders: state.orders.map((o) => (o.id === orderId ? { ...o, deliveryFee: fee } : o)),
      activeOrder:
        state.activeOrder?.id === orderId
          ? { ...state.activeOrder, deliveryFee: fee }
          : state.activeOrder,
    }))
  },

  updateDeliveryStatus: async (orderId, deliveryStatus, coordinates) => {
    set({ isLoading: true })
    try {
      await orderService.updateDeliveryStatus(orderId, {
        deliveryStatus,
        latitude: coordinates?.latitude,
        longitude: coordinates?.longitude,
      })
      const updated = await orderService.getById(orderId)
      set((state) => ({
        orders: state.orders.map((o) => (o.id === orderId ? updated : o)),
        activeOrder: updated,
        isLoading: false,
      }))
    } catch (err) {
      set({ isLoading: false })
      // Encolado sin red: `api.ts` ya lo puso en la cola offline, y avisar de
      // "error" sería mentir. El resto sí es un fallo que hay que contar.
      notifyError(err, 'No se pudo guardar el avance de la entrega')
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
    } catch (err) {
      set({ isLoading: false })
      notifyError(err, 'No se pudo confirmar la entrega')
    }
  },

  uploadReceipt: async (orderId, imageUri) => {
    set({ isLoading: true })
    try {
      const { useAuthStore } = await import('./authStore')
      const token = useAuthStore.getState().token
      const result = await orderService.uploadReceipt(orderId, imageUri, token ?? undefined)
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
    } catch (err) {
      set({ isLoading: false })
      notifyError(err, 'No se pudo subir la foto')
      return false
    }
  },
}))
