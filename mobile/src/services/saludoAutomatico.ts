import AsyncStorage from '@react-native-async-storage/async-storage'
import { useAuthStore } from '../store/authStore'
import { useChatStore } from '../store/chatStore'
import { useOrderStore } from '../store/orderStore'
import { getPublicKey } from './keyService'

/**
 * 2026-11-17. Mensaje predeterminado que el repartidor manda solo al ser
 * elegido: el cliente ve de inmediato quién va y que el chat ya funciona.
 *
 * Lo manda el teléfono del repartidor porque el chat es E2EE: el servidor no
 * puede escribir un mensaje cifrado en nombre de nadie. Sale una sola vez por
 * pedido (marca en AsyncStorage), aunque el aviso de asignación llegue dos
 * veces o la app se reinicie.
 */
const CLAVE = (orderId: string) => `saludo-enviado:${orderId}`

export function textoSaludo(nombre: string, comercio?: string | null): string {
  const destino = comercio ? `a ${comercio} a recoger tu pedido` : 'al punto de recojo'
  return `¡Hola! Soy ${nombre}, tu repartidor 🛵 Ya acepté tu pedido y voy camino ${destino}. Cualquier indicación, escríbeme por aquí.`
}

export async function enviarSaludoAutomatico(orderId: string): Promise<void> {
  try {
    if (await AsyncStorage.getItem(CLAVE(orderId))) return
    const user = useAuthStore.getState().user
    const order = useOrderStore.getState().orders.find((o) => o.id === orderId)
    if (!user || user.role !== 'DRIVER' || !order?.clientId) return
    const peerPublicKey = await getPublicKey(order.clientId)
    // Sin la llave del cliente no se puede cifrar; no se marca, para que un
    // reintento posterior (otra asignación del mismo pedido) pueda enviarlo.
    if (!peerPublicKey) return
    await AsyncStorage.setItem(CLAVE(orderId), '1')
    await useChatStore.getState().sendMessage({
      orderId,
      recipientId: order.clientId,
      peerPublicKey,
      text: textoSaludo(user.firstName, order.orderKind === 'MERCHANT' ? order.merchantName : null),
    })
  } catch {
    // Es una cortesía: si falla, el repartidor puede escribir a mano.
  }
}
