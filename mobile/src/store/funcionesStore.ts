import { useEffect } from 'react'
import { AppState } from 'react-native'
import { create } from 'zustand'
import { apiService } from '../services'

/**
 * Qué módulos ofrece la plataforma ahora (2026-11-30).
 *
 * El admin apaga o prende Courier desde Ajustes. La app pregunta al abrir y al
 * volver a primer plano (`GET /app/features`, sin sesión). Mientras no sabe,
 * Courier queda escondido: con el interruptor apagado, mostrarlo un segundo y
 * quitarlo sería peor que aparecer un segundo tarde. Si la consulta falla se
 * conserva lo último que se supo.
 *
 * Esconder es solo la cara: el servidor también rechaza el catálogo y el
 * checkout con Courier apagado (409 `courier_deshabilitado`).
 */
export const useFuncionesStore = create<{
  courierEnabled: boolean
  cargar: () => Promise<void>
  fijarCourier: (enabled: boolean) => void
}>((set) => ({
  courierEnabled: false,
  cargar: async () => {
    try {
      const r = await apiService.get<{ courierEnabled: boolean }>('/app/features')
      set({ courierEnabled: r.courierEnabled === true })
    } catch {
      // Sin red: se queda con lo último.
    }
  },
  fijarCourier: (enabled) => set({ courierEnabled: enabled }),
}))

/** Se monta una vez, en el `RootNavigator`. */
export function useCargarFunciones() {
  useEffect(() => {
    const { cargar } = useFuncionesStore.getState()
    cargar()
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') cargar()
    })
    return () => sub.remove()
  }, [])
}
