// Pantalla de chat (Ciclo 15, Parte 6). Una sola para ambos roles — quién es la
// contraparte lo decide el servidor (GET /orders/:id/contact).
//
// Ciclo de vida (el servidor corta, la UI solo esconde):
//   DELIVERED            → solo lectura (input deshabilitado)
//   COMPLETED/CANCELLED  → solo lectura + banner "Conversación cerrada"
//   Sin clave pública    → hint "Chat no disponible todavía" (precondición E2EE)
//   Bloqueo (ciclo 79)   → sin campo de texto + banner; desbloquea solo quien bloqueó

import { useTecladoAndroid } from '../../hooks/useTecladoAndroid'
import React, { useEffect, useMemo, useState } from 'react'
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  type ListRenderItem,
} from 'react-native'
import { useRoute, useNavigation, type RouteProp } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { useHeaderHeight } from '@react-navigation/elements'
import { Ionicons } from '@expo/vector-icons'
import { MessageBubble } from '../../components/chat/MessageBubble'
import { ChatInput } from '../../components/chat/ChatInput'
import { PhotoBubble } from '../../components/chat/PhotoBubble'
import { elegirImagen } from '../../store/elegirImagenStore'
import { parseAttachmentRef } from '../../lib/e2ee'
import { notify } from '../../store/feedbackStore'
import { notifyError } from '../../utils/errorMessage'
import { ChatDateSeparator } from '../../components/chat/ChatDateSeparator'
import { ChatSafetySheet } from '../../components/chat/ChatSafetySheet'
import { UnreadBadge } from '../../components/chat/UnreadBadge'
import { useOrderChat } from '../../hooks/useOrderChat'
import { chatService, orderService } from '../../services'
import type { ChatReportPayload } from '../../services/chatService'
import { useOrderStore } from '../../store/orderStore'
import { useAuthStore } from '../../store/authStore'
import { Colors } from '../../theme/colors'
import { typography, radius, clayShadow } from '../../theme/claymorphism'
import type { OrderContact, OrderStatus } from '../../types'
import type { RootStackParamList } from '../../types/navigation'
import type { ChatMessage } from '../../ws/types'

type ChatRouteProp = RouteProp<RootStackParamList, 'Chat'>
type ChatNavProp = NativeStackNavigationProp<RootStackParamList, 'Chat'>

type ChatItem =
  | { kind: 'separator'; id: string; date: Date }
  | { kind: 'message'; id: string; message: ChatMessage }

const CHAT_OPEN_STATUSES: OrderStatus[] = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT']
const READ_ONLY_STATUSES: OrderStatus[] = ['DELIVERED', 'COMPLETED_CONFIRMED', 'CANCELLED']

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

export const ChatScreen = () => {
  // Android de borde a borde: el teclado no achica la ventana (ver el hook).
  const teclado = useTecladoAndroid()
  const route = useRoute<ChatRouteProp>()
  const navigation = useNavigation<ChatNavProp>()
  const { orderId, counterpartName: nameParam } = route.params

  const [contact, setContact] = useState<OrderContact | null>(null)
  const [orderStatus, setOrderStatus] = useState<OrderStatus | null>(null)

  useEffect(() => {
    // Contraparte: necesaria para cifrar (su clave pública) y para el nombre.
    orderService.getContact(orderId).then(setContact).catch(() => {})

    const fromStore = useOrderStore.getState().orders.find((o) => o.id === orderId)
    if (fromStore) {
      setOrderStatus(fromStore.status)
    } else {
      orderService.getById(orderId).then((o) => setOrderStatus(o.status)).catch(() => {})
    }
  }, [orderId])

  const counterpartId = contact?.counterpartId ?? null
  const counterpartName = nameParam ?? contact?.name ?? ''

  // Ciclo 79: reportar y bloquear. El botón aparece cuando ya se sabe quién es
  // la otra persona; antes no hay a quién reportar.
  const [seguridadAbierta, setSeguridadAbierta] = useState(false)

  useEffect(() => {
    navigation.setOptions({
      title: counterpartName,
      headerRight: counterpartId
        ? () => (
            <TouchableOpacity accessibilityRole="button"
              onPress={() => setSeguridadAbierta(true)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityLabel="Reportar o bloquear"
            >
              <Ionicons name="ellipsis-vertical" size={22} color={Colors.primary} />
            </TouchableOpacity>
          )
        : undefined,
    })
  }, [counterpartName, counterpartId, navigation])

  const {
    messages,
    statusByMsg,
    plaintextByMsg,
    unread,
    hasMore,
    loadOlder,
    sendMessage,
    sendPhoto,
    peerPublicKey,
  } = useOrderChat({ orderId, counterpartId })

  const me = useAuthStore((s) => s.user?.id)
  const headerHeight = useHeaderHeight()

  const isReadOnly = orderStatus !== null && READ_ONLY_STATUSES.includes(orderStatus)
  const chatNotOpen = orderStatus !== null && !CHAT_OPEN_STATUSES.includes(orderStatus) && !isReadOnly
  const noKeysYet = counterpartId !== null && !peerPublicKey
  const bloqueado = contact?.blocked === true
  const inputDisabled = isReadOnly || chatNotOpen || noKeysYet || bloqueado

  const showClosedBanner = orderStatus === 'COMPLETED_CONFIRMED' || orderStatus === 'CANCELLED'

  // La lista va `inverted`, así que se le pasa al revés. El reverse tiene que
  // vivir acá dentro: hacerlo en el render creaba un array nuevo cada vez y
  // FlatList volvía a montar todas las filas.
  const items: ChatItem[] = useMemo(() => {
    const out: ChatItem[] = []
    let lastDate: Date | null = null
    for (const m of messages) {
      const date = new Date(m.createdAt)
      if (!lastDate || !isSameDay(lastDate, date)) {
        out.push({ kind: 'separator', id: `sep_${m.id}`, date })
        lastDate = date
      }
      out.push({ kind: 'message', id: m.id, message: m })
    }
    out.reverse()
    return out
  }, [messages])

  /**
   * Mandar una foto (ciclo 41).
   *
   * Se avisa mientras sube porque cifrar y subir tarda lo suyo, y sin señal de
   * que está pasando algo el repartidor vuelve a tocar el botón.
   */
  const [enviandoFoto, setEnviandoFoto] = React.useState(false)
  const handleSendPhoto = async () => {
    if (!peerPublicKey || !counterpartId || enviandoFoto) return

    const uri = await elegirImagen({
      titulo: 'Enviar foto',
      descripcion: 'Va cifrada: solo la ve la otra persona del pedido.',
      camara: true,
      galeria: true,
      // Calidad alta acá a propósito: `subirFotoCifrada` redimensiona a 1600 px
      // y recomprime justo antes de cifrar, así que comprimir dos veces solo
      // degradaría la imagen sin ahorrar nada.
      calidad: 1,
    })
    if (!uri) return

    setEnviandoFoto(true)
    try {
      await sendPhoto({ fileUri: uri })
      notify.success('Foto enviada')
    } catch (err) {
      notifyError(err, 'No se pudo enviar la foto')
    } finally {
      setEnviandoFoto(false)
    }
  }

  /**
   * Los últimos mensajes en claro, para adjuntar al reporte si el usuario
   * quiere. Solo lo que este teléfono ya descifró; una foto va como "[foto]"
   * porque la imagen no viaja con el reporte.
   */
  const extracto = useMemo(() => {
    const lineas: string[] = []
    for (const m of messages.slice(-10)) {
      const texto = plaintextByMsg[m.id]
      if (!texto) continue
      const quien = m.senderId === me ? 'Yo' : counterpartName || 'Contraparte'
      lineas.push(`${quien}: ${parseAttachmentRef(texto) ? '[foto]' : texto}`)
    }
    return lineas.join('\n').slice(-4000)
  }, [messages, plaintextByMsg, me, counterpartName])

  const reportar = async (payload: ChatReportPayload) => {
    const r = await chatService.report(orderId, payload)
    setSeguridadAbierta(false)
    if (r.blocked) setContact((c) => (c ? { ...c, blocked: true, blockedByMe: true } : c))
    notify.success(
      'Reporte enviado',
      r.blocked ? 'Lo revisaremos. Además, ya no podrán escribirse.' : 'Lo revisaremos lo antes posible.',
    )
  }

  const bloquear = async () => {
    await chatService.block(orderId)
    setSeguridadAbierta(false)
    setContact((c) => (c ? { ...c, blocked: true, blockedByMe: true } : c))
    notify.success('Bloqueado', 'Ya no podrán escribirse ni coincidir en otro mandado.')
  }

  const desbloquear = async () => {
    if (!counterpartId) return
    await chatService.unblock(counterpartId)
    setSeguridadAbierta(false)
    // El otro pudo bloquearme también: se relee en vez de suponer.
    orderService.getContact(orderId).then(setContact).catch(() => {})
    notify.success('Desbloqueado')
  }

  const renderItem: ListRenderItem<ChatItem> = ({ item }) => {
    if (item.kind === 'separator') {
      return <ChatDateSeparator date={item.date} />
    }
    const message = item.message
    const isMine = message.senderId === me
    const plaintext = plaintextByMsg[message.id]

    // Ciclo 41: una foto llega como un mensaje normal cuyo texto descifrado es
    // la referencia al adjunto. Solo quien puede leer el mensaje sabe que lo
    // es — para el servidor era un mensaje más.
    const foto = plaintext ? parseAttachmentRef(plaintext) : null
    if (foto) {
      return <PhotoBubble refAdjunto={foto} orderId={orderId} isMine={isMine} />
    }

    return (
      <MessageBubble
        message={message}
        isMine={isMine}
        plaintext={plaintext}
        status={statusByMsg[message.id]}
      />
    )
  }

  // Los avisos van fuera de la lista: en una `inverted` el ListHeaderComponent
  // se dibuja abajo, y con la lista vacía no se montaba nada — justo cuando
  // "Chat no disponible todavía" es lo único que hay para explicar la pantalla.
  const banners = (
    <>
      {showClosedBanner && (
        <View style={styles.closedBanner}>
          <Ionicons name="lock-closed" size={14} color={Colors.textSecondary} />
          <Text style={styles.closedBannerText}>Conversación cerrada</Text>
        </View>
      )}
      {bloqueado && (
        <View style={styles.closedBanner}>
          <Ionicons name="ban-outline" size={14} color={Colors.textSecondary} />
          <Text style={styles.closedBannerText}>
            {contact?.blockedByMe
              ? 'Bloqueaste esta conversación'
              : 'No puedes escribir en esta conversación'}
          </Text>
        </View>
      )}
      {noKeysYet && !isReadOnly && !bloqueado && (
        <View style={styles.closedBanner}>
          <Ionicons name="key-outline" size={14} color={Colors.textSecondary} />
          <Text style={styles.closedBannerText}>Chat no disponible todavía</Text>
        </View>
      )}
      <UnreadBadge count={unread} />
    </>
  )

  return (
    <KeyboardAvoidingView
      // Android de borde a borde: `adjustResize` ya no achica la ventana, así
      // que el teclado se compensa con `useTecladoAndroid` (2026-11-12).
      style={[styles.container, { paddingBottom: teclado }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={headerHeight}
    >
      {banners}
      {messages.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="chatbubbles-outline" size={40} color={Colors.textDisabled} />
          <Text style={styles.emptyText}>Sin mensajes todavía</Text>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          inverted
          contentContainerStyle={styles.listContent}
          onEndReached={hasMore ? loadOlder : undefined}
          onEndReachedThreshold={0.4}
          keyboardShouldPersistTaps="handled"
        />
      )}
      <ChatInput disabled={inputDisabled} onSend={sendMessage} onSendPhoto={handleSendPhoto} />
      <ChatSafetySheet
        visible={seguridadAbierta}
        counterpartName={counterpartName}
        blockedByMe={contact?.blockedByMe === true}
        excerpt={extracto}
        onClose={() => setSeguridadAbierta(false)}
        onReport={reportar}
        onBlock={bloquear}
        onUnblock={desbloquear}
      />
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  listContent: {
    paddingVertical: 8,
    flexGrow: 1,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyText: {
    ...typography.body,
    color: Colors.textSecondary,
  },
  closedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: Colors.surface,
    marginHorizontal: 16,
    marginBottom: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    ...clayShadow,
  },
  closedBannerText: {
    ...typography.small,
    color: Colors.textSecondary,
  },
})
