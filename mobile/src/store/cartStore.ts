import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'

/**
 * Ítems del carrito de compras (Courier / módulo de comercios).
 *
 * Persistido en AsyncStorage: cerrar la app no borra lo que el usuario
 * ya seleccionó. La rehidratación es asíncrona — quien dependa de esto
 * debe tolerar el instante en que el store arranca vacío.
 */

export interface CartSelectedOption {
  groupId: string
  groupName: string
  optionId: string
  optionName: string
  priceDelta: number
}

export interface CartItem {
  id: string
  name: string
  description: string
  price: number
  quantity: number
  options: CartSelectedOption[]
  merchantId: string
  /** Nota para la cocina ("sin cebolla"). Viaja como `note` de la línea. */
  note?: string
}

interface CartState {
  items: CartItem[]
  merchantId: string | null
  /**
   * Versión de la carta que vio el carrito. El checkout la manda y el backend
   * responde 409 `menu_changed` si los precios cambiaron mientras se elegía.
   * `null` mientras el catálogo no la haya informado.
   */
  menuVersion: number | null

  addItem: (item: Omit<CartItem, 'quantity'> & { menuVersion?: number }, quantity?: number) => void
  /** `key` viene de `cartItemKey(item)`, no del `id` del producto. */
  removeItem: (key: string) => void
  updateQuantity: (key: string, quantity: number) => void
  clearCart: () => void
  getItemCount: () => number
  /** La comida: lo único que se paga dentro de la app. */
  getSubtotal: () => number
}

/**
 * Tarifa de reparto de referencia, solo para pintarla en el carrito.
 *
 * NO se cobra en la app: el pago va partido en dos (ciclo 44). La comida se
 * prepaga acá y la tarifa se paga en la puerta, al repartidor. El importe real
 * lo estima el servidor al crear el pedido y puede cambiar con la oferta que el
 * cliente acepte cuando la comida esté lista.
 */
const ESTIMATED_DELIVERY_FEE = 5.00
const STORAGE_KEY = 'mandaditos-cart'
const STORAGE_VERSION = 1

/**
 * Clave compuesta para distinguir ítems con la misma comida pero distintas
 * opciones o distinta nota: "hamburguesa sin cebolla" no es la misma línea que
 * "hamburguesa", y sumarlas en una sola perdería la indicación de la cocina.
 */
export function cartItemKey(item: {
  id: string
  options: CartSelectedOption[]
  note?: string
}): string {
  const opciones =
    item.options.length === 0
      ? ''
      : [...item.options]
          .sort((a, b) => a.groupId.localeCompare(b.groupId) || a.optionId.localeCompare(b.optionId))
          .map((o) => `${o.groupId}:${o.optionId}`)
          .join('|')
  const nota = item.note?.trim() ? `@${item.note.trim()}` : ''
  if (!opciones && !nota) return item.id
  return `${item.id}#${opciones}${nota}`
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      merchantId: null,
      menuVersion: null,

      addItem: ({ menuVersion, ...incoming }, quantity = 1) => {
        const qty = Math.max(1, Math.floor(quantity))
        const key = cartItemKey(incoming)
        const { items, merchantId, menuVersion: current } = get()

        // Si el carrito tiene items de otro comercio, limpiarlo.
        if (merchantId && merchantId !== incoming.merchantId) {
          set({
            items: [{ ...incoming, quantity: qty }],
            merchantId: incoming.merchantId,
            menuVersion: menuVersion ?? null,
          })
          return
        }

        const nextVersion = menuVersion ?? current
        const existing = items.find((i) => cartItemKey(i) === key)
        if (existing) {
          set({
            items: items.map((i) =>
              cartItemKey(i) === key ? { ...i, quantity: i.quantity + qty } : i,
            ),
            merchantId: incoming.merchantId,
            menuVersion: nextVersion,
          })
        } else {
          set({
            items: [...items, { ...incoming, quantity: qty }],
            merchantId: incoming.merchantId,
            menuVersion: nextVersion,
          })
        }
      },

      removeItem: (key) =>
        set((state) => {
          const next = state.items.filter((i) => cartItemKey(i) !== key)
          return {
            items: next,
            merchantId: next.length === 0 ? null : state.merchantId,
            menuVersion: next.length === 0 ? null : state.menuVersion,
          }
        }),

      updateQuantity: (key, quantity) => {
        if (quantity <= 0) {
          get().removeItem(key)
          return
        }
        set((state) => ({
          items: state.items.map((i) => (cartItemKey(i) === key ? { ...i, quantity } : i)),
        }))
      },

      clearCart: () => set({ items: [], merchantId: null, menuVersion: null }),

      getItemCount: () =>
        get().items.reduce((sum, i) => sum + i.quantity, 0),

      getSubtotal: () =>
        get().items.reduce((sum, i) => {
          const optionsDelta = i.options.reduce((d, o) => d + o.priceDelta, 0)
          return sum + (i.price + optionsDelta) * i.quantity
        }, 0),

    }),
    {
      name: STORAGE_KEY,
      version: STORAGE_VERSION,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        items: state.items,
        merchantId: state.merchantId,
        menuVersion: state.menuVersion,
      }),
    },
  ),
)

export { ESTIMATED_DELIVERY_FEE }
