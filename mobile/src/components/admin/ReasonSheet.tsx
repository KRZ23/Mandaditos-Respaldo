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
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Colors } from '../../theme/colors'
import { typography, radius, clayShadow } from '../../theme/claymorphism'

/**
 * Pedir el motivo antes de una acción del panel (ciclo 39).
 *
 * El servidor exige diez caracteres en todas las escrituras de `/admin`, así
 * que esto no es una cortesía de la interfaz: sin motivo la petición vuelve con
 * 400. Se pide acá para que el admin lo escriba mirando lo que va a hacer, y no
 * para justificar después.
 *
 * Es hoja propia y no `Alert.prompt` —que además solo existe en iOS—: hace
 * falta contador, el botón deshabilitado hasta que el texto valga, y poder
 * teñir de rojo lo destructivo.
 */

const MIN = 10
const MAX = 500

interface ReasonSheetProps {
  visible: boolean
  title: string
  /** Qué va a pasar exactamente. Lo lee justo antes de confirmar. */
  description: string
  confirmLabel: string
  /** Tiñe el botón de rojo. Para lo que no se puede deshacer. */
  destructive?: boolean
  busy?: boolean
  error?: string | null
  onClose: () => void
  onConfirm: (reason: string) => void
}

export const ReasonSheet = ({
  visible,
  title,
  description,
  confirmLabel,
  destructive = false,
  busy = false,
  error,
  onClose,
  onConfirm,
}: ReasonSheetProps) => {
  const insets = useSafeAreaInsets()
  const [reason, setReason] = React.useState('')

  React.useEffect(() => {
    if (!visible) setReason('')
  }, [visible])

  const faltan = MIN - reason.trim().length
  const puede = faltan <= 0 && !busy

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={busy ? undefined : onClose}>
        <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]} onPress={() => {}}>
          <View style={styles.handle} />
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.description}>{description}</Text>

          <View style={styles.box}>
            <TextInput
              style={styles.input}
              value={reason}
              onChangeText={setReason}
              placeholder="¿Por qué? Queda registrado con tu nombre"
              placeholderTextColor={Colors.textDisabled}
              multiline
              maxLength={MAX}
              editable={!busy}
              autoFocus
            />
            <Text style={[styles.contador, faltan > 0 && styles.contadorCorto]}>
              {faltan > 0 ? `Faltan ${faltan} caracteres` : `${reason.length} / ${MAX}`}
            </Text>
          </View>

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <View style={styles.acciones}>
            <TouchableOpacity style={styles.volver} onPress={onClose} disabled={busy}>
              <Text style={styles.volverText}>Volver</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.confirmar,
                destructive && styles.confirmarDestructivo,
                !puede && styles.inactivo,
              ]}
              onPress={() => onConfirm(reason.trim())}
              disabled={!puede}
            >
              {busy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.confirmarText}>{confirmLabel}</Text>
              )}
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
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
  title: { ...typography.title, color: Colors.textPrimary },
  description: { ...typography.body, color: Colors.textSecondary },
  box: { backgroundColor: Colors.surface, borderRadius: radius.md, padding: 16 },
  input: {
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
  contadorCorto: { color: Colors.warning },
  error: { ...typography.small, color: Colors.error },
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
  confirmarText: { ...typography.bodyBold, color: '#FFFFFF' },
})
