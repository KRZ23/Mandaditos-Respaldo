import { useState, useSyncExternalStore } from 'react'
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

// ── Quién manda sobre el gesto horizontal ──
//
// MapLibre captura el arrastre horizontal para desplazar el mapa y pelea con
// el pager: el mapa se mueve a saltos y a veces cambia de pantalla sin querer.
//
// Hasta el ciclo 70 esto se resolvía apagando el swipe en toda la pantalla que
// tuviera mapa. Pero el Home del cliente es la pantalla inicial, así que el
// gesto parecía muerto desde que se abría la app — y el mapa solo manda
// mientras se está eligiendo un punto. Con la hoja de detalles arriba, o
// buscando repartidor, nadie arrastra nada y el pager puede quedarse el gesto.
//
// La señal vive en el módulo y no en un contexto porque quien la enciende —la
// pantalla— y quien la lee —el navigator que la contiene— no comparten props.

let mapaManda = true
const suscriptores = new Set<() => void>()

/**
 * Lo llama la pantalla con mapa: `true` mientras el mapa se esté arrastrando.
 *
 * Arranca en `true`: si una pantalla con mapa no dice nada, se asume que el
 * mapa manda. Equivocarse hacia ese lado cuesta un gesto que no responde;
 * hacia el otro, un mapa que salta de pantalla mientras lo mueven.
 */
export function setMapaManda(valor: boolean): void {
  if (mapaManda === valor) return
  mapaManda = valor
  for (const avisar of suscriptores) avisar()
}

function suscribir(avisar: () => void): () => void {
  suscriptores.add(avisar)
  return () => {
    suscriptores.delete(avisar)
  }
}

interface SwipeGuard {
  swipeEnabled: boolean
  /** Listeners de la pantalla, para saber cuál está al frente. */
  listenersFor: (route: string) => { focus: () => void }
}

/**
 * Deja el swipe del pager apagado solo cuando el mapa de la pantalla al frente
 * está capturando el gesto.
 *
 * @param routesWithMap rutas que pintan un mapa a pantalla completa
 * @param initial       ruta que se ve al abrir el módulo
 */
export function usePagerSwipeGuard(routesWithMap: string[], initial: string): SwipeGuard {
  const [active, setActive] = useState(initial)
  const capturado = useSyncExternalStore(
    suscribir,
    () => mapaManda,
    () => mapaManda,
  )

  return {
    swipeEnabled: !(routesWithMap.includes(active) && capturado),
    listenersFor: (route: string) => ({ focus: () => setActive(route) }),
  }
}
