import React, { useEffect, useState } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { HojaModal } from './HojaModal'
import type { CancelMotivo } from '../services/orderService'
import { Colors } from '../theme/colors'
import { radius, spacing, typography } from '../theme/claymorphism'
import { useBottomSpace } from '../hooks/useBottomSpace'

const MOTIVOS: { id: CancelMotivo; texto: string; icono: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'YA_NO_LO_NECESITO', texto: 'Ya no lo necesito', icono: 'close-circle-outline' },
  { id: 'TARDA_MUCHO', texto: 'Tarda demasiado', icono: 'time-outline' },
  { id: 'ERROR_EN_DATOS', texto: 'Me equivoqué en los datos', icono: 'create-outline' },
  { id: 'LO_RESOLVI_DE_OTRA_FORMA', texto: 'Lo resolví de otra forma', icono: 'checkmark-done-outline' },
  { id: 'PROBLEMA_CON_REPARTIDOR', texto: 'Problema con el repartidor', icono: 'person-remove-outline' },
  { id: 'OTRO', texto: 'Otro motivo', icono: 'ellipsis-horizontal-circle-outline' },
]
const MOTIVOS_COURIER = MOTIVOS
  .filter((m) => m.id !== 'TARDA_MUCHO' && m.id !== 'PROBLEMA_CON_REPARTIDOR')
  .map((m) => m.id === 'OTRO' ? { ...m, texto: 'Otro motivo personal' } : m)

/** Con estos hay que explicar: sin texto no se sabe qué pasó. */
const PIDEN_DETALLE: CancelMotivo[] = ['OTRO', 'PROBLEMA_CON_REPARTIDOR']
const PALABRA = 'CANCELAR'
const DETALLE_MIN = 10

interface CancelarMandadoSheetProps {
  visible: boolean
  onClose: () => void
  onConfirm: (motivo: CancelMotivo, notas: string) => void
  busy?: boolean
  error?: string | null
  /** Ya tiene repartidor asignado. */
  conRepartidor?: boolean
  /** El repartidor ya está en el recojo o lleva el encargo (cláusula 5). */
  conEncargo?: boolean
  /** Abre la cláusula de cancelación de los términos. */
  onVerClausula?: () => void
  /** Courier reutiliza el mismo freno con su advertencia de dinero. */
  courier?: boolean
  sinReembolso?: boolean
}

/**
 * Cancelar un mandado, con freno (2026-11-09).
 *
 * Antes era un "¿Seguro?" y un toque. Ahora hay que elegir el motivo
 * —explicarlo si es "otro" o un problema con el repartidor— y escribir
 * CANCELAR: nadie cancela sin querer, y queda registrado por qué. Si el
 * repartidor ya está en el recojo o lleva el encargo, se recuerda que puede
 * quedárselo o desecharlo (cláusula 5 de los términos).
 */
export const CancelarMandadoSheet = ({
  visible,
  onClose,
  onConfirm,
  busy = false,
  error,
  conRepartidor = false,
  conEncargo = false,
  onVerClausula,
  courier = false,
  sinReembolso = false,
}: CancelarMandadoSheetProps) => {
  const bottomSpace = useBottomSpace()
  const [motivo, setMotivo] = useState<CancelMotivo | null>(null)
  const [notas, setNotas] = useState('')
  const [palabra, setPalabra] = useState('')
  const [aceptaSinReembolso, setAceptaSinReembolso] = useState(false)

  // Cada vez que se abre, desde cero.
  useEffect(() => {
    if (!visible) return
    setMotivo(null)
    setNotas('')
    setPalabra('')
    setAceptaSinReembolso(false)
  }, [visible])

  const pideDetalle = motivo != null && PIDEN_DETALLE.includes(motivo)
  const motivos = courier ? MOTIVOS_COURIER : MOTIVOS
  const detalleOk = !pideDetalle || notas.trim().length >= DETALLE_MIN
  const palabraOk = palabra.trim().toUpperCase() === PALABRA
  const listo = motivo != null && detalleOk && palabraOk && (!sinReembolso || aceptaSinReembolso) && !busy
  const titulo = courier ? 'Cancelar pedido' : 'Cancelar mandado'
  const cerrar = () => { if (!busy) onClose() }

  return (
    <HojaModal visible={visible} onRequestClose={cerrar} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable accessible={false} style={styles.fuera} onPress={cerrar}>
          <Pressable accessible={false} style={styles.hoja} onPress={() => {}}>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[styles.contenido, { paddingBottom: bottomSpace.footer + spacing.md }]}
            >
              <View style={styles.asa} />
              <Text style={styles.titulo} accessibilityRole="header">
                {titulo}
              </Text>

              {courier ? (
                <View style={sinReembolso ? styles.alertaRoja : styles.alertaAmbar}>
                  <Ionicons name="warning" size={20} color={sinReembolso ? Colors.errorText : Colors.warningText} />
                  <View style={styles.flex}>
                    <Text style={styles.alertaTitulo}>{sinReembolso ? 'Tu dinero no será reembolsado' : 'Todavía no pagaste este pedido'}</Text>
                    <Text style={styles.alertaTexto}>
                      {sinReembolso
                        ? 'El dinero que pagaste por la comida no será reembolsado. Tu pedido no será entregado. Esta cancelación no se puede deshacer.'
                        : 'No se te cobrará nada. Esta cancelación no se puede deshacer.'}
                    </Text>
                  </View>
                </View>
              ) : conEncargo ? (
                <View style={styles.alertaRoja}>
                  <Ionicons name="warning" size={20} color={Colors.errorText} />
                  <View style={styles.flex}>
                    <Text style={styles.alertaTitulo}>El repartidor ya está con tu encargo</Text>
                    <Text style={styles.alertaTexto}>
                      Si cancelas ahora, tiene la potestad de quedarse con el encargo o desecharlo, y la tarifa se
                      cobra igual porque el viaje ya está hecho. No hay vuelta atrás.
                    </Text>
                    {onVerClausula ? (
                      <TouchableOpacity accessibilityRole="link" onPress={onVerClausula} hitSlop={6}>
                        <Text style={styles.enlace}>Ver cláusula 5 de los términos</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              ) : conRepartidor ? (
                <View style={styles.alertaAmbar}>
                  <Ionicons name="bicycle" size={20} color={Colors.warningText} />
                  <Text style={[styles.alertaTexto, styles.flex]}>
                    Tu repartidor ya va hacia el recojo. Si cancelas, se queda sin el viaje.
                  </Text>
                </View>
              ) : null}

              <Text style={styles.seccion}>¿Por qué cancelas?</Text>
              <View style={styles.motivos}>
                {motivos.map((m) => {
                  const activo = motivo === m.id
                  return (
                    <TouchableOpacity
                      key={m.id}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: activo }}
                      style={[styles.motivo, activo && styles.motivoActivo]}
                      onPress={() => setMotivo(m.id)}
                    >
                      <Ionicons name={m.icono} size={16} color={activo ? Colors.white : Colors.textSecondary} />
                      <Text style={[styles.motivoTexto, activo && styles.motivoTextoActivo]}>{m.texto}</Text>
                    </TouchableOpacity>
                  )
                })}
              </View>

              <TextInput
                style={[styles.input, styles.inputLargo, pideDetalle && !detalleOk && notas.length > 0 && styles.inputMal]}
                value={notas}
                onChangeText={setNotas}
                placeholder={pideDetalle ? 'Cuéntanos qué pasó (obligatorio)' : 'Cuéntanos más (opcional)'}
                placeholderTextColor={Colors.textDisabled}
                multiline
                maxLength={500}
              />
              {pideDetalle && !detalleOk ? (
                <Text style={styles.pista}>Escribe al menos {DETALLE_MIN} caracteres.</Text>
              ) : null}

              <Text style={styles.seccion}>
                Escribe <Text style={styles.palabra}>{PALABRA}</Text> para confirmar
              </Text>
              <TextInput
                style={[styles.input, palabraOk && styles.inputBien]}
                value={palabra}
                onChangeText={setPalabra}
                placeholder={PALABRA}
                placeholderTextColor={Colors.textDisabled}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={12}
                accessibilityLabel={`Escribe ${PALABRA} para confirmar`}
              />

              {sinReembolso ? (
                <TouchableOpacity
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: aceptaSinReembolso, disabled: busy }}
                  disabled={busy}
                  style={styles.aceptacion}
                  onPress={() => setAceptaSinReembolso((v) => !v)}
                >
                  <Ionicons name={aceptaSinReembolso ? 'checkbox' : 'square-outline'} size={24} color={Colors.errorText} />
                  <Text style={[styles.alertaTexto, styles.flex]}>Entiendo y acepto que mi dinero no será reembolsado.</Text>
                </TouchableOpacity>
              ) : null}

              {error ? <Text style={styles.error}>{error}</Text> : null}

              <View style={styles.botones}>
                <TouchableOpacity accessibilityRole="button" style={styles.volver} onPress={onClose} disabled={busy}>
                  <Text style={styles.volverTexto}>Volver</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !listo }}
                  style={[styles.cancelar, !listo && styles.apagado]}
                  onPress={() => motivo && onConfirm(motivo, notas.trim())}
                  disabled={!listo}
                >
                  {busy ? (
                    <ActivityIndicator color={Colors.white} />
                  ) : (
                    <Text style={styles.cancelarTexto}>{titulo}</Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </HojaModal>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  fuera: { flex: 1, justifyContent: 'flex-end' },
  hoja: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    maxHeight: '92%',
  },
  contenido: { paddingHorizontal: spacing.md, paddingTop: spacing.sm, gap: 12 },
  asa: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: Colors.border },
  titulo: { ...typography.title, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.textPrimary },
  alertaRoja: {
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    backgroundColor: Colors.errorSurface,
    borderColor: Colors.errorBorder,
  },
  alertaAmbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    backgroundColor: Colors.warningBg,
    borderColor: Colors.warningBorder,
  },
  alertaTitulo: { ...typography.bodyBold, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.errorText },
  alertaTexto: { ...typography.caption, color: Colors.textPrimary, marginTop: 2 },
  enlace: { ...typography.caption, color: Colors.infoText, textDecorationLine: 'underline', marginTop: 6 },
  seccion: { ...typography.bodyBold, color: Colors.textPrimary, marginTop: 4 },
  palabra: { fontFamily: 'NunitoSans_800ExtraBold', color: Colors.errorText },
  motivos: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  motivo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.background,
  },
  motivoActivo: { backgroundColor: Colors.error, borderColor: Colors.error },
  motivoTexto: { ...typography.caption, fontFamily: 'NunitoSans_700Bold', color: Colors.textPrimary },
  motivoTextoActivo: { color: Colors.white },
  input: {
    ...typography.body,
    color: Colors.textPrimary,
    borderWidth: 1,
    borderColor: Colors.borderWarm,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  inputLargo: { minHeight: 72, textAlignVertical: 'top' },
  inputMal: { borderColor: Colors.errorBorder },
  inputBien: { borderColor: Colors.successBorder },
  pista: { ...typography.small, color: Colors.errorText, marginTop: -6 },
  error: { ...typography.caption, color: Colors.errorText, textAlign: 'center' },
  botones: { flexDirection: 'row', gap: 10, marginTop: 4 },
  aceptacion: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
  volver: {
    flex: 1,
    minHeight: 50,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.background,
  },
  volverTexto: { ...typography.bodyBold, color: Colors.textSecondary },
  cancelar: {
    flex: 1.4,
    minHeight: 50,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.error,
  },
  cancelarTexto: { ...typography.bodyBold, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.white },
  apagado: { opacity: 0.45 },
})
