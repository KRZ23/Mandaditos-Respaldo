import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  TouchableOpacity,
  Image,
  ActivityIndicator,
} from 'react-native'
import { useRoute, useFocusEffect, useNavigation, type RouteProp } from '@react-navigation/native'
import { useHeaderHeight } from '@react-navigation/elements'
import { Ionicons } from '@expo/vector-icons'
import { ChatInput } from '../../components/chat/ChatInput'
import { ChatDateSeparator } from '../../components/chat/ChatDateSeparator'
import { ReembolsoCard } from '../../components/courier/ReembolsoCard'
import { ScreenState } from '../../components/ScreenState'
import { merchantChatService } from '../../services'
import type { ConversacionLocal, MensajeLocal } from '../../services/merchantChatService'
import { getTrackingSocket } from '../../ws/trackingSocket'
import { useTecladoAndroid } from '../../hooks/useTecladoAndroid'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { notifyError } from '../../utils/errorMessage'
import { Colors } from '../../theme/colors'
import { typography, radius, spacing } from '../../theme/claymorphism'
import type { RootStackParamList } from '../../types/navigation'

// ============================================================
// Chat con el local (plan 100)
// ============================================================
// Para coordinar un pedido de comida y, sobre todo, su reembolso. No es el chat
// cifrado del repartidor: lo atiende el equipo del local desde el panel, y la
// pantalla lo dice. Arriba, el estado del reembolso si lo hay.

type Ruta = RouteProp<RootStackParamList, 'ChatLocal'>

type Fila = { tipo: 'fecha'; id: string; fecha: Date } | { tipo: 'mensaje'; id: string; m: MensajeLocal }

const mismoDia = (a: Date, b: Date) => a.toDateString() === b.toDateString()
const hora = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const idMensaje = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

function Comprobante({ orderId, refundId }: { orderId: string; refundId: string }) {
  const [uri, setUri] = useState<string | null>(null)
  const [fallo, setFallo] = useState(false)
  useEffect(() => {
    let vivo = true
    merchantChatService.comprobante(orderId, refundId).then((u) => {
      if (!vivo) return
      if (u) setUri(u)
      else setFallo(true)
    })
    return () => { vivo = false }
  }, [orderId, refundId])
  if (fallo) return <Text style={styles.textoOtro}>No pudimos cargar el comprobante.</Text>
  if (!uri) return <ActivityIndicator color={Colors.primary} style={styles.cargandoFoto} />
  return <Image source={{ uri }} style={styles.foto} resizeMode="cover" accessibilityLabel="Comprobante de la devolución" />
}

export function ChatLocalScreen() {
  const { params } = useRoute<Ruta>()
  const navigation = useNavigation()
  const headerHeight = useHeaderHeight()
  const teclado = useTecladoAndroid()
  const abajo = useBottomSpace()
  const [conv, setConv] = useState<ConversacionLocal | null>(null)
  const [error, setError] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    try {
      const c = await merchantChatService.obtener(params.orderId)
      setConv(c)
      setError(null)
      navigation.setOptions({ title: c.merchantName })
      merchantChatService.marcarLeido(params.orderId).catch(() => {})
    } catch (err) {
      setError((err as Error)?.message || 'No pudimos cargar el chat')
    }
  }, [params.orderId, navigation])

  useFocusEffect(useCallback(() => { void cargar() }, [cargar]))

  // En vivo: lo que escribe el local llega por el socket del usuario.
  useEffect(() => {
    const socket = getTrackingSocket()
    const alLlegar = (m: { orderId: string } & MensajeLocal) => {
      if (m.orderId !== params.orderId) return
      setConv((c) => {
        if (!c || c.messages.some((x) => x.id === m.id || x.clientMsgId === m.clientMsgId)) return c
        return { ...c, messages: [...c.messages, { ...m, readByClientAt: null, readByMerchantAt: null, refundId: m.refundId ?? null }] }
      })
      if (m.senderSide === 'MERCHANT') {
        merchantChatService.marcarLeido(params.orderId).catch(() => {})
        // Una captura de devolución cambia el estado del reembolso de arriba.
        if (m.refundId) void cargar()
      }
    }
    socket.on('merchant-chat:message', alLlegar as never)
    return () => { socket.off('merchant-chat:message', alLlegar as never) }
  }, [params.orderId, cargar])

  const enviar = async (texto: string) => {
    if (!conv) return false
    const clientMsgId = idMensaje()
    try {
      const m = await merchantChatService.enviar(conv.orderId, texto, clientMsgId)
      setConv((c) => (c && !c.messages.some((x) => x.id === m.id) ? { ...c, messages: [...c.messages, m] } : c))
      return true
    } catch (err) {
      notifyError(err, 'No pudimos enviar el mensaje')
      if ((err as { status?: number })?.status === 409) void cargar()
      return false
    }
  }

  const filas = useMemo<Fila[]>(() => {
    if (!conv) return []
    const out: Fila[] = []
    let anterior: Date | null = null
    for (const m of conv.messages) {
      const d = new Date(m.createdAt)
      if (!anterior || !mismoDia(anterior, d)) out.push({ tipo: 'fecha', id: `f-${m.id}`, fecha: d })
      out.push({ tipo: 'mensaje', id: m.id, m })
      anterior = d
    }
    return out.reverse()
  }, [conv])

  if (!conv) {
    return <ScreenState loading={!error} error={error} onRetry={cargar} />
  }

  const cierre = conv.closesAt ? new Date(conv.closesAt) : null

  return (
    <KeyboardAvoidingView
      style={[styles.container, { paddingBottom: teclado }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={headerHeight}
    >
      <FlatList
        data={filas}
        inverted
        keyExtractor={(f) => f.id}
        contentContainerStyle={styles.lista}
        keyboardShouldPersistTaps="handled"
        ListFooterComponent={
          <View style={styles.cabecera}>
            <View style={styles.aviso}>
              <Ionicons name="storefront-outline" size={16} color={Colors.textSecondary} />
              <Text style={styles.avisoTexto}>
                Hablas con el equipo de {conv.merchantName}. Este chat no es cifrado de punta a punta: si haces un
                reclamo, soporte puede leerlo.
              </Text>
            </View>
            <ReembolsoCard orderId={conv.orderId} reembolsos={conv.refunds} />
          </View>
        }
        ListEmptyComponent={
          <View style={styles.vacio}>
            <Text style={styles.avisoTexto}>Escríbele al local para coordinar tu pedido o tu reembolso.</Text>
          </View>
        }
        renderItem={({ item }) => {
          if (item.tipo === 'fecha') return <ChatDateSeparator date={item.fecha} />
          const mio = item.m.senderSide === 'CLIENT'
          return (
            <View style={[styles.fila, mio ? styles.filaMia : styles.filaOtra]}>
              <View style={[styles.burbuja, mio ? styles.burbujaMia : styles.burbujaOtra]}>
                {item.m.refundId ? <Comprobante orderId={conv.orderId} refundId={item.m.refundId} /> : null}
                <Text style={mio ? styles.textoMio : styles.textoOtro}>{item.m.body}</Text>
                <View style={styles.meta}>
                  {mio && item.m.readByMerchantAt ? <Ionicons name="checkmark-done" size={12} color={Colors.onPrimaryMuted} /> : null}
                  <Text style={mio ? styles.horaMia : styles.horaOtra}>{hora(item.m.createdAt)}</Text>
                </View>
              </View>
            </View>
          )
        }}
      />
      {conv.open ? (
        <ChatInput onSend={enviar} />
      ) : (
        <View style={[styles.cerrado, { paddingBottom: spacing.md + abajo.footer }]} accessibilityRole="text">
          <Ionicons name="lock-closed-outline" size={16} color={Colors.textSecondary} />
          <Text style={styles.avisoTexto}>
            El chat se cerró{cierre ? ` el ${cierre.toLocaleDateString('es-PE', { day: 'numeric', month: 'short' })}` : ''}. Si
            tienes un problema, usa el Libro de Reclamaciones.
          </Text>
        </View>
      )}
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  lista: { paddingVertical: spacing.md },
  cabecera: { paddingHorizontal: spacing.md, gap: spacing.md, marginBottom: spacing.md },
  aviso: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  avisoTexto: { ...typography.caption, color: Colors.textSecondary, flex: 1 },
  vacio: { padding: spacing.lg, transform: [{ scaleY: -1 }] },
  fila: { flexDirection: 'row', paddingHorizontal: 12, marginVertical: 2 },
  filaMia: { justifyContent: 'flex-end' },
  filaOtra: { justifyContent: 'flex-start' },
  burbuja: { maxWidth: '80%', borderRadius: radius.lg, paddingHorizontal: 12, paddingVertical: 8, gap: 6 },
  burbujaMia: { backgroundColor: Colors.primary, borderBottomRightRadius: 6 },
  burbujaOtra: { backgroundColor: Colors.surface, borderBottomLeftRadius: 6 },
  textoMio: { ...typography.body, color: Colors.white },
  textoOtro: { ...typography.body, color: Colors.textPrimary },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  horaMia: { ...typography.small, color: Colors.onPrimaryMuted },
  horaOtra: { ...typography.small, color: Colors.textSecondary },
  foto: { width: 220, height: 280, borderRadius: radius.md, backgroundColor: Colors.background },
  cargandoFoto: { width: 220, height: 120 },
  cerrado: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    padding: spacing.md,
    backgroundColor: Colors.surface,
  },
})
