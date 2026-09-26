import { useCallback } from 'react'
import { useFocusEffect } from '@react-navigation/native'
import { useOfertasStore } from '../store/ofertasStore'

/**
 * Calla la hoja de ofertas mientras esta pantalla ya las muestra (ciclo 69).
 *
 * Taparle al usuario con una hoja la misma lista que está mirando no le añade
 * nada y le quita la mitad de la pantalla. Se reanuda al salir, que es cuando
 * la hoja vuelve a ser la única forma de enterarse.
 */
export function useSilenciarOfertas(orderId: string | null, activo: boolean): void {
  useFocusEffect(
    useCallback(() => {
      if (!orderId || !activo) return
      const { silenciar, reanudar } = useOfertasStore.getState()
      silenciar(orderId)
      return () => reanudar(orderId)
    }, [orderId, activo]),
  )
}
