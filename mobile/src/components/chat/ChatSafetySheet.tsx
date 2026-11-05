import React from 'react'
import {
  View,
  Text,
  Modal,
  Pressable,
  TouchableOpacity,
  TextInput,
  Switch,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useKeyboardVisible } from '../../hooks/useKeyboardVisible'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../../theme/colors'
import { typography, radius, clayShadow } from '../../theme/claymorphism'
import { errorMessage } from '../../utils/errorMessage'
import type { ChatReportPayload, ChatReportReason } from '../../services/chatService'

/**
 * Reportar y bloquear desde el chat (ciclo 79).
 *
 * Google Play exige las dos cosas en toda app donde los usuarios se escriben o
 * se mandan fotos. Es hoja propia y no `Alert`, como el resto de la app: el
 * reporte necesita motivos, un campo de texto y dos interruptores.
 *
 * El chat va cifrado de punta a punta, así que Mandaditos no puede leer lo que
 * se reporta. Por eso se ofrece adjuntar los últimos mensajes: son los que este
 * teléfono ya descifró, y viajan solo si el usuario lo deja encendido.
 */

const MOTIVOS: { value: ChatReportReason; label: string }[] = [
  { value: 'ACOSO', label: 'Acoso o insultos' },
  { value: 'CONTENIDO_SEXUAL', label: 'Contenido sexual' },
  { value: 'VIOLENCIA', label: 'Violencia o amenazas' },
  { value: 'ESTAFA', label: 'Estafa o fraude' },
  { value: 'SPAM', label: 'Spam' },
  { value: 'OTRO', label: 'Otro motivo' },
]

type Modo = 'menu' | 'reportar' | 'bloquear'

interface ChatSafetySheetProps {
  visible: boolean
  counterpartName: string
  /** El bloqueo lo puse yo: el menú ofrece desbloquear en vez de bloquear. */
  blockedByMe: boolean
  /** Últimos mensajes ya descifrados, uno por línea, para adjuntar al reporte. */
  excerpt: string
  onClose: () => void
  onReport: (payload: ChatReportPayload) => Promise<void>
  onBlock: () => Promise<void>
  onUnblock: () => Promise<void>
}

export const ChatSafetySheet = ({
  visible,
  counterpartName,
  blockedByMe,
  excerpt,
  onClose,
  onReport,
  onBlock,
  onUnblock,
}: ChatSafetySheetProps) => {
  const insets = useSafeAreaInsets()
  const tecladoAbierto = useKeyboardVisible()
  const [modo, setModo] = React.useState<Modo>('menu')
  const [motivo, setMotivo] = React.useState<ChatReportReason | null>(null)
  const [detalle, setDetalle] = React.useState('')
  const [adjuntar, setAdjuntar] = React.useState(true)
  const [tambienBloquear, setTambienBloquear] = React.useState(true)
  const [ocupado, setOcupado] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!visible) {
      setModo('menu')
      setMotivo(null)
      setDetalle('')
      setAdjuntar(true)
      setTambienBloquear(!blockedByMe)
      setOcupado(false)
      setError(null)
    }
  }, [visible, blockedByMe])

  const nombre = counterpartName || 'esta persona'
  const hayMensajes = excerpt.length > 0

  const correr = async (accion: () => Promise<void>, fallback: string) => {
    setOcupado(true)
    setError(null)
    try {
      await accion()
    } catch (err) {
      setError(errorMessage(err, fallback))
      setOcupado(false)
    }
  }

  const enviarReporte = () => {
    if (!motivo) return
    correr(
      () =>
        onReport({
          reason: motivo,
          details: detalle.trim() || undefined,
          messageExcerpt: adjuntar && hayMensajes ? excerpt : undefined,
          alsoBlock: tambienBloquear && !blockedByMe,
        }),
      'No se pudo enviar el reporte',
    )
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.teclado}
        // En iOS el teclado tapaba el campo y el botón de la hoja. Android ya
        // achica la ventana del modal (adjustResize): sumar padding la subiría dos veces.
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable accessible={false} style={styles.overlay} onPress={ocupado ? undefined : onClose}>
          <Pressable accessible={false} style={[styles.sheet, { paddingBottom: (tecladoAbierto ? 0 : insets.bottom) + 20 }]} onPress={() => {}}>
            <View style={styles.handle} />

            {modo === 'menu' && (
              <>
                <Text style={styles.title}>{nombre}</Text>
                <TouchableOpacity accessibilityRole="button" style={styles.opcion} onPress={() => setModo('reportar')}>
                  <Ionicons name="flag-outline" size={22} color={Colors.error} />
                  <View style={styles.opcionTexto}>
                    <Text style={styles.opcionLabel}>Reportar</Text>
                    <Text style={styles.opcionHint}>Cuéntanos qué pasó. Lo revisa el equipo de Mandaditos.</Text>
                  </View>
                </TouchableOpacity>
                {blockedByMe ? (
                  <TouchableOpacity accessibilityRole="button"
                    style={styles.opcion}
                    disabled={ocupado}
                    onPress={() => correr(onUnblock, 'No se pudo desbloquear')}
                  >
                    <Ionicons name="lock-open-outline" size={22} color={Colors.textPrimary} />
                    <View style={styles.opcionTexto}>
                      <Text style={styles.opcionLabel}>Desbloquear</Text>
                      <Text style={styles.opcionHint}>Podrán volver a escribirse y coincidir en un mandado.</Text>
                    </View>
                    {ocupado ? <ActivityIndicator size="small" color={Colors.primary} /> : null}
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity accessibilityRole="button" style={styles.opcion} onPress={() => setModo('bloquear')}>
                    <Ionicons name="ban-outline" size={22} color={Colors.error} />
                    <View style={styles.opcionTexto}>
                      <Text style={styles.opcionLabel}>Bloquear</Text>
                      <Text style={styles.opcionHint}>No podrán escribirse ni volver a coincidir en un mandado.</Text>
                    </View>
                  </TouchableOpacity>
                )}
                {error ? <Text style={styles.error}>{error}</Text> : null}
                <TouchableOpacity accessibilityRole="button" style={styles.volver} onPress={onClose} disabled={ocupado}>
                  <Text style={styles.volverText}>Cerrar</Text>
                </TouchableOpacity>
              </>
            )}

            {modo === 'bloquear' && (
              <>
                <Text style={styles.title}>¿Bloquear a {nombre}?</Text>
                <Text style={styles.description}>
                  No podrán escribirse por el chat y la app no los volverá a juntar en un mandado. El pedido
                  de ahora sigue su curso: si hay un problema de seguridad, repórtalo también.
                </Text>
                {error ? <Text style={styles.error}>{error}</Text> : null}
                <View style={styles.acciones}>
                  <TouchableOpacity accessibilityRole="button" style={styles.volver} onPress={() => setModo('menu')} disabled={ocupado}>
                    <Text style={styles.volverText}>Volver</Text>
                  </TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button"
                    style={[styles.confirmar, styles.confirmarDestructivo, ocupado && styles.inactivo]}
                    onPress={() => correr(onBlock, 'No se pudo bloquear')}
                    disabled={ocupado}
                  >
                    {ocupado ? (
                      <ActivityIndicator size="small" color={Colors.white} />
                    ) : (
                      <Text style={styles.confirmarText}>Bloquear</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </>
            )}

            {modo === 'reportar' && (
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
                <Text style={styles.title}>Reportar a {nombre}</Text>
                <Text style={styles.subtitulo}>¿Qué pasó?</Text>
                <View style={styles.motivos}>
                  {MOTIVOS.map((m) => {
                    const elegido = motivo === m.value
                    return (
                      <TouchableOpacity accessibilityRole="button"
                        key={m.value}
                        style={[styles.chip, elegido && styles.chipElegido]}
                        onPress={() => setMotivo(m.value)}
                        disabled={ocupado}
                      >
                        <Text style={[styles.chipText, elegido && styles.chipTextElegido]}>{m.label}</Text>
                      </TouchableOpacity>
                    )
                  })}
                </View>

                <View style={styles.box}>
                  <TextInput
                    style={styles.input}
                    value={detalle}
                    onChangeText={setDetalle}
                    placeholder="Detalles (opcional)"
                    placeholderTextColor={Colors.textDisabled}
                    multiline
                    maxLength={1000}
                    editable={!ocupado}
                  />
                </View>

                {hayMensajes ? (
                  <View style={styles.toggle}>
                    <View style={styles.toggleTexto}>
                      <Text style={styles.toggleLabel}>Adjuntar los últimos mensajes</Text>
                      <Text style={styles.toggleHint}>
                        El chat está cifrado y no podemos leerlo. Si lo dejas encendido, mandamos los últimos
                        mensajes de esta conversación junto al reporte.
                      </Text>
                    </View>
                    <Switch
                      value={adjuntar}
                      onValueChange={setAdjuntar}
                      trackColor={{ false: Colors.border, true: Colors.primary }}
                      thumbColor={Colors.white}
                    />
                  </View>
                ) : null}

                {!blockedByMe ? (
                  <View style={styles.toggle}>
                    <View style={styles.toggleTexto}>
                      <Text style={styles.toggleLabel}>Bloquear también</Text>
                      <Text style={styles.toggleHint}>No podrán escribirse ni volver a coincidir.</Text>
                    </View>
                    <Switch
                      value={tambienBloquear}
                      onValueChange={setTambienBloquear}
                      trackColor={{ false: Colors.border, true: Colors.primary }}
                      thumbColor={Colors.white}
                    />
                  </View>
                ) : null}

                {error ? <Text style={styles.error}>{error}</Text> : null}

                <View style={styles.acciones}>
                  <TouchableOpacity accessibilityRole="button" style={styles.volver} onPress={() => setModo('menu')} disabled={ocupado}>
                    <Text style={styles.volverText}>Volver</Text>
                  </TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button"
                    style={[styles.confirmar, (!motivo || ocupado) && styles.inactivo]}
                    onPress={enviarReporte}
                    disabled={!motivo || ocupado}
                  >
                    {ocupado ? (
                      <ActivityIndicator size="small" color={Colors.white} />
                    ) : (
                      <Text style={styles.confirmarText}>Enviar reporte</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </ScrollView>
            )}
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  teclado: { flex: 1 },
  overlay: { flex: 1, backgroundColor: Colors.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 14,
    maxHeight: '90%',
  },
  handle: {
    alignSelf: 'center',
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.border,
    marginBottom: 6,
  },
  form: { gap: 14 },
  title: { ...typography.title, color: Colors.textPrimary },
  subtitulo: { ...typography.bodyBold, color: Colors.textPrimary },
  description: { ...typography.body, color: Colors.textSecondary },
  opcion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  opcionTexto: { flex: 1 },
  opcionLabel: { ...typography.bodyBold, color: Colors.textPrimary },
  opcionHint: { ...typography.small, color: Colors.textSecondary, marginTop: 2 },
  motivos: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: radius.full,
    backgroundColor: Colors.surface,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  chipElegido: { borderColor: Colors.primary, backgroundColor: Colors.chipBg },
  chipText: { ...typography.small, color: Colors.textPrimary },
  chipTextElegido: { ...typography.small, fontFamily: 'NunitoSans_700Bold', color: Colors.primaryText },
  box: { backgroundColor: Colors.surface, borderRadius: radius.md, padding: 16 },
  input: {
    ...typography.body,
    color: Colors.textPrimary,
    minHeight: 60,
    textAlignVertical: 'top',
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    padding: 14,
  },
  toggleTexto: { flex: 1 },
  toggleLabel: { ...typography.bodyBold, color: Colors.textPrimary },
  toggleHint: { ...typography.small, color: Colors.textSecondary, marginTop: 2 },
  error: { ...typography.small, color: Colors.errorText },
  acciones: { flexDirection: 'row', gap: 12, marginTop: 4 },
  volver: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    borderRadius: radius.lg,
    backgroundColor: Colors.surface,
  },
  volverText: { ...typography.bodyBold, color: Colors.textPrimary },
  confirmar: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    borderRadius: radius.lg,
    backgroundColor: Colors.primary,
    ...clayShadow,
  },
  confirmarDestructivo: { backgroundColor: Colors.error },
  inactivo: { opacity: 0.45 },
  confirmarText: { ...typography.bodyBold, color: Colors.white },
})
