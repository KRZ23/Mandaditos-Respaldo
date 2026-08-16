// Hook por pantalla de chat: historial, presencia, marcar leído, paginación
// y envío cifrado. Un solo hook para ambos roles (ChatScreen es compartida).

import { useCallback, useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { useChatStore, type MessageStatus } from '../store/chatStore'
import { getPublicKey } from '../services/keyService'
import type { ChatMessage } from '../ws/types'

const EMPTY: ChatMessage[] = []

interface UseOrderChatOptions {
  orderId: string
  /** Id de la contraparte (de GET /orders/:id/contact). Necesaria para cifrar. */
  counterpartId?: string | null
}

export function useOrderChat({ orderId, counterpartId }: UseOrderChatOptions) {
  const messages = useChatStore((s) => s.messagesByOrder[orderId] ?? EMPTY)
  const statusByMsg = useChatStore((s) => s.statusByMsg)
  const plaintextByMsg = useChatStore((s) => s.plaintextByMsg)
  const unread = useChatStore((s) => s.unreadByOrder[orderId] ?? 0)
  const hasMore = useChatStore((s) => s.cursorByOrder[orderId] !== null)

  const [peerPublicKey, setPeerPublicKey] = useState<string | null>(null)

  useEffect(() => {
    const chatStore = useChatStore.getState()

    chatStore.loadHistory(orderId)
    chatStore.markRead(orderId)
    chatStore.setActiveChat(orderId)

    const appStateSub = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        // Re-emitir presencia (Parte 7): si el socket sobrevivió en background,
        // el servidor seguía considerando el chat abierto y no mandó push.
        chatStore.setActiveChat(orderId)
        chatStore.markRead(orderId)
      }
    })

    return () => {
      appStateSub.remove()
      useChatStore.getState().setActiveChat(null)
    }
  }, [orderId])

  useEffect(() => {
    if (!counterpartId) {
      setPeerPublicKey(null)
      return
    }
    let cancelled = false
    getPublicKey(counterpartId).then((key) => {
      if (!cancelled) setPeerPublicKey(key)
    })
    return () => {
      cancelled = true
    }
  }, [counterpartId])

  const sendMessage = useCallback(
    async (text: string): Promise<boolean> => {
      const trimmed = text.trim()
      if (!trimmed || !counterpartId || !peerPublicKey) return false
      await useChatStore.getState().sendMessage({
        orderId,
        recipientId: counterpartId,
        peerPublicKey,
        text: trimmed,
      })
      return true
    },
    [orderId, counterpartId, peerPublicKey],
  )

  /** Ciclo 41: mandar una foto. Cifra, sube y manda la referencia. */
  const sendPhoto = useCallback(
    async ({ fileUri, proof }: { fileUri: string; proof?: boolean }): Promise<void> => {
      if (!counterpartId || !peerPublicKey) return
      await useChatStore.getState().sendPhoto({
        orderId,
        recipientId: counterpartId,
        peerPublicKey,
        fileUri,
        proof,
      })
    },
    [orderId, counterpartId, peerPublicKey],
  )

  const loadOlder = useCallback(() => {
    useChatStore.getState().loadOlder(orderId)
  }, [orderId])

  return {
    messages,
    statusByMsg,
    plaintextByMsg,
    unread,
    hasMore,
    loadOlder,
    sendMessage,
    sendPhoto,
    peerPublicKey,
  }
}

export type { MessageStatus }
