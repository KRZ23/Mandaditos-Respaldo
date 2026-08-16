// Store de chat (Ciclo 15, Parte 6). Store nuevo a propósito: orderStore tiene
// un isLoading global compartido que rompería la UI de mensajes (R2 del plan).
//
// E2EE: el texto plano solo vive en `plaintextByMsg` (memoria). Se descifra al
// cargar el historial / recibir un mensaje, y muere al cerrar la app. Nada se
// persiste en claro en el device.

import { create } from 'zustand'
import type { ChatMessage, ChatReceiptEvent, ChatSendAck, ChatSendPayload } from '../ws/types'
import { encryptMessage, decryptMessage } from '../lib/e2ee'
import { chatService } from '../services'
import { getPrivateKeyHex } from '../services/keyService'
import { getTrackingSocket } from '../ws/trackingSocket'
import { useAuthStore } from './authStore'
import { subirFotoCifrada } from '../services/attachmentService'
import { addEvent } from '../lib/offlineStorage'

export type MessageStatus = 'sending' | 'sent' | 'failed' | 'queued'

export interface Cursor {
  before: string
  beforeId: string
}

interface ChatState {
  messagesByOrder: Record<string, ChatMessage[]> // ASC por createdAt
  plaintextByMsg: Record<string, string> // descifrado, solo en memoria
  unreadByOrder: Record<string, number>
  statusByMsg: Record<string, MessageStatus>
  cursorByOrder: Record<string, Cursor | null>
  hasLoaded: Record<string, boolean>
  /** Qué chat tiene el usuario abierto ahora mismo (presencia, chat:presence). */
  activeChatOrderId: string | null

  loadHistory: (orderId: string, opts?: { reset?: boolean }) => Promise<void>
  loadOlder: (orderId: string) => Promise<void>
  /**
   * Manda una foto (ciclo 41).
   *
   * La foto se cifra y se sube aparte; por el chat viaja solo la referencia
   * —con su clave— dentro de un mensaje normal, o sea cifrado. Para el store y
   * para el servidor es un mensaje más.
   */
  sendPhoto: (input: {
    orderId: string
    recipientId: string
    peerPublicKey: string
    fileUri: string
    /** Ciclo 19 fase 7: la marca como prueba del recojo. */
    proof?: boolean
  }) => Promise<void>
  sendMessage: (input: {
    orderId: string
    recipientId: string
    peerPublicKey: string
    text: string
  }) => Promise<void>
  receiveMessage: (msg: ChatMessage) => Promise<void>
  applyReceipt: (receipt: ChatReceiptEvent) => void
  markRead: (orderId: string) => void
  setActiveChat: (orderId: string | null) => void
  fetchUnreadSummary: () => Promise<void>
  reset: () => void
}

const HISTORY_PAGE = 50
const ACK_TIMEOUT_MS = 5000

function byCreatedAt(a: ChatMessage, b: ChatMessage): number {
  const byTime = a.createdAt.localeCompare(b.createdAt)
  if (byTime !== 0) return byTime
  return a.id < b.id ? -1 : 1
}

function emitChatSend(socket: ReturnType<typeof getTrackingSocket>, payload: ChatSendPayload): Promise<ChatSendAck> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve({ ok: false, code: 'INVALID', message: 'ack timeout' })
    }, ACK_TIMEOUT_MS)
    socket.emit('chat:send', payload, (ack: ChatSendAck) => {
      clearTimeout(timer)
      resolve(ack)
    })
  })
}

async function tryDecrypt(msg: ChatMessage): Promise<string | undefined> {
  try {
    const privateKeyHex = await getPrivateKeyHex()
    if (!privateKeyHex) return undefined
    return decryptMessage({
      privateKeyHex,
      peerPublicKeyHex: msg.senderPublicKey,
      ciphertext: msg.ciphertext,
      nonce: msg.nonce,
      orderId: msg.orderId,
      senderId: msg.senderId,
    })
  } catch {
    // Clave rotada (reinstalación) o ciphertext reubicado → placeholder en la UI.
    return undefined
  }
}

function randomSuffix(): string {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export const useChatStore = create<ChatState>((set, get) => ({
  messagesByOrder: {},
  plaintextByMsg: {},
  unreadByOrder: {},
  statusByMsg: {},
  cursorByOrder: {},
  hasLoaded: {},
  activeChatOrderId: null,

  loadHistory: async (orderId, opts) => {
    if (!opts?.reset && get().hasLoaded[orderId]) return
    try {
      const messages = await chatService.getHistory(orderId, { limit: HISTORY_PAGE })
      const plaintextByMsg = { ...get().plaintextByMsg }
      for (const m of messages) {
        if (plaintextByMsg[m.id] !== undefined) continue
        const plain = await tryDecrypt(m)
        if (plain !== undefined) plaintextByMsg[m.id] = plain
      }
      // messages[0] es el más viejo de la página (el servidor ya invirtió DESC).
      const cursor = messages.length >= HISTORY_PAGE
        ? { before: messages[0].createdAt, beforeId: messages[0].id }
        : null
      set({
        messagesByOrder: { ...get().messagesByOrder, [orderId]: messages },
        plaintextByMsg,
        cursorByOrder: { ...get().cursorByOrder, [orderId]: cursor },
        hasLoaded: { ...get().hasLoaded, [orderId]: true },
      })
    } catch {
      // Sin red: los mensajes llegarán por socket o al reabrir.
    }
  },

  loadOlder: async (orderId) => {
    const cursor = get().cursorByOrder[orderId]
    if (!cursor) return
    try {
      const older = await chatService.getHistory(orderId, {
        before: cursor.before,
        beforeId: cursor.beforeId,
        limit: HISTORY_PAGE,
      })
      const plaintextByMsg = { ...get().plaintextByMsg }
      for (const m of older) {
        if (plaintextByMsg[m.id] !== undefined) continue
        const plain = await tryDecrypt(m)
        if (plain !== undefined) plaintextByMsg[m.id] = plain
      }
      const merged = [...older, ...(get().messagesByOrder[orderId] ?? [])]
      const nextCursor = older.length >= HISTORY_PAGE
        ? { before: older[0].createdAt, beforeId: older[0].id }
        : null
      set({
        messagesByOrder: { ...get().messagesByOrder, [orderId]: merged },
        plaintextByMsg,
        cursorByOrder: { ...get().cursorByOrder, [orderId]: nextCursor },
      })
    } catch {
      // Silencioso: el botón "cargar más" sigue disponible.
    }
  },

  sendPhoto: async ({ orderId, recipientId, peerPublicKey, fileUri, proof }) => {
    const token = useAuthStore.getState().token
    if (!token) return

    // Subir primero y mandar después: si la subida falla, no queda un mensaje
    // apuntando a una foto que no existe.
    const ref = await subirFotoCifrada({ orderId, fileUri, token, proof })

    // El JSON de la referencia se cifra como cualquier texto. El servidor ve un
    // mensaje más; solo el receptor sabe que describe una imagen.
    await get().sendMessage({
      orderId,
      recipientId,
      peerPublicKey,
      text: JSON.stringify(ref),
    })
  },

  sendMessage: async ({ orderId, recipientId, peerPublicKey, text }) => {
    const user = useAuthStore.getState().user
    if (!user) return
    const privateKeyHex = await getPrivateKeyHex()
    if (!privateKeyHex) return

    const clientMsgId = `${user.id.slice(0, 8)}_${randomSuffix()}`
    const { ciphertext, nonce, senderPublicKey } = encryptMessage({
      privateKeyHex,
      peerPublicKeyHex: peerPublicKey,
      plaintext: text,
      orderId,
      senderId: user.id,
    })

    // Burbuja optimista: id local; el ack/eco la reemplaza por la canónica.
    const optimistic: ChatMessage = {
      id: `local_${clientMsgId}`,
      orderId,
      senderId: user.id,
      recipientId,
      ciphertext,
      nonce,
      senderPublicKey,
      clientMsgId,
      createdAt: new Date().toISOString(),
      readAt: null,
    }
    set({
      messagesByOrder: {
        ...get().messagesByOrder,
        [orderId]: [...(get().messagesByOrder[orderId] ?? []), optimistic].sort(byCreatedAt),
      },
      plaintextByMsg: { ...get().plaintextByMsg, [optimistic.id]: text },
      statusByMsg: { ...get().statusByMsg, [optimistic.id]: 'sending' },
    })

    const payload: ChatSendPayload = { orderId, clientMsgId, ciphertext, nonce, senderPublicKey }

    // Canal 1: socket. Si está caído o no responde el ack, baja al REST.
    const socket = getTrackingSocket()
    if (socket.connected) {
      const ack = await emitChatSend(socket, payload)
      if (ack.ok) {
        const canon = ack.message
        const messagesByOrder = { ...get().messagesByOrder }
        messagesByOrder[orderId] = (messagesByOrder[orderId] ?? []).map((m) =>
          m.id === optimistic.id ? canon : m,
        )
        const plaintextByMsg = { ...get().plaintextByMsg }
        plaintextByMsg[canon.id] = text
        delete plaintextByMsg[optimistic.id]
        const statusByMsg = { ...get().statusByMsg }
        delete statusByMsg[optimistic.id]
        set({ messagesByOrder, plaintextByMsg, statusByMsg })
        return
      }
      // Error de protocolo: no reencolar, mostrar fallo.
      set({ statusByMsg: { ...get().statusByMsg, [optimistic.id]: 'failed' } })
      return
    }

    // Canal 2: REST fallback (socket caído, red OK).
    try {
      const saved = await chatService.send(orderId, payload)
      const messagesByOrder = { ...get().messagesByOrder }
      messagesByOrder[orderId] = (messagesByOrder[orderId] ?? []).map((m) =>
        m.id === optimistic.id ? saved : m,
      )
      const plaintextByMsg = { ...get().plaintextByMsg }
      plaintextByMsg[saved.id] = text
      delete plaintextByMsg[optimistic.id]
      const statusByMsg = { ...get().statusByMsg }
      delete statusByMsg[optimistic.id]
      set({ messagesByOrder, plaintextByMsg, statusByMsg })
    } catch {
      // Canal 3: cola offline (sin red). Sin TTL a propósito (R2 del plan): el
      // QueueManager descartaría en silencio tras 5 min, inaceptable aquí.
      try {
        await addEvent({
          id: `CHAT_MESSAGE_${randomSuffix()}`,
          type: 'CHAT_MESSAGE',
          payload: { orderId, clientMsgId, ciphertext, nonce, senderPublicKey },
          createdAt: new Date().toISOString(),
        })
        set({ statusByMsg: { ...get().statusByMsg, [optimistic.id]: 'queued' } })
      } catch {
        set({ statusByMsg: { ...get().statusByMsg, [optimistic.id]: 'failed' } })
      }
    }
  },

  receiveMessage: async (msg) => {
    const { messagesByOrder, statusByMsg, plaintextByMsg } = get()
    const list = messagesByOrder[msg.orderId] ?? []
    const me = useAuthStore.getState().user?.id
    const isMyEcho = msg.senderId === me

    // Dedupe por clientMsgId (eco de mi burbuja optimista) o por id.
    const dupIndex = list.findIndex(
      (m) => (m.clientMsgId === msg.clientMsgId && m.senderId === msg.senderId) || m.id === msg.id,
    )

    if (dupIndex >= 0) {
      const old = list[dupIndex]
      const newList = [...list]
      newList[dupIndex] = msg
      const nextPlain = { ...plaintextByMsg }
      if (old.id.startsWith('local_') && nextPlain[old.id] !== undefined) {
        nextPlain[msg.id] = nextPlain[old.id]
        delete nextPlain[old.id]
      }
      const nextStatus = { ...statusByMsg }
      if (nextStatus[old.id] !== undefined) {
        delete nextStatus[old.id]
      }
      set({
        messagesByOrder: { ...messagesByOrder, [msg.orderId]: newList },
        plaintextByMsg: nextPlain,
        statusByMsg: nextStatus,
      })
      return
    }

    // Mensaje nuevo entrante (o echo ajeno a la lista): descifrar en memoria.
    const plain = await tryDecrypt(msg)
    const nextPlain = { ...plaintextByMsg }
    if (plain !== undefined) nextPlain[msg.id] = plain

    const isOpen = get().activeChatOrderId === msg.orderId
    const unreadByOrder = { ...get().unreadByOrder }
    if (!isOpen && !isMyEcho) {
      unreadByOrder[msg.orderId] = (unreadByOrder[msg.orderId] ?? 0) + 1
    }

    const newList = [...list, msg].sort(byCreatedAt)
    set({
      messagesByOrder: { ...messagesByOrder, [msg.orderId]: newList },
      plaintextByMsg: nextPlain,
      unreadByOrder,
    })
  },

  applyReceipt: (receipt) => {
    const list = get().messagesByOrder[receipt.orderId]
    if (!list) return
    const idSet = new Set(receipt.messageIds)
    let changed = false
    const newList = list.map((m) => {
      if (idSet.has(m.id) && !m.readAt) {
        changed = true
        return { ...m, readAt: receipt.readAt }
      }
      return m
    })
    if (changed) {
      set({ messagesByOrder: { ...get().messagesByOrder, [receipt.orderId]: newList } })
    }
  },

  markRead: (orderId) => {
    if (get().unreadByOrder[orderId]) {
      set({ unreadByOrder: { ...get().unreadByOrder, [orderId]: 0 } })
    }
    const socket = getTrackingSocket()
    if (socket.connected) socket.emit('chat:read', { orderId })
    chatService.markRead(orderId).catch(() => {})
  },

  setActiveChat: (orderId) => {
    set({ activeChatOrderId: orderId })
    const socket = getTrackingSocket()
    if (socket.connected) socket.emit('chat:presence', { orderId })
  },

  fetchUnreadSummary: async () => {
    try {
      const summary = await chatService.getUnreadSummary()
      const unreadByOrder = { ...get().unreadByOrder }
      for (const s of summary) {
        // Solo los chats que no cargamos: los cargados ya se marcaron leídos.
        if (!get().hasLoaded[s.orderId] && get().activeChatOrderId !== s.orderId) {
          unreadByOrder[s.orderId] = s.unreadCount
        }
      }
      set({ unreadByOrder })
    } catch {
      // Sin red al arrancar: los badges se poblan con el primer evento.
    }
  },

  reset: () => {
    set({
      messagesByOrder: {},
      plaintextByMsg: {},
      unreadByOrder: {},
      statusByMsg: {},
      cursorByOrder: {},
      hasLoaded: {},
      activeChatOrderId: null,
    })
  },
}))
