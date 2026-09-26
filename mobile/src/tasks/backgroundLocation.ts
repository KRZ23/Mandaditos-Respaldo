import { Alert } from 'react-native'
import * as Location from 'expo-location'
import * as TaskManager from 'expo-task-manager'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { API_BASE_URL } from '../config/api'

/**
 * Rastreo de ubicación mientras la app no está en pantalla.
 *
 * `watchPositionAsync` solo corre en primer plano: el repartidor abría Google
 * Maps para navegar —o se le apagaba la pantalla— y dejaba de reportar. A los
 * cinco minutos sin noticias el barrido de presencia lo marcaba desconectado,
 * justo mientras hacía la entrega.
 *
 * La tarea vive fuera de React: cuando se dispara, el store puede estar recién
 * creado y el socket caído. Por eso lee el token de `AsyncStorage` y reporta
 * por HTTP, que no depende de una conexión viva.
 */
export const BACKGROUND_LOCATION_TASK = 'mandaditos-ubicacion-segundo-plano'

/** Misma clave con la que `authStore` guarda la sesión. */
const TOKEN_KEY = 'mandaditos_token'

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
    const token = await AsyncStorage.getItem(TOKEN_KEY)
    if (!token) return

    await fetch(`${API_BASE_URL}/gps/online`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'ngrok-skip-browser-warning': 'true',
      },
      body: JSON.stringify({ isOnline: true, latitude, longitude }),
    })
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
  return new Promise((resolve) => {
    Alert.alert(
      'Ubicación en segundo plano',
      'Mandaditos recopila datos de ubicación para permitir el seguimiento de las entregas en tiempo real por parte del cliente y mantener tu estado En Línea activo, incluso cuando la aplicación está cerrada o no se está usando (mientras navegas con Google Maps/Waze o con la pantalla apagada).\n\nEste rastreo solo está activo mientras permanezcas En Línea.',
      [
        {
          text: 'Ahora no',
          style: 'cancel',
          onPress: () => resolve(false),
        },
        {
          text: 'Entendido y Continuar',
          onPress: () => resolve(true),
        },
      ],
      { cancelable: false },
    )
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
 * Arranca el rastreo en segundo plano. Idempotente: si ya estaba corriendo, no
 * hace nada.
 *
 * @returns `true` si quedó activo.
 */
export async function iniciarUbicacionSegundoPlano(): Promise<boolean> {
  if (await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK)) return true
  if (!(await pedirPermisoSegundoPlano())) return false

  await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
    accuracy: Location.Accuracy.Balanced,
    // Más espaciado que en primer plano: acá no se dibuja el recorrido, solo se
    // mantiene viva la presencia y la posición aproximada.
    timeInterval: 30_000,
    distanceInterval: 50,
    // El sistema agrupa lo que pueda antes de despertar la app. Con dos minutos
    // se sigue reportando muy por debajo de los cinco que tarda el barrido en
    // apagar a alguien.
    deferredUpdatesInterval: 120_000,
    deferredUpdatesDistance: 100,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'Mandaditos — en línea',
      notificationBody: 'Compartiendo tu ubicación para recibir pedidos.',
      notificationColor: '#F15A24',
    },
  })
  return true
}

/** Detiene el rastreo. Se llama al ponerse fuera de línea y al cerrar sesión. */
export async function detenerUbicacionSegundoPlano(): Promise<void> {
  if (!(await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK))) return
  await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK)
}
