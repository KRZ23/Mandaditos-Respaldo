import { create } from 'zustand'
import { bidService } from '../services'
import { notifyError } from '../utils/errorMessage'
import type { Bid } from '../services'

/**
 * Mis ofertas vivas (ciclo 27) — lado repartidor.
 *
 * Sin persistir a propósito: una oferta vive dos minutos, así que lo guardado
 * en disco estaría vencido antes de que la app se vuelva a abrir. Al arrancar
 * se piden al servidor con `refresh()`, que es la única fuente de verdad.
 *
 * Indexado por `orderId` y no por id de oferta: la tarjeta de la lista de
 * disponibles pregunta "¿tengo algo puesto en este mandado?", que es justo
 * eso, y el índice único de la base garantiza que solo puede haber una.
 */

/** Por qué se cayó la última oferta. Lo pinta la tarjeta hasta que se descarta. */
export type BidOutcome = 'other_driver' | 'expired' | 'busy' | 'client_rejected'

interface BidState {
  byOrderId: Record<string, Bid>
  /** Resultado pendiente de mostrar, por mandado. */
  outcomes: Record<string, BidOutcome>
  isPlacing: boolean

  refresh: () => Promise<void>
  place: (orderId: string, amount: number) => Promise<{ ok: true } | { ok: false; message: string; code?: string }>
  withdraw: (orderId: string) => Promise<boolean>
  /** Llega por socket: la oferta se cayó (venció, la eligieron a otro, o quedé ocupado). */
  markLost: (orderId: string, outcome: BidOutcome) => void
  /** El repartidor ya vio el resultado: la tarjeta vuelve a ofrecer ofertar. */
  clearOutcome: (orderId: string) => void
  /** Ganó: la oferta sale de la lista sin dejar aviso, que la pantalla de entrega ya lo dice. */
  clear: (orderId: string) => void
  reset: () => void
}

export const useBidStore = create<BidState>((set, get) => ({
  byOrderId: {},
  outcomes: {},
  isPlacing: false,

  refresh: async () => {
    try {
      const bids = await bidService.listMine()
      set({ byOrderId: Object.fromEntries(bids.map((b) => [b.orderId, b])) })
    } catch {
      // Silencioso a propósito: corre al enfocar la pantalla, y un aviso cada
      // vez que se vuelve a la lista sin red sería insoportable. Lo peor que
      // pasa es que las tarjetas no muestren la oferta que ya tengo puesta.
    }
  },

  place: async (orderId, amount) => {
    set({ isPlacing: true })
    try {
      const bid = await bidService.place(orderId, amount)
      set((state) => ({
        byOrderId: { ...state.byOrderId, [orderId]: bid },
        outcomes: omit(state.outcomes, orderId),
        isPlacing: false,
      }))
      return { ok: true }
    } catch (err) {
      set({ isPlacing: false })
      // El servidor manda el motivo real ("Termina tu entrega en curso antes de
      // ofertar por otra"); repetirlo tal cual es más útil que un texto genérico.
      const message =
        (err as { message?: string })?.message ?? 'No se pudo enviar la oferta'
      // El código distingue una regla (penalidad, fuera de línea) de un fallo.
      return { ok: false, message, code: (err as { code?: string })?.code }
    }
  },

  withdraw: async (orderId) => {
    try {
      await bidService.withdraw(orderId)
      set((state) => ({ byOrderId: omit(state.byOrderId, orderId) }))
      return true
    } catch (err) {
      // Retirar es un gesto explícito: si no se pudo, la oferta sigue viva y el
      // repartidor tiene que saberlo — su cronómetro sigue corriendo.
      notifyError(err, 'No se pudo retirar la oferta')
      return false
    }
  },

  markLost: (orderId, outcome) => {
    if (!get().byOrderId[orderId]) return
    set((state) => ({
      byOrderId: omit(state.byOrderId, orderId),
      outcomes: { ...state.outcomes, [orderId]: outcome },
    }))
  },

  clearOutcome: (orderId) =>
    set((state) => ({ outcomes: omit(state.outcomes, orderId) })),

  clear: (orderId) =>
    set((state) => ({
      byOrderId: omit(state.byOrderId, orderId),
      outcomes: omit(state.outcomes, orderId),
    })),

  reset: () => set({ byOrderId: {}, outcomes: {} }),
}))

function omit<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record
  const { [key]: _, ...rest } = record
  return rest
}
