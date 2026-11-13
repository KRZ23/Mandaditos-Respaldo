import { useCallback, useEffect, useSyncExternalStore } from 'react'
import * as Location from 'expo-location'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { PIURA_CENTER } from '../config/geo'
import type { Coordinates } from '../types'

interface UseDeviceLocationResult {
  /** `null` solo en el primerísimo frame de la app; nunca vuelve a null después. */
  location: Coordinates | null
  /** `false` si el permiso fue denegado o el GPS falló (se usó el fallback). */
  isReal: boolean
  /** Vuelve a leer la posición — el botón "mi ubicación" del mapa. */
  refresh: () => Promise<Coordinates>
}

const STORAGE_KEY = 'device_location_v1'

/** Una posición del SO de hasta 5 min sirve de sobra para listar comercios cercanos. */
const LAST_KNOWN_MAX_AGE_MS = 5 * 60_000

/**
 * Techo para el fix fresco. `getCurrentPositionAsync` no tiene opción de
 * timeout y adentro de un edificio puede tardar 10-20 s; pasado esto seguimos
 * con lo que ya tengamos (última conocida o el fallback) y el fix real, si
 * llega después, entra igual y re-renderiza.
 */
const FIX_TIMEOUT_MS = 6_000

// ---------------------------------------------------------------------------
// Estado compartido a nivel de módulo.
//
// Antes cada pantalla que llamaba al hook disparaba su propio
// `getCurrentPositionAsync`, así que CourierHome, Categoría, Promociones,
// Comercios y Checkout pagaban cada una el fix de GPS completo: ~10 s de
// spinner por pantalla aunque la API respondiera al instante, porque el fetch
// de comercios está guardado detrás de `if (!location) return`. Ahora hay una
// sola lectura por sesión y todas las pantallas leen del mismo valor, que ya
// está resuelto cuando montan.
// ---------------------------------------------------------------------------

interface Snapshot {
  location: Coordinates | null
  isReal: boolean
}

// El snapshot se reemplaza entero en cada `publish` y no se toca entre medio,
// así `useSyncExternalStore` puede comparar por identidad sin re-renderizar de
// más.
let snapshot: Snapshot = { location: null, isReal: false }
let bootPromise: Promise<Coordinates> | null = null

const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): Snapshot {
  return snapshot
}

function publish(coords: Coordinates, isReal: boolean) {
  snapshot = { location: coords, isReal }
  listeners.forEach((fn) => fn())
}

function persist(coords: Coordinates) {
  AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(coords)).catch(() => {})
}

async function readPersisted(): Promise<Coordinates | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (typeof parsed?.latitude === 'number' && typeof parsed?.longitude === 'number') {
      return { latitude: parsed.latitude, longitude: parsed.longitude }
    }
  } catch {
    // Storage corrupto o vacío: seguimos por el camino normal.
  }
  return null
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promise,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ])
}

/**
 * Pide el fix fresco y lo publica cuando llegue. No bloquea a nadie: quien
 * esperaba ya recibió la mejor coordenada disponible en ese momento.
 */
async function refineInBackground() {
  try {
    const position = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    })
    const coords = {
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
    }
    publish(coords, true)
    persist(coords)
  } catch {
    // Sin fix fresco nos quedamos con lo que ya publicamos.
  }
}

/** Resuelve la ubicación lo antes posible. Corre una sola vez por sesión. */
function boot(): Promise<Coordinates> {
  if (bootPromise) return bootPromise

  bootPromise = (async () => {
    // 1. Permiso. `getForegroundPermissionsAsync` no abre diálogo, así que a
    //    partir del segundo arranque este paso es instantáneo.
    let granted = false
    try {
      const current = await Location.getForegroundPermissionsAsync()
      granted = current.status === 'granted'
      if (!granted && current.canAskAgain) {
        const asked = await Location.requestForegroundPermissionsAsync()
        granted = asked.status === 'granted'
      }
    } catch {
      granted = false
    }

    if (!granted) {
      // Sin permiso, la última coordenada guardada sigue siendo mejor que el fallback.
      const saved = await readPersisted()
      const coords = saved ?? PIURA_CENTER
      publish(coords, false)
      return coords
    }

    // 2. Camino rápido: la posición que el SO ya tiene cacheada. Vuelve en ms.
    try {
      const last = await Location.getLastKnownPositionAsync({
        maxAge: LAST_KNOWN_MAX_AGE_MS,
      })
      if (last) {
        const coords = {
          latitude: last.coords.latitude,
          longitude: last.coords.longitude,
        }
        publish(coords, true)
        persist(coords)
        // Afinamos en background; la UI ya está pintando.
        refineInBackground()
        return coords
      }
    } catch {
      // Sin última conocida seguimos al fix fresco.
    }

    // 3. Fix fresco, con techo de tiempo.
    const position = await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      FIX_TIMEOUT_MS,
    ).catch(() => null)

    if (position) {
      const coords = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      }
      publish(coords, true)
      persist(coords)
      return coords
    }

    // 4. Se agotó el tiempo o falló: arrancamos con lo último guardado (o el
    //    fallback) y dejamos el fix corriendo para que entre cuando llegue.
    const saved = await readPersisted()
    const coords = saved ?? PIURA_CENTER
    publish(coords, false)
    refineInBackground()
    return coords
  })()

  return bootPromise
}

/**
 * Arranca la lectura de ubicación SOLO si el permiso ya estaba concedido.
 *
 * Para la pantalla de carga posterior al login: deja la coordenada lista para
 * que el mapa se abra ya centrado, sin abrir el diálogo del sistema —ese le
 * corresponde al mapa, donde se entiende para qué se pide—. Es la misma lectura
 * única de `boot()`, así que el mapa no vuelve a pedirla.
 *
 * @returns la coordenada, o `null` si no hay permiso todavía.
 */
export async function precalentarUbicacion(): Promise<Coordinates | null> {
  try {
    const { status } = await Location.getForegroundPermissionsAsync()
    if (status !== 'granted') return null
  } catch {
    return null
  }
  return boot()
}

/** Fuerza una lectura nueva. Para el botón "mi ubicación". */
async function forceRefresh(): Promise<Coordinates> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync()
    if (status !== 'granted') throw new Error('permiso denegado')

    // 1. Intento rápido: última conocida del SO (en ms, sin congelar la UI)
    try {
      const last = await Location.getLastKnownPositionAsync({
        maxAge: LAST_KNOWN_MAX_AGE_MS,
      })
      if (last) {
        const coords = {
          latitude: last.coords.latitude,
          longitude: last.coords.longitude,
        }
        publish(coords, true)
        persist(coords)
        refineInBackground()
        return coords
      }
    } catch {
      // Sin última conocida, seguimos al fix fresco
    }

    // 2. Fix fresco con timeout de seguridad (en emulador o interiores no se congela)
    const position = await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      FIX_TIMEOUT_MS,
    ).catch(() => null)

    if (position) {
      const coords = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      }
      publish(coords, true)
      persist(coords)
      return coords
    }

    // 3. Fallback si hubo timeout (ej. emulador sin señal GPS simulada)
    const saved = await readPersisted()
    const coords = saved ?? snapshot.location ?? PIURA_CENTER
    publish(coords, Boolean(saved || snapshot.isReal))
    refineInBackground()
    return coords
  } catch {
    const coords = snapshot.location ?? PIURA_CENTER
    publish(coords, snapshot.isReal)
    return coords
  }
}

/**
 * Ubicación del cliente: una sola lectura compartida por toda la app, más
 * lecturas puntuales a pedido. A diferencia del repartidor (`useDriverGps`) el
 * cliente no necesita `watchPositionAsync`: solo quiere que la pantalla abra
 * donde está parado.
 */
export function useDeviceLocation(): UseDeviceLocationResult {
  const { location, isReal } = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)

  // Arranca la lectura al montar el primer consumidor; las siguientes llamadas
  // caen sobre la misma `bootPromise` y no vuelven a tocar el GPS.
  useEffect(() => {
    boot()
  }, [])

  const refresh = useCallback(() => forceRefresh(), [])

  return { location, isReal, refresh }
}
