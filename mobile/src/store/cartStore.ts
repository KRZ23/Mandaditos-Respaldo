import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { confirmar } from './dialogoStore'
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
  photoUrl?: string | null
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
  /**
   * Plan 84: la carta desde la que se arma el pedido. Un pedido, una carta:
   * cambiar de carta vacía el carrito igual que cambiar de comercio. `null` en
   * carritos anteriores o con un backend sin cartas.
   */
  listId: string | null

  addItem: (
    item: Omit<CartItem, 'quantity'> & { menuVersion?: number; listId?: string | null },
    quantity?: number,
  ) => Promise<boolean>
  /** `key` viene de `cartItemKey(item)`, no del `id` del producto. */
  removeItem: (key: string) => void
  updateQuantity: (key: string, quantity: number) => void
  syncItemPhotos: (merchantId: string, photos: Record<string, string | null>) => void
  clearCart: () => void
  getItemCount: () => number
  /** La comida: lo único que se paga dentro de la app. */
  getSubtotal: () => number
}

const STORAGE_KEY = 'mandaditos-cart'
const STORAGE_VERSION = 2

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
      listId: null,

      addItem: async ({ menuVersion, listId: incomingList = null, ...incoming }, quantity = 1) => {
        const qty = Math.max(1, Math.floor(quantity))
        const key = cartItemKey(incoming)
        // El consentimiento corresponde al contenido exacto que se reemplaza.
        // Si cambia mientras el diálogo está abierto, se comprueba otra vez.
        const otraCarta = () => {
          const { listId } = get()
          return !!listId && !!incomingList && listId !== incomingList
        }
        while (get().items.length && get().merchantId && (get().merchantId !== incoming.merchantId || otraCarta())) {
          const snapshot = get()
          const count = snapshot.items.reduce((total, item) => total + item.quantity, 0)
          // Plan 84: mismo local, otra carta ("Pizzas" y "Postres" de la misma cocina).
          const queCambia = snapshot.merchantId === incoming.merchantId ? 'carta' : 'comercio'
          const accepted = await confirmar({
            titulo: `¿Cambiar de ${queCambia}?`,
            mensaje: `Tu carrito tiene ${count} ${count === 1 ? 'producto' : 'productos'} de ${queCambia === 'carta' ? 'otra carta' : 'otro comercio'}. Si continúas, se quitarán y se agregará «${incoming.name}». Solo puedes pedir de ${queCambia === 'carta' ? 'una carta' : 'un comercio'} por pedido.`,
            aceptar: `Cambiar de ${queCambia}`,
            cancelar: 'Conservar carrito',
            destructivo: true,
          })
          if (!accepted) return false
          if (get().items !== snapshot.items || get().merchantId !== snapshot.merchantId) continue
          set({
            items: [{ ...incoming, quantity: qty }],
            merchantId: incoming.merchantId,
            menuVersion: menuVersion ?? null,
            listId: incomingList,
          })
          return true
        }
        const { items, menuVersion: current } = get()
        // Plan 84: si se mezcla un producto agregado sin carta (un enlace viejo),
        // el pedido deja de ser de una carta y sigue el camino de siempre.
        const nextList = items.length === 0 ? incomingList : incomingList === get().listId ? incomingList : null

        const nextVersion = menuVersion ?? current
        const existing = items.find((i) => cartItemKey(i) === key)
        if (existing) {
          set({
            items: items.map((i) =>
              cartItemKey(i) === key ? { ...i, quantity: i.quantity + qty, photoUrl: incoming.photoUrl ?? i.photoUrl } : i,
            ),
            merchantId: incoming.merchantId,
            menuVersion: nextVersion,
            listId: nextList,
          })
        } else {
          set({
            items: [...items, { ...incoming, quantity: qty }],
            merchantId: incoming.merchantId,
            menuVersion: nextVersion,
            listId: nextList,
          })
        }
        return true
      },

      removeItem: (key) =>
        set((state) => {
          const next = state.items.filter((i) => cartItemKey(i) !== key)
          return {
            items: next,
            merchantId: next.length === 0 ? null : state.merchantId,
            menuVersion: next.length === 0 ? null : state.menuVersion,
            listId: next.length === 0 ? null : state.listId,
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

      // Completa carritos guardados antes de incluir fotos, sin recalcular importes.
      syncItemPhotos: (merchantId, photos) => {
        const state = get()
        if (state.merchantId !== merchantId) return
        let changed = false
        const items = state.items.map(item => {
          if (!(item.id in photos) || item.photoUrl === photos[item.id]) return item
          changed = true
          return { ...item, photoUrl: photos[item.id] }
        })
        if (changed) set({ items })
      },

      clearCart: () => set({ items: [], merchantId: null, menuVersion: null, listId: null }),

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
        listId: state.listId,
      }),
      // Plan 84: los carritos guardados antes no tenían carta; siguen el camino de siempre.
      migrate: (persisted) => ({ listId: null, ...(persisted as object) }) as never,
    },
  ),
)

