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
import { useKeyboardVisible } from '../../hooks/useKeyboardVisible'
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

/**
 * Una opción de duración. Genérico a propósito: la hoja no sabe qué son los
 * tramos, solo los pinta y devuelve el que se eligió.
 */
export interface SheetChoice {
  value: string
  label: string
  hint?: string
}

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
  /**
   * Tramos a elegir antes de confirmar (ciclo 43: la duración de la
   * suspensión). Sin esto la hoja se comporta como siempre.
   *
   * **Ninguno viene marcado de entrada.** El botón no se habilita hasta que se
   * elige uno, porque el tramo más duro no puede ser lo que sale por no tocar
   * nada — que es exactamente lo que pasaba antes, cuando la única suspensión
   * posible era la indefinida.
   */
  choices?: SheetChoice[]
  choiceLabel?: string
  onClose: () => void
  onConfirm: (reason: string, choice?: string) => void
}

export const ReasonSheet = ({
  visible,
  title,
  description,
  confirmLabel,
  destructive = false,
  busy = false,
  error,
  choices,
  choiceLabel,
  onClose,
  onConfirm,
}: ReasonSheetProps) => {
  const insets = useSafeAreaInsets()
  const tecladoAbierto = useKeyboardVisible()
  const [reason, setReason] = React.useState('')
  const [choice, setChoice] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!visible) {
      setReason('')
      setChoice(null)
    }
  }, [visible])

  const faltan = MIN - reason.trim().length
  const faltaElegir = Boolean(choices?.length) && choice === null
  const puede = faltan <= 0 && !faltaElegir && !busy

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
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.description}>{description}</Text>

            {choices?.length ? (
              <View style={styles.tramos}>
                {choiceLabel ? <Text style={styles.tramosTitulo}>{choiceLabel}</Text> : null}
                {choices.map((opcion) => {
                  const elegida = choice === opcion.value
                  return (
                    <TouchableOpacity accessibilityRole="button"
                      key={opcion.value}
                      style={[styles.tramo, elegida && styles.tramoElegido]}
                      onPress={() => setChoice(opcion.value)}
                      disabled={busy}
                    >
                      <View style={[styles.radio, elegida && styles.radioElegido]}>
                        {elegida ? <View style={styles.radioPunto} /> : null}
                      </View>
                      <View style={styles.tramoTexto}>
                        <Text style={[styles.tramoLabel, elegida && styles.tramoLabelElegido]}>
                          {opcion.label}
                        </Text>
                        {opcion.hint ? <Text style={styles.tramoHint}>{opcion.hint}</Text> : null}
                      </View>
                    </TouchableOpacity>
                  )
                })}
              </View>
            ) : null}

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
              <TouchableOpacity accessibilityRole="button" style={styles.volver} onPress={onClose} disabled={busy}>
                <Text style={styles.volverText}>Volver</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button"
                style={[
                  styles.confirmar,
                  destructive && styles.confirmarDestructivo,
                  !puede && styles.inactivo,
                ]}
                onPress={() => onConfirm(reason.trim(), choice ?? undefined)}
                disabled={!puede}
              >
                {busy ? (
                  <ActivityIndicator size="small" color={Colors.white} />
                ) : (
                  <Text style={styles.confirmarText}>{confirmLabel}</Text>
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
  overlay: { flex: 1, backgroundColor: Colors.overlay, justifyContent: 'flex-end' },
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
  tramos: { gap: 8 },
  tramosTitulo: { ...typography.bodyBold, color: Colors.textPrimary, marginBottom: 2 },
  tramo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: 'transparent',
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  tramoElegido: { borderColor: Colors.primary },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioElegido: { borderColor: Colors.primary },
  radioPunto: { width: 10, height: 10, borderRadius: 5, backgroundColor: Colors.primary },
  tramoTexto: { flex: 1 },
  tramoLabel: { ...typography.body, color: Colors.textPrimary },
  tramoLabelElegido: { ...typography.bodyBold, color: Colors.textPrimary },
  tramoHint: { ...typography.small, color: Colors.textSecondary, marginTop: 2 },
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
  contadorCorto: { color: Colors.warningText },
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
