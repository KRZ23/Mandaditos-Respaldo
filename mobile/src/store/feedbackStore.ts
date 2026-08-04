import { create } from 'zustand'

/**
 * Avisos de la app (ciclo 29).
 *
 * Hasta acá había tres formas de decirle algo al usuario —`Alert` del sistema,
 * franjas hechas a mano en dos pantallas, y texto suelto en el login— y una
 * cuarta que era no decirle nada: 43 `catch` que apagaban el spinner y seguían
 * como si nada.
 *
 * Esto es el único canal. Vive fuera de React para que se pueda llamar desde un
 * store, un servicio o el handler global, no solo desde un componente.
 */

export type FeedbackKind = 'error' | 'warning' | 'success' | 'info'

export interface FeedbackItem {
  id: string
  kind: FeedbackKind
  message: string
  /** Segunda línea, para el detalle que no cabe en el titular. */
  detail?: string
  /** Milisegundos hasta irse solo. `null` = se queda hasta que lo toquen. */
  duration: number | null
}

interface FeedbackState {
  items: FeedbackItem[]
  push: (item: Omit<FeedbackItem, 'id' | 'duration'> & { duration?: number | null }) => string
  dismiss: (id: string) => void
  clear: () => void
}

/**
 * Cuánto dura cada tipo en pantalla.
 *
 * Los errores duran más porque suelen traer una instrucción ("espera unos
 * minutos", "revisa tu red") y leerla toma más que registrar un "listo".
 */
const DEFAULT_DURATION: Record<FeedbackKind, number> = {
  error: 5000,
  warning: 4500,
  success: 2500,
  info: 3500,
}

/**
 * Tres a la vez como mucho.
 *
 * Una ráfaga de fallos —la cola offline reintentando, por ejemplo— podría
 * apilar diez avisos y tapar la pantalla entera con el problema en vez de con
 * la app.
 */
const MAX_VISIBLE = 3

let counter = 0

export const useFeedbackStore = create<FeedbackState>((set) => ({
  items: [],

  push: ({ kind, message, detail, duration }) => {
    const id = `fb_${++counter}`
    set((state) => {
      // Sin repetidos: si el mismo mensaje ya está en pantalla, no se apila otra
      // copia. Pasa en cuanto dos peticiones fallan por la misma razón.
      const yaEsta = state.items.some((i) => i.message === message && i.kind === kind)
      if (yaEsta) return state

      const item: FeedbackItem = {
        id,
        kind,
        message,
        detail,
        duration: duration === undefined ? DEFAULT_DURATION[kind] : duration,
      }
      return { items: [...state.items, item].slice(-MAX_VISIBLE) }
    })
    return id
  },

  dismiss: (id) => set((state) => ({ items: state.items.filter((i) => i.id !== id) })),

  clear: () => set({ items: [] }),
}))

// ── Atajos ──
// Se llaman desde cualquier sitio, incluidos stores y servicios, que es donde
// están casi todos los `catch`.

export const notify = {
  error: (message: string, detail?: string) =>
    useFeedbackStore.getState().push({ kind: 'error', message, detail }),
  warning: (message: string, detail?: string) =>
    useFeedbackStore.getState().push({ kind: 'warning', message, detail }),
  success: (message: string, detail?: string) =>
    useFeedbackStore.getState().push({ kind: 'success', message, detail }),
  info: (message: string, detail?: string) =>
    useFeedbackStore.getState().push({ kind: 'info', message, detail }),
}
