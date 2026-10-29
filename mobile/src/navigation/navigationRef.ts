import { useEffect, useState } from 'react'
import { createNavigationContainerRef } from '@react-navigation/native'
import type { RootStackParamList } from '../types/navigation'

/**
 * Navegar desde fuera de una pantalla (ciclo 69).
 *
 * La hoja de ofertas entrantes se dibuja sobre el navegador, no dentro de él:
 * tiene que aparecer esté donde esté el usuario. Ahí `useNavigation` no sirve
 * —no hay pantalla de la que colgarse— y la salida que documenta React
 * Navigation para este caso es el ref del contenedor.
 */
export const navigationRef = createNavigationContainerRef<RootStackParamList>()

/** Navega si el contenedor ya está montado; si no, no hace nada. */
export function navegar<T extends keyof RootStackParamList>(
  name: T,
  params?: RootStackParamList[T],
): void {
  if (!navigationRef.isReady()) return
  // @ts-expect-error: el ref tipa cada ruta con sus params y acá son genéricos.
  navigationRef.navigate(name, params)
}

/**
 * Nombre de la pantalla que se ve ahora, para lo que vive fuera del navegador
 * (ciclo 88: el FAB de módulo, que en el mapa del cliente se dibuja aparte).
 */
export function useRutaActual(): string | undefined {
  const [ruta, setRuta] = useState<string | undefined>(() =>
    navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : undefined,
  )
  useEffect(() => {
    const actualizar = () => setRuta(navigationRef.getCurrentRoute()?.name)
    if (navigationRef.isReady()) actualizar()
    return navigationRef.addListener('state', actualizar)
  }, [])
  return ruta
}
