import * as Location from 'expo-location'
import * as TaskManager from 'expo-task-manager'
import * as Notifications from 'expo-notifications'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { API_BASE_URL } from '../config/api'
import { apiService } from '../services'
import { getTokens } from '../lib/tokenStorage'
// Registra el handler que guarda los tokens nuevos tras un refresh (ciclo 80).
// Si la tarea despierta con la app cerrada, este es el primer módulo que corre:
// sin el handler, un refresh rotaría el token sin guardarlo y la próxima vez
// que se abriera la app la sesión estaría muerta.
import '../store/authStore'
import { confirmar } from '../store/dialogoStore'

import { Colors } from '../theme/colors'
/**
 * Rastreo de ubicación mientras la app no está en pantalla.
 *
 * `watchPositionAsync` solo corre en primer plano: el repartidor abría Google
 * Maps para navegar —o se le apagaba la pantalla— y dejaba de reportar. A los
 * cinco minutos sin noticias el barrido de presencia lo marcaba desconectado,
 * justo mientras hacía la entrega.
 *
 * La tarea vive fuera de React: cuando se dispara, el store puede estar recién
 * creado y el socket caído. Por eso lee el token del almacenamiento seguro y
 * reporta por HTTP, que no depende de una conexión viva.
 *
 * Ciclo 80: el acceso dura 15 minutos, y un repartidor en segundo plano los
 * supera en cada entrega. Antes del envío se renueva si hace falta y, si aun
 * así el servidor responde 401, se renueva una vez y se reintenta.
 */
export const BACKGROUND_LOCATION_TASK = 'mandaditos-ubicacion-segundo-plano'

/**
 * Token de acceso vigente. Si la tarea despertó con la app cerrada, el
 * `apiService` de este proceso está vacío y se carga desde el almacenamiento.
 */
async function tokenVigente(): Promise<string | null> {
  if (!apiService.getRefreshToken()) {
    const { token, refreshToken } = await getTokens()
    if (!refreshToken) return null
    apiService.setTokens(token, refreshToken)
  }
  return apiService.getValidToken()
}

function reportar(token: string, latitude: number, longitude: number): Promise<Response> {
  return fetch(`${API_BASE_URL}/gps/online`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ isOnline: true, latitude, longitude }),
  })
}

interface DatosUbicacion {
  locations: Location.LocationObject[]
}

TaskManager.defineTask<DatosUbicacion>(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
  if (error || !data?.locations?.length) return

  // El sistema puede entregar varias posiciones juntas si difirió las
  // actualizaciones. Solo interesa la última: el servidor guarda la posición
  // actual, no el rastro.
  const ultima = data.locations[data.locations.length - 1]
  const { latitude, longitude } = ultima.coords

  try {
    const token = await tokenVigente()
    if (!token) return

    const res = await reportar(token, latitude, longitude)
    // Sin cola ni reintentos de red a propósito: un punto viejo reenviado más
    // tarde pisaría la posición actual. Solo se reintenta el 401, una vez.
    if (res.status === 401 && (await apiService.refreshSession())) {
      const nuevo = apiService.getToken()
      if (nuevo) await reportar(nuevo, latitude, longitude)
    }
  } catch {
    // Sin red se pierde este punto y llegará el siguiente. Que la tarea reviente
    // sería peor: el sistema penaliza a quien falla y deja de despertarla.
  }
})

/**
 * Muestra la divulgación destacada (Prominent Disclosure) exigida por las
 * políticas de Google Play antes de solicitar el permiso de ubicación en
 * segundo plano.
 */
function mostrarAvisoUbicacionSegundoPlano(): Promise<boolean> {
  // Diálogo propio (ciclo 81), igual de explícito que exige Play: no se cierra
  // tocando fuera, hay que elegir.
  return confirmar({
    titulo: 'Ubicación en segundo plano',
    mensaje:
      'Mandaditos recopila datos de ubicación para permitir el seguimiento de las entregas en tiempo real por parte del cliente y mantener tu estado En Línea activo, incluso cuando la aplicación está cerrada o no se está usando (mientras navegas con Google Maps/Waze o con la pantalla apagada).\n\nEste rastreo solo está activo mientras permanezcas En Línea.',
    aceptar: 'Entendido y Continuar',
    cancelar: 'Ahora no',
    cerrable: false,
  })
}

/**
 * Pide el permiso de segundo plano.
 *
 * Cumple con la política de Divulgación Destacada (Prominent Disclosure) de
 * Google Play mostrando un diálogo explícito antes de invocar la solicitud del
 * sistema.
 *
 * Va aparte del de primer plano porque Android 11+ no lo concede en el mismo
 * diálogo: manda a los ajustes del sistema. Y porque el permiso de primer
 * plano tiene que estar concedido antes de pedir este.
 */
export async function pedirPermisoSegundoPlano(): Promise<boolean> {
  const primerPlano = await Location.getForegroundPermissionsAsync()
  if (primerPlano.status !== 'granted') return false

  const actual = await Location.getBackgroundPermissionsAsync()
  if (actual.status === 'granted') return true
  if (!actual.canAskAgain) return false

  const acepto = await mostrarAvisoUbicacionSegundoPlano()
  if (!acepto) return false

  const pedido = await Location.requestBackgroundPermissionsAsync()
  return pedido.status === 'granted'
}

/**
 * Permiso de notificaciones para el aviso fijo "Mandaditos — en línea" (ciclo 79).
 *
 * En Android 13+ el servicio en primer plano corre igual sin este permiso,
 * pero su notificación no aparece: el repartidor comparte su ubicación sin
 * nada en pantalla que se lo recuerde, y Google Play exige que ese aviso se
 * vea. Se pide acá y no solo al registrar las push porque aquel camino se
 * salta los emuladores y, si el usuario lo negó entonces, no volvía a
 * preguntar en el momento en que importa.
 *
 * @returns `true` si quedó concedido.
 */
export async function pedirPermisoNotificaciones(): Promise<boolean> {
  const actual = await Notifications.getPermissionsAsync()
  if (actual.granted) return true
  if (!actual.canAskAgain) return false
  const pedido = await Notifications.requestPermissionsAsync()
  return pedido.granted
}

/**
 * Versión de las opciones con que se arranca la tarea. Una tarea ya corriendo
 * conserva las opciones con que nació —sobrevive a una actualización por aire—,
 * así que al cambiarlas hay que subir este número para que se reinicie.
 *
 * 2 (2026-12-01): `distanceInterval` 50 → 0. Con 50 m el sistema solo entregaba
 * posiciones si el teléfono se movía, y un repartidor esperando estacionado con
 * la pantalla apagada dejaba de reportar: a los cinco minutos el barrido de
 * presencia lo sacaba de línea.
 */
const VERSION_OPCIONES = 2
const VERSION_OPCIONES_KEY = 'mandaditos_ubicacion_segundo_plano_version'

async function arrancarTarea(): Promise<void> {
  await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
    accuracy: Location.Accuracy.Balanced,
    // Más espaciado que en primer plano: acá no se dibuja el recorrido, solo se
    // mantiene viva la presencia y la posición aproximada.
    timeInterval: 30_000,
    // 0 a propósito: el reporte es también el "sigo aquí" del repartidor, y
    // tiene que llegar aunque esté quieto esperando un mandado.
    distanceInterval: 0,
    // El sistema agrupa lo que pueda antes de despertar la app. Con dos minutos
    // se sigue reportando muy por debajo de los cinco que tarda el barrido en
    // apagar a alguien.
    deferredUpdatesInterval: 120_000,
    deferredUpdatesDistance: 0,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'Mandaditos — en línea',
      notificationBody: 'Compartiendo tu ubicación para recibir pedidos.',
      notificationColor: Colors.primary,
    },
  })
  await AsyncStorage.setItem(VERSION_OPCIONES_KEY, String(VERSION_OPCIONES)).catch(() => {})
}

/**
 * Si la tarea corre con opciones viejas, la reinicia con las actuales.
 * @returns `true` si quedó corriendo con las opciones vigentes.
 */
async function asegurarOpcionesVigentes(): Promise<boolean> {
  if (!(await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK))) return false
  const version = await AsyncStorage.getItem(VERSION_OPCIONES_KEY).catch(() => null)
  if (version !== String(VERSION_OPCIONES)) {
    await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK)
    await arrancarTarea()
  }
  return true
}

/**
 * Arranca el rastreo en segundo plano. Idempotente: si ya estaba corriendo con
 * las opciones vigentes, no hace nada. Pide los permisos que falten.
 *
 * @returns `true` si quedó activo.
 */
export async function iniciarUbicacionSegundoPlano(): Promise<boolean> {
  if (await asegurarOpcionesVigentes()) return true
  if (!(await pedirPermisoSegundoPlano())) return false
  await arrancarTarea()
  return true
}

/**
 * Vuelve a poner el rastreo en marcha si el servidor tiene al repartidor en
 * línea y la tarea no está corriendo: Android pudo haber matado el servicio, o
 * la app se reinstaló, y el interruptor diría "En línea" sin que nada reporte
 * en segundo plano. A diferencia de `iniciarUbicacionSegundoPlano`, **no pide
 * permisos**: corre cada vez que la app vuelve a primer plano, y un diálogo ahí
 * sería un acoso.
 *
 * @returns `true` si quedó activo.
 */
export async function reanudarUbicacionSegundoPlano(): Promise<boolean> {
  if (await asegurarOpcionesVigentes()) return true
  const primerPlano = await Location.getForegroundPermissionsAsync()
  if (primerPlano.status !== 'granted') return false
  const segundoPlano = await Location.getBackgroundPermissionsAsync()
  if (segundoPlano.status !== 'granted') return false
  await arrancarTarea()
  return true
}

/** Detiene el rastreo. Se llama al ponerse fuera de línea y al cerrar sesión. */
export async function detenerUbicacionSegundoPlano(): Promise<void> {
  if (!(await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK))) return
  await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK)
}
