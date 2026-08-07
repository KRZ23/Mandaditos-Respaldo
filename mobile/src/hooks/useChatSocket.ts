// Hook global del chat: se monta UNA sola vez en NotificationGate
// (RootNavigator). Escucha los eventos de socket y los vierte al chatStore.

import { useEffect } from 'react'
import { AppState } from 'react-native'
import { getTrackingSocket } from '../ws/trackingSocket'
import { useChatStore } from '../store/chatStore'
import { useOrderStore } from '../store/orderStore'
import { useAuthStore } from '../store/authStore'
import { notify } from '../store/feedbackStore'
import type { ChatMessage, ChatReceiptEvent, ChatErrorEvent } from '../ws/types'

/**
 * El mensaje entrante avisa por el canal común (ciclo 32), pero solo cuando
 * tiene sentido:
 *
 *   · Nunca un eco de mi propia burbuja (optimista → canónica).
 *   · Con el chat abierto no: el mensaje ya se está viendo, el toast sería ruido.
 *   · En segundo plano no: ahí manda el push; el toast se guardaría para cuando
 *     la app vuelva y ya se leyó todo.
 *   · Reentregas del socket no: si el mensaje ya está en el store, no hay noticia.
 */
function maybeToastIncomingMessage(msg: ChatMessage): void {
  const me = useAuthStore.getState().user?.id
  if (!me || msg.senderId === me) return
  const { activeChatOrderId, messagesByOrder } = useChatStore.getState()
  if (activeChatOrderId === msg.orderId) return
  if (AppState.currentState !== 'active') return
  const known = messagesByOrder[msg.orderId]?.some(
    (m) => m.id === msg.id || (m.clientMsgId === msg.clientMsgId && m.senderId === msg.senderId),
  )
  if (known) return
  // El texto viaja cifrado (E2EE): nunca se descifra para un aviso. El título
  // dice lo único que el usuario necesita para decidir si abrir o no.
  //
  // Se nombra el mandado por su descripción, no por un trozo de UUID: "#a1b2c3d4"
  // no le dice nada a nadie. Si el pedido no está en el store —la app acaba de
  // abrir, por ejemplo— se omite antes que mostrar un identificador técnico.
  const mandado = useOrderStore
    .getState()
    .orders.find((o) => o.id === msg.orderId)?.itemDescription
  notify.info(
    'Nuevo mensaje',
    mandado ? `En el chat de "${mandado.slice(0, 40)}"` : 'Tienes un mensaje en un mandado',
  )
}

export function useChatSocket() {
  useEffect(() => {
    const socket = getTrackingSocket()

    const onMessage = (msg: ChatMessage) => {
      useChatStore.getState().receiveMessage(msg)
      maybeToastIncomingMessage(msg)
    }
    const onReceipt = (receipt: ChatReceiptEvent) => {
      useChatStore.getState().applyReceipt(receipt)
    }
    const onError = (err: ChatErrorEvent) => {
      // Error asíncrono con clientMsgId: marcar la burbuja optimista como fallida.
      if (!err.clientMsgId) return
      const { messagesByOrder, statusByMsg } = useChatStore.getState()
      for (const list of Object.values(messagesByOrder)) {
        const target = list.find((m) => m.clientMsgId === err.clientMsgId)
        if (target) {
          useChatStore.setState({
            statusByMsg: { ...statusByMsg, [target.id]: 'failed' },
          })
          return
        }
      }
    }
    const onConnect = () => {
      useChatStore.getState().fetchUnreadSummary()
    }

    socket.on('chat:message', onMessage)
    socket.on('chat:receipt', onReceipt)
    socket.on('chat:error', onError)
    socket.on('connect', onConnect)

    return () => {
      socket.off('chat:message', onMessage)
      socket.off('chat:receipt', onReceipt)
      socket.off('chat:error', onError)
      socket.off('connect', onConnect)
    }
  }, [])
}
