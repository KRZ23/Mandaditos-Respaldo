import { create } from 'zustand'

/**
 * Si el splash animado de arranque sigue en pantalla.
 *
 * Al abrir la app sin sesión, el login se monta DEBAJO del splash. Su banner
 * también es una animación, y correr las dos a la vez le quita fluidez al
 * splash en un teléfono modesto: el banner espera a que esto pase a `false`.
 */
export const useSplashStore = create<{ visible: boolean; hide: () => void }>((set) => ({
  visible: true,
  hide: () => set({ visible: false }),
}))
