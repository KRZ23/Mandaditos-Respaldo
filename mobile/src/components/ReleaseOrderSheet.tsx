import React from 'react'
import {
  View,
  Text,
  Modal,
  Pressable,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useKeyboardVisible } from '../hooks/useKeyboardVisible'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { typography, radius, clayShadow } from '../theme/claymorphism'

/**
 * Soltar un mandado que no se puede terminar (ciclo 38).
 *
 * Hasta este ciclo no había forma: una llanta pinchada dejaba el mandado
 * bloqueado para siempre y al repartidor con él. Ahora puede soltarlo, pero
 * tiene que decir qué pasó — sin texto esto sería un botón de escape sin coste,
 * y lo que queda en la auditoría no serviría para entender nada.
 *
 * Es hoja propia y no `Alert.alert`: el `Alert` no admite un campo de texto con
 * contador y se ve como una caja de Android en medio de la app.
 */

export const MOTIVOS = [
  { code: 'AVERIA', label: 'Se me averió la moto', icon: 'construct-outline' },
  { code: 'ACCIDENTE', label: 'Tuve un accidente', icon: 'warning-outline' },
  { code: 'SALUD', label: 'Me siento mal', icon: 'medkit-outline' },
  { code: 'CLIENTE_NO_RESPONDE', label: 'No ubico al cliente', icon: 'call-outline' },
  { code: 'OTRO', label: 'Otro motivo', icon: 'ellipsis-horizontal' },
] as const

const NOTAS_MIN = 10
const NOTAS_MAX = 500

interface ReleaseOrderSheetProps {
  visible: boolean
  onClose: () => void
  onConfirm: (reason: string, notes: string) => void
  busy?: boolean
  /**
   * Si el encargo ya está en su moto. Cambia el aviso por completo: no es
   * "otro lo tomará" sino "tendrás que entregárselo a quien venga".
   */
  conEncargoEnMano: boolean
  error?: string | null
}

export const ReleaseOrderSheet = ({
  visible,
  onClose,
  onConfirm,
  busy = false,
  conEncargoEnMano,
  error,
}: ReleaseOrderSheetProps) => {
  const insets = useSafeAreaInsets()
  const tecladoAbierto = useKeyboardVisible()
  const [reason, setReason] = React.useState<string | null>(null)
  const [notes, setNotes] = React.useState('')

  // Al cerrarse se olvida lo escrito: si no, reabrir la hoja para otro mandado
  // mostraría el motivo del anterior ya elegido.
  React.useEffect(() => {
    if (!visible) {
      setReason(null)
      setNotes('')
    }
  }, [visible])

  const notasSuficientes = notes.trim().length >= NOTAS_MIN
  const puedeConfirmar = reason !== null && notasSuficientes && !busy

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.teclado}
        // En iOS el teclado tapaba el campo y el botón de la hoja. Android ya
        // achica la ventana del modal (adjustResize): sumar padding la subiría dos veces.
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable accessible={false} style={styles.overlay} onPress={busy ? undefined : onClose}>
          <Pressable accessible={false} style={[styles.sheet, { paddingBottom: (tecladoAbierto ? 0 : insets.bottom) + 20 }]} onPress={() => {}}>
            <View style={styles.handle} />

            <Text style={styles.title}>¿Qué pasó?</Text>
            <Text style={styles.subtitle}>
              {conEncargoEnMano
                ? 'El encargo sigue contigo. Buscaremos a otro repartidor para que vaya a recogerlo donde estés.'
                : 'El mandado volverá a la lista para que otro repartidor lo tome.'}
            </Text>

            <View style={styles.motivos}>
              {MOTIVOS.map((m) => {
                const activo = reason === m.code
                return (
                  <TouchableOpacity accessibilityRole="button"
                    key={m.code}
                    style={[styles.motivo, activo && styles.motivoActivo]}
                    onPress={() => setReason(m.code)}
                    disabled={busy}
                  >
                    <Ionicons
                      name={m.icon as never}
                      size={20}
                      color={activo ? Colors.primary : Colors.textSecondary}
                    />
                    <Text style={[styles.motivoText, activo && styles.motivoTextActivo]}>
                      {m.label}
                    </Text>
                    {activo && <Ionicons name="checkmark-circle" size={20} color={Colors.primary} />}
                  </TouchableOpacity>
                )
              })}
            </View>

            <View style={styles.notasBox}>
              <TextInput
                style={styles.notasInput}
                value={notes}
                onChangeText={setNotes}
                placeholder="Cuéntanos brevemente qué pasó"
                placeholderTextColor={Colors.textDisabled}
                multiline
                maxLength={NOTAS_MAX}
                editable={!busy}
              />
              <Text style={[styles.contador, !notasSuficientes && styles.contadorCorto]}>
                {notes.trim().length < NOTAS_MIN
                  ? `Faltan ${NOTAS_MIN - notes.trim().length} caracteres`
                  : `${notes.length} / ${NOTAS_MAX}`}
              </Text>
            </View>

            {conEncargoEnMano && (
              <View style={styles.avisoCustodia}>
                <Ionicons name="cube-outline" size={18} color={Colors.warning} />
                <Text style={styles.avisoCustodiaText}>
                  Cuidas el encargo hasta que llegue el relevo. No podrás tomar otros mandados
                  mientras tanto.
                </Text>
              </View>
            )}

            {error && <Text style={styles.error}>{error}</Text>}

            <View style={styles.acciones}>
              <TouchableOpacity accessibilityRole="button" style={styles.volver} onPress={onClose} disabled={busy}>
                <Text style={styles.volverText}>Volver</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button"
                style={[styles.confirmar, !puedeConfirmar && styles.confirmarInactivo]}
                onPress={() => reason && onConfirm(reason, notes.trim())}
                disabled={!puedeConfirmar}
              >
                {busy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.confirmarText}>Soltar mandado</Text>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  teclado: { flex: 1 },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 14,
  },
  handle: {
    alignSelf: 'center',
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.border,
    marginBottom: 6,
  },
  title: {
    ...typography.title,
    color: Colors.textPrimary,
  },
  subtitle: {
    ...typography.body,
    color: Colors.textSecondary,
  },
  motivos: {
    gap: 8,
  },
  motivo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.surface,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  motivoActivo: {
    borderColor: Colors.primary,
  },
  motivoText: {
    ...typography.body,
    color: Colors.textPrimary,
    flex: 1,
  },
  motivoTextActivo: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
  },
  notasBox: {
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    padding: 16,
  },
  notasInput: {
    ...typography.body,
    color: Colors.textPrimary,
    minHeight: 70,
    textAlignVertical: 'top',
  },
  contador: {
    ...typography.small,
    color: Colors.textDisabled,
    textAlign: 'right',
    marginTop: 8,
  },
  contadorCorto: {
    color: Colors.warningText,
  },
  avisoCustodia: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: 'rgba(255, 149, 0, 0.10)',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 149, 0, 0.25)',
    padding: 12,
  },
  avisoCustodiaText: {
    ...typography.small,
    color: Colors.textPrimary,
    flex: 1,
  },
  error: {
    ...typography.small,
    color: Colors.errorText,
  },
  acciones: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 4,
  },
  volver: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    borderRadius: radius.lg,
    backgroundColor: Colors.surface,
  },
  volverText: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
  },
  confirmar: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    borderRadius: radius.lg,
    backgroundColor: Colors.error,
    ...clayShadow,
  },
  confirmarInactivo: {
    opacity: 0.45,
  },
  confirmarText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
})
