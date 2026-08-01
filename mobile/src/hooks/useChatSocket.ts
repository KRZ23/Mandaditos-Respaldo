// Hook global del chat: se monta UNA sola vez en NotificationGate
// (RootNavigator). Escucha los eventos de socket y los vierte al chatStore.

import { useEffect } from 'react'
import { getTrackingSocket } from '../ws/trackingSocket'
import { useChatStore } from '../store/chatStore'
import type { ChatMessage, ChatReceiptEvent, ChatErrorEvent } from '../ws/types'

export function useChatSocket() {
  useEffect(() => {
    const socket = getTrackingSocket()

    const onMessage = (msg: ChatMessage) => {
      useChatStore.getState().receiveMessage(msg)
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
