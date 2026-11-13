import { Linking, Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { Coordinates } from '../types'

/**
 * Abrir la navegación paso a paso en la app que el repartidor prefiera.
 *
 * El mapa de la entrega dibuja el recorrido, pero no dice "gira a la derecha en
 * 200 m". Sin esto el repartidor terminaba copiando la dirección a mano.
 *
 * Se abren por **enlace universal** (`https://…`) y no por esquema propio
 * (`waze://`, `google.navigation:`) siempre que se pueda. La diferencia importa:
 * un `https` lo resuelve el sistema —abre la app si está instalada y la web si
 * no— mientras que un esquema propio exige saber de antemano si la app existe, y
 * eso en Android 11+ obliga a declarar `queries` en el manifest, o sea a un
 * config plugin y un rebuild del dev-client.
 *
 * La única excepción es `google.navigation:` en Android, que entra directo al
 * modo navegación sin pantalla intermedia. Se intenta y, si falla, se cae al
 * universal — con `try/catch` en vez de `canOpenURL`, por lo mismo de arriba.
 */

export type NavApp = 'google' | 'waze'

export const NAV_APPS: { id: NavApp; label: string; icon: string }[] = [
  { id: 'google', label: 'Google Maps', icon: 'navigate' },
  { id: 'waze', label: 'Waze', icon: 'car-sport' },
]

/** Dónde se recuerda la app elegida. Un repartidor usa siempre la misma. */
// La clave anterior podía guardarse con el interruptor activado por defecto.
const STORAGE_KEY = 'nav-app-preferida-explicita-v2'

export async function getPreferredNavApp(): Promise<NavApp | null> {
  const guardada = await AsyncStorage.getItem(STORAGE_KEY).catch(() => null)
  return guardada === 'google' || guardada === 'waze' ? guardada : null
}

export async function setPreferredNavApp(app: NavApp | null): Promise<void> {
  if (app === null) {
    await AsyncStorage.removeItem(STORAGE_KEY).catch(() => {})
    return
  }
  await AsyncStorage.setItem(STORAGE_KEY, app).catch(() => {})
}

function enlaces(destination: Coordinates, app: NavApp, origin?: Coordinates | null): { directo?: string; universal: string } {
  const { latitude, longitude } = destination

  if (app === 'waze') {
    return {
      // `navigate=yes` arranca la ruta en vez de solo centrar el mapa. Sin él,
      // Waze abre en el punto pero deja al repartidor tocando "Ir".
      universal: `https://waze.com/ul?ll=${latitude},${longitude}&navigate=yes`,
    }
  }

  return {
    // Solo Android: salta la pantalla de previsualización y empieza a guiar.
    directo: Platform.OS === 'android' && !origin ? `google.navigation:q=${latitude},${longitude}&mode=d` : undefined,
    universal: `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=driving&dir_action=navigate${origin ? `&origin=${origin.latitude},${origin.longitude}` : ''}`,
  }
}

/**
 * Abre la navegación hacia un punto.
 *
 * Devuelve `false` si no se pudo abrir nada; quien llama decide qué decir.
 */
export async function openExternalNavigation(
  destination: Coordinates,
  app: NavApp = 'google',
  origin?: Coordinates | null,
): Promise<boolean> {
  const { directo, universal } = enlaces(destination, app, origin)

  if (directo) {
    try {
      await Linking.openURL(directo)
      return true
    } catch {
      // Sin esa app, o sin permiso para consultarla. Se sigue al universal.
    }
  }

  try {
    await Linking.openURL(universal)
    return true
  } catch {
    return false
  }
}
