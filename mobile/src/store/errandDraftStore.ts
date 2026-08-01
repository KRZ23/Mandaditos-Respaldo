import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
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
  /** Epoch ms en que empezó la espera. Persistido para que el cronómetro
   *  sobreviva al cierre de la app en vez de reiniciarse en cero. */
  searchingStartedAt: number | null

  setStep: (step: ErrandStep) => void
  setPickup: (address: string, coords: Coordinates | null) => void
  setDelivery: (address: string, coords: Coordinates | null) => void
  setDescription: (description: string) => void
  setFee: (fee: number) => void
  /** Pasa a la espera en el mapa conservando los puntos, para poder dibujarlos. */
  startSearching: (orderId: string) => void
  reset: () => void
}

/** Clave de AsyncStorage. Cambiarla descarta los borradores guardados. */
const STORAGE_KEY = 'errand-draft'
/** Subir esto invalida lo guardado cuando cambia la forma del borrador. */
const STORAGE_VERSION = 1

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
  searchingStartedAt: null,
}

/**
 * Borrador del mandado en curso.
 *
 * Vive en un store y no en la pantalla porque ahora el mapa es el tab de
 * inicio: cambiar de tab para mirar los pedidos y volver no puede borrar el
 * punto que el usuario acaba de elegir en el mapa.
 *
 * Persistido en AsyncStorage: cerrar la app a mitad del alta ya no borra las
 * direcciones cargadas, y sobre todo no deja huérfana la espera —un mandado
 * creado y esperando repartidor seguía vivo en el servidor mientras la app
 * volvía al primer paso como si nada—.
 *
 * La rehidratación es asíncrona: el store arranca vacío y el estado guardado
 * llega un tick después. Quien dependa de eso debe tolerar ese instante; el
 * "sembrado" de la ubicación en HomeScreen ya lo hace, porque comprueba
 * `pickupCoords` antes de escribir y la rehidratación gana igual.
 *
 * Lo guardado NO es la fuente de verdad del pedido: al volver a `searching` el
 * HomeScreen contrasta el estado real contra el servidor, así que un mandado
 * ya aceptado, entregado o cancelado no deja la espera girando.
 */
export const useErrandDraftStore = create<ErrandDraftState>()(
  persist(
    (set) => ({
      ...EMPTY_DRAFT,

      setStep: (step) => set({ step }),
      setPickup: (pickupAddress, pickupCoords) => set({ pickupAddress, pickupCoords }),
      setDelivery: (deliveryAddress, deliveryCoords) => set({ deliveryAddress, deliveryCoords }),
      setDescription: (description) => set({ description }),
      setFee: (fee) => set({ fee }),
      startSearching: (orderId) =>
        set({ step: 'searching', searchingOrderId: orderId, searchingStartedAt: Date.now() }),
      reset: () => set(EMPTY_DRAFT),
    }),
    {
      name: STORAGE_KEY,
      version: STORAGE_VERSION,
      storage: createJSONStorage(() => AsyncStorage),
      // Solo los datos. Las acciones se recrean en cada arranque y guardarlas
      // dejaría funciones muertas en el JSON.
      partialize: (state) => ({
        step: state.step,
        pickupAddress: state.pickupAddress,
        pickupCoords: state.pickupCoords,
        deliveryAddress: state.deliveryAddress,
        deliveryCoords: state.deliveryCoords,
        description: state.description,
        fee: state.fee,
        searchingOrderId: state.searchingOrderId,
        searchingStartedAt: state.searchingStartedAt,
      }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<ErrandDraftState>
        // Un `searching` sin id de pedido no se puede resolver contra el
        // servidor: la pantalla quedaría esperando algo que no sabe identificar.
        // Puede pasar si el proceso muere entre crear el pedido y guardar.
        const isOrphanSearch = saved.step === 'searching' && !saved.searchingOrderId
        return {
          ...current,
          ...saved,
          ...(isOrphanSearch
            ? { step: 'pickup' as ErrandStep, searchingOrderId: null, searchingStartedAt: null }
            : {}),
        }
      },
    },
  ),
)
