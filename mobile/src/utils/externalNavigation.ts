import { Linking, Platform } from 'react-native'
import type { Coordinates } from '../types'

/**
 * Abre la navegación paso a paso en la app de mapas del teléfono.
 *
 * El mapa de la entrega dibuja el recorrido, pero no dice "gira a la derecha en
 * 200 m". El repartidor terminaba copiando la dirección a mano en otra app.
 *
 * Android estrena `google.navigation:`, que entra directo al modo navegación sin
 * pantalla intermedia. Si no hay Google Maps instalado —o en iOS— se cae al
 * enlace universal, que abre la app si está y el navegador si no.
 *
 * Devuelve `false` si no se pudo abrir nada: quien llama decide qué decirle al
 * usuario.
 */
export async function openExternalNavigation(destination: Coordinates): Promise<boolean> {
  const { latitude, longitude } = destination
  const universal = `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=driving`

  try {
    if (Platform.OS === 'android') {
      const turnByTurn = `google.navigation:q=${latitude},${longitude}&mode=d`
      if (await Linking.canOpenURL(turnByTurn)) {
        await Linking.openURL(turnByTurn)
        return true
      }
    }

    await Linking.openURL(universal)
    return true
  } catch {
    return false
  }
}
