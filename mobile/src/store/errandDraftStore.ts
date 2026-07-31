import { create } from 'zustand'
import type { Coordinates } from '../types'

/** Paso del flujo de pedido: primero dónde comprar, luego dónde entregar, luego el detalle. */
export type ErrandStep = 'pickup' | 'delivery' | 'details'

interface ErrandDraftState {
  step: ErrandStep
  pickupAddress: string
  pickupCoords: Coordinates | null
  deliveryAddress: string
  deliveryCoords: Coordinates | null
  description: string
  budget: string

  setStep: (step: ErrandStep) => void
  setPickup: (address: string, coords: Coordinates | null) => void
  setDelivery: (address: string, coords: Coordinates | null) => void
  setDescription: (description: string) => void
  setBudget: (budget: string) => void
  reset: () => void
}

const EMPTY_DRAFT = {
  step: 'pickup' as ErrandStep,
  pickupAddress: '',
  pickupCoords: null,
  deliveryAddress: '',
  deliveryCoords: null,
  description: '',
  budget: '',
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
  setBudget: (budget) => set({ budget }),
  reset: () => set(EMPTY_DRAFT),
}))
