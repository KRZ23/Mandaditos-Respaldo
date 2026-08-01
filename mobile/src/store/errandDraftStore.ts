import { create } from 'zustand'
import type { Coordinates } from '../types'

/**
 * Paso del flujo de pedido: dónde recoger, dónde entregar, el detalle, y
 * —una vez creado— la espera en el mapa hasta que un repartidor lo tome.
 */
export type ErrandStep = 'pickup' | 'delivery' | 'details' | 'searching'

interface ErrandDraftState {
  step: ErrandStep
  pickupAddress: string
  pickupCoords: Coordinates | null
  deliveryAddress: string
  deliveryCoords: Coordinates | null
  description: string
  fee: number
  /** Pedido ya creado que espera repartidor. Solo se usa en el paso `searching`. */
  searchingOrderId: string | null

  setStep: (step: ErrandStep) => void
  setPickup: (address: string, coords: Coordinates | null) => void
  setDelivery: (address: string, coords: Coordinates | null) => void
  setDescription: (description: string) => void
  setFee: (fee: number) => void
  /** Pasa a la espera en el mapa conservando los puntos, para poder dibujarlos. */
  startSearching: (orderId: string) => void
  reset: () => void
}

/**
 * Ciclo 19: la tarifa es el precio TOTAL del mandado, lo único que paga el
 * cliente. Ya no es un extra sobre el precio de un producto.
 *
 * Sin tope (D2): el cliente puede ofrecer lo que quiera por un encargo urgente
 * o pesado, pero nunca bajar del mínimo. Debe coincidir con
 * `backend/src/config/pricing.ts` — el backend valida el mismo mínimo.
 */
export const DEFAULT_FEE = 5
export const MIN_FEE = 3
export const FEE_STEP = 0.5
/** Solo para la barra de progreso del stepper: no limita cuánto se puede ofrecer. */
export const FEE_BAR_MAX = 30

const EMPTY_DRAFT = {
  step: 'pickup' as ErrandStep,
  pickupAddress: '',
  pickupCoords: null,
  deliveryAddress: '',
  deliveryCoords: null,
  description: '',
  fee: DEFAULT_FEE,
  searchingOrderId: null,
}

/**
 * Borrador del mandado en curso.
 *
 * Vive en un store y no en la pantalla porque ahora el mapa es el tab de
 * inicio: cambiar de tab para mirar los pedidos y volver no puede borrar el
 * punto que el usuario acaba de elegir en el mapa.
 */
export const useErrandDraftStore = create<ErrandDraftState>((set) => ({
  ...EMPTY_DRAFT,

  setStep: (step) => set({ step }),
  setPickup: (pickupAddress, pickupCoords) => set({ pickupAddress, pickupCoords }),
  setDelivery: (deliveryAddress, deliveryCoords) => set({ deliveryAddress, deliveryCoords }),
  setDescription: (description) => set({ description }),
  setFee: (fee) => set({ fee }),
  startSearching: (orderId) => set({ step: 'searching', searchingOrderId: orderId }),
  reset: () => set(EMPTY_DRAFT),
}))
