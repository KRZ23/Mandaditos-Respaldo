import type { CourierStackParamList } from '../types/navigation'

/** Lo único que estas funciones usan de la pila: así sirven con el tipo de navegación de cualquier pantalla de Courier. */
interface Nav {
  getState: () => { index: number; routes: readonly { name: string; params?: object }[] }
  goBack: () => void
  reset: (state: any) => void
  navigate: (...args: any[]) => void
  replace: (...args: any[]) => void
}
type Ruta = { [K in keyof CourierStackParamList]: { name: K; params?: CourierStackParamList[K] } }[keyof CourierStackParamList]

/**
 * Deja la pila de Courier como `CourierHome` + `rutas`.
 *
 * Después de comprar, el carrito, el pago y la confirmación ya no tienen
 * sentido detrás: con `replace` quedaban debajo y "atrás" desde el seguimiento
 * devolvía a un carrito vacío.
 */
export function pilaDesdeInicio(navigation: Nav, ...rutas: Ruta[]) {
  navigation.reset({ index: rutas.length, routes: [{ name: 'CourierHome' }, ...rutas] })
}

/**
 * Ir al seguimiento de un pedido desde una pantalla que se abrió encima de él
 * (el destino y las ofertas). Si el seguimiento de ese pedido está justo
 * debajo se vuelve a él; si no, se reemplaza la pantalla actual. Nunca quedan
 * dos seguimientos apilados.
 */
export function volverAlSeguimiento(navigation: Nav, orderId: string) {
  const state = navigation.getState()
  const anterior = state.routes[state.index - 1]
  const params = anterior?.params as { orderId?: string } | undefined
  if (anterior?.name === 'CourierTracking' && params?.orderId === orderId) navigation.goBack()
  else navigation.replace('CourierTracking', { orderId })
}

/**
 * Del seguimiento al destino y las ofertas. Si esa pantalla del mismo pedido
 * ya está debajo, se vuelve a ella en vez de apilar otra.
 */
export function abrirDestino(navigation: Nav, orderId: string) {
  const state = navigation.getState()
  const anterior = state.routes[state.index - 1]
  const params = anterior?.params as { orderId?: string } | undefined
  if (anterior?.name === 'CourierDelivery' && params?.orderId === orderId) navigation.goBack()
  else navigation.navigate('CourierDelivery', { orderId })
}
