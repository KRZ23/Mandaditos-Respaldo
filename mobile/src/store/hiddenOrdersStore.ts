import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'

interface HiddenOrdersState {
  /** Ids que este teléfono no quiere ver en la lista. */
  hiddenIds: string[]
  hide: (orderId: string) => void
  /** Vuelve a mostrarlos todos. Sin esto, ocultar sería una trampa sin salida. */
  showAll: () => void
}

/**
 * Mandados completados que el usuario prefiere no ver.
 *
 * Solo en este teléfono, y a propósito: un mandado completado es el registro de
 * algo que pasó —con su pago y su entrega— y borrarlo del servidor sería
 * romper el historial y la contabilidad. Lo que satura es la lista, no el dato.
 *
 * Por eso tampoco viaja a la cuenta: entrar desde otro teléfono muestra el
 * historial entero, que es lo correcto para un registro.
 */
export const useHiddenOrdersStore = create<HiddenOrdersState>()(
  persist(
    (set) => ({
      hiddenIds: [],
      hide: (orderId) =>
        set((state) =>
          state.hiddenIds.includes(orderId)
            ? state
            : { hiddenIds: [...state.hiddenIds, orderId] },
        ),
      showAll: () => set({ hiddenIds: [] }),
    }),
    {
      name: 'hidden-orders',
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({ hiddenIds: state.hiddenIds }),
    },
  ),
)
