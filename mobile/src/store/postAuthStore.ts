import { create } from 'zustand'

/**
 * ¿Hay que pasar por la pantalla de carga antes de mostrar la app?
 *
 * Lo enciende `abrirSesion` (authStore) justo antes de poner el usuario: login
 * con correo, con Google, vincular Google y verificar el correo tras el
 * registro pasan todos por ahí, así que es el único punto de entrada. Lo apaga
 * la pantalla de carga al terminar. Mientras está encendido, el
 * `RootNavigator` muestra la carga en lugar de la app del rol.
 *
 * Solo se enciende para CLIENTE: su destino es el mapa, que no tiene skeleton.
 * Repartidor, comercio y admin llegan a pantallas que ya muestran el suyo, y la
 * política (docs/loading_states_policy.md) dice que ahí no va la carga.
 *
 * No se persiste: si la app se cierra a mitad, al volver la sesión se
 * restaura por el splash, como siempre.
 */
interface PostAuthState {
  pending: boolean
  begin: () => void
  finish: () => void
}

export const usePostAuthStore = create<PostAuthState>((set) => ({
  pending: false,
  begin: () => set({ pending: true }),
  finish: () => set({ pending: false }),
}))
