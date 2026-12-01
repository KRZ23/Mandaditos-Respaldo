import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Notifications from 'expo-notifications'
import { Platform } from 'react-native'
import { useCartStore } from '../store/cartStore'
import { preferenciasLocales } from './notificationPrefsService'
import { useFuncionesStore } from '../store/funcionesStore'

// ============================================================
// Carrito abandonado (2026-11-15, plan 99)
// ============================================================
// El carrito vive en el teléfono: el servidor no sabe que existe. Por eso el
// recordatorio es una notificación LOCAL que se reprograma cada vez que el
// carrito cambia y se cancela al vaciarlo (también al pagar, que lo vacía).
// Es promocional: respeta el interruptor "Promociones y ofertas".
// Con Courier apagado desde Ajustes del admin no se recuerda nada (2026-11-30).

const CLAVE_ID = 'mandaditos:recordatorio-carrito'
/** Cuánto esperar sin tocar el carrito antes de recordar. */
const ESPERA_SEGUNDOS = 2 * 60 * 60

async function cancelarAnterior(): Promise<void> {
  try {
    const id = await AsyncStorage.getItem(CLAVE_ID)
    if (id) await Notifications.cancelScheduledNotificationAsync(id)
    await AsyncStorage.removeItem(CLAVE_ID)
  } catch {
    // Nada que cancelar.
  }
}

async function reprogramar(cantidad: number): Promise<void> {
  await cancelarAnterior()
  if (cantidad === 0 || Platform.OS === 'web') return
  if (!useFuncionesStore.getState().courierEnabled) return
  const prefs = await preferenciasLocales()
  if (!prefs.promociones) return
  const { status } = await Notifications.getPermissionsAsync()
  if (status !== 'granted') return
  try {
    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Dejaste algo en tu carrito',
        body: cantidad === 1 ? 'Tu producto sigue esperándote. Termina tu pedido.' : `Tus ${cantidad} productos siguen esperándote. Termina tu pedido.`,
        data: { type: 'cart_reminder' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: ESPERA_SEGUNDOS,
        channelId: 'mandaditos-promociones',
      },
    })
    await AsyncStorage.setItem(CLAVE_ID, id)
  } catch (err) {
    console.warn('[Carrito] no se pudo programar el recordatorio:', err)
  }
}

let iniciado = false

/** Se llama una vez al montar la app. */
export function iniciarRecordatorioCarrito(): () => void {
  if (iniciado) return () => {}
  iniciado = true
  let temporizador: ReturnType<typeof setTimeout> | undefined
  const firma = (items: { id: string; quantity: number }[]) => items.map((i) => `${i.id}:${i.quantity}`).join('|')
  let ultima = firma(useCartStore.getState().items)
  const desuscribir = useCartStore.subscribe((estado) => {
    const nueva = firma(estado.items)
    if (nueva === ultima) return
    ultima = nueva
    clearTimeout(temporizador)
    // Agrupa los cambios seguidos (varios "+" en la ficha) en una sola reprogramación.
    const cantidad = estado.items.reduce((s, i) => s + i.quantity, 0)
    temporizador = setTimeout(() => void reprogramar(cantidad), 1500)
  })
  // Si el admin apaga Courier, el recordatorio que ya estaba programado se cancela.
  const desuscribirFunciones = useFuncionesStore.subscribe((estado, previo) => {
    if (previo.courierEnabled && !estado.courierEnabled) void cancelarAnterior()
  })
  if (!useFuncionesStore.getState().courierEnabled) void cancelarAnterior()
  return () => {
    iniciado = false
    clearTimeout(temporizador)
    desuscribir()
    desuscribirFunciones()
  }
}
