import { useState } from 'react'
import { StyleSheet } from 'react-native'

/**
 * La barra de tabs superior se eliminó de los tres módulos: la navegación pasa
 * por el drawer y la orientación por el título del `AppHeader`, que cambia al
 * swipear. El pager se conserva porque el gesto horizontal es la forma rápida
 * de moverse entre pantallas hermanas.
 */
export const hiddenTabBar = () => null

export const pagerStyles = StyleSheet.create({
  container: {
    flex: 1,
  },
  pager: {
    flex: 1,
  },
})

interface SwipeGuard {
  swipeEnabled: boolean
  /** Listeners de la pantalla, para saber cuál está al frente. */
  listenersFor: (route: string) => { focus: () => void }
}

/**
 * Desactiva el swipe del pager mientras se ve una pantalla con mapa.
 *
 * MapLibre captura el gesto horizontal para desplazar el mapa y pelea con el
 * pager: el mapa se mueve a saltos y a veces cambia de pantalla sin querer.
 * Estaba resuelto solo en el módulo cliente; el Home del repartidor también
 * tiene mapa y se swipeaba igual, así que el mismo gesto daba dos resultados
 * distintos según el rol.
 *
 * @param routesWithMap rutas que pintan un mapa a pantalla completa
 * @param initial       ruta que se ve al abrir el módulo
 */
export function usePagerSwipeGuard(routesWithMap: string[], initial: string): SwipeGuard {
  const [active, setActive] = useState(initial)
  return {
    swipeEnabled: !routesWithMap.includes(active),
    listenersFor: (route: string) => ({ focus: () => setActive(route) }),
  }
}
