import React from 'react'
import { View, Text, TextInput, TouchableOpacity, StyleSheet, type TextInputProps } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useErrandDraftStore } from '../store/errandDraftStore'
import { useAuthStore } from '../store/authStore'
import {
  CATEGORY_LABELS,
  DELIVERY_MODES,
  DELIVERY_MODE_LABELS,
  DRIVER_NOTES_MAX,
  ERRAND_CATEGORIES,
  isValidPeruPhone,
} from '../config/errandDetails'
import { Colors } from '../theme/colors'
import { clay, typography, radius, clayShadow } from '../theme/claymorphism'

interface ErrandExtrasSheetProps {
  /** Volver a la hoja de detalles. */
  onDone: () => void
  /** Dentro de la hoja arrastrable tiene que ser `BottomSheetTextInput`. */
  InputComponent?: React.ComponentType<TextInputProps>
  onInputFocus?: () => void
}

/**
 * "Detalles de la solicitud" (ciclo 23): a quién se entrega, qué lleva y hasta
 * dónde sube el repartidor.
 *
 * No tiene botón de guardar: el borrador es un store, lo que se escribe ya está
 * guardado. El botón solo cierra. Nada acá es obligatorio — quien no quiere
 * detallar nada no entra a esta hoja y pide el mandado igual.
 */
export const ErrandExtrasSheet = ({
  onDone,
  InputComponent = TextInput,
  onInputFocus,
}: ErrandExtrasSheetProps) => {
  const pickupAddress = useErrandDraftStore((s) => s.pickupAddress)
  const deliveryAddress = useErrandDraftStore((s) => s.deliveryAddress)
  const deliveryMode = useErrandDraftStore((s) => s.deliveryMode)
  const setDeliveryMode = useErrandDraftStore((s) => s.setDeliveryMode)
  const itemCategory = useErrandDraftStore((s) => s.itemCategory)
  const setItemCategory = useErrandDraftStore((s) => s.setItemCategory)
  const senderPhone = useErrandDraftStore((s) => s.senderPhone)
  const setSenderPhone = useErrandDraftStore((s) => s.setSenderPhone)
  const recipientPhone = useErrandDraftStore((s) => s.recipientPhone)
  const setRecipientPhone = useErrandDraftStore((s) => s.setRecipientPhone)
  const driverNotes = useErrandDraftStore((s) => s.driverNotes)
  const setDriverNotes = useErrandDraftStore((s) => s.setDriverNotes)
  const userPhone = useAuthStore((s) => s.user?.phone)

  // El teléfono del remitente arranca con el del cliente: en la mayoría de los
  // mandados el que entrega el encargo es él mismo. Solo se siembra si el campo
  // está vacío, para no pisar lo que ya escribió.
  React.useEffect(() => {
    if (!senderPhone && userPhone) setSenderPhone(userPhone)
    // Deliberadamente solo al montar: después el campo es del usuario.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // El aviso aparece al salir del campo, no mientras se teclea: con tres
  // dígitos escritos el número todavía no es inválido, está a medias.
  const [touched, setTouched] = React.useState({ sender: false, recipient: false })
  const senderInvalid = touched.sender && !isValidPeruPhone(senderPhone)
  const recipientInvalid = touched.recipient && !isValidPeruPhone(recipientPhone)

  return (
    <View style={styles.content}>
      <Text style={styles.sectionTitle}>¿Hasta dónde va el repartidor?</Text>
      <View style={styles.segmented}>
        {DELIVERY_MODES.map((mode) => (
          <TouchableOpacity
            key={mode}
            style={[styles.segment, deliveryMode === mode && styles.segmentActive]}
            onPress={() => setDeliveryMode(mode)}
          >
            <Text style={[styles.segmentText, deliveryMode === mode && styles.segmentTextActive]}>
              {DELIVERY_MODE_LABELS[mode].label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      <Text style={styles.hint}>{DELIVERY_MODE_LABELS[deliveryMode].hint}</Text>

      <Text style={styles.sectionTitle}>Lugar de recogida</Text>
      {/* Dirección solo de lectura: se cambia moviendo el mapa, no escribiendo
          acá. Va igual porque sin ella el teléfono de al lado no se entiende. */}
      <View style={styles.addressRow}>
        <Ionicons name="cube" size={16} color={Colors.mapStore} />
        <Text style={styles.addressText} numberOfLines={2}>{pickupAddress || 'Sin dirección'}</Text>
      </View>
      <InputComponent
        style={[styles.input, senderInvalid && styles.inputInvalid]}
        value={senderPhone}
        onChangeText={setSenderPhone}
        onFocus={onInputFocus}
        onBlur={() => setTouched((t) => ({ ...t, sender: true }))}
        placeholder="Teléfono de quien entrega (opcional)"
        placeholderTextColor={Colors.textDisabled}
        keyboardType="phone-pad"
        maxLength={15}
      />

      <Text style={styles.sectionTitle}>Lugar de entrega</Text>
      <View style={styles.addressRow}>
        <Ionicons name="home" size={16} color={Colors.mapDelivery} />
        <Text style={styles.addressText} numberOfLines={2}>{deliveryAddress || 'Sin dirección'}</Text>
      </View>
      <InputComponent
        style={[styles.input, recipientInvalid && styles.inputInvalid]}
        value={recipientPhone}
        onChangeText={setRecipientPhone}
        onFocus={onInputFocus}
        onBlur={() => setTouched((t) => ({ ...t, recipient: true }))}
        placeholder="Teléfono de quien recibe (opcional)"
        placeholderTextColor={Colors.textDisabled}
        keyboardType="phone-pad"
        maxLength={15}
      />
      {(senderInvalid || recipientInvalid) && (
        <Text style={styles.errorText}>
          El teléfono debe ser un móvil peruano de 9 dígitos (empieza con 9).
        </Text>
      )}

      <Text style={styles.sectionTitle}>¿Qué es la entrega?</Text>
      <Text style={styles.hint}>Ayuda al repartidor a saber si puede llevarlo</Text>
      <View style={styles.chipRow}>
        {ERRAND_CATEGORIES.map((category) => {
          const active = itemCategory === category
          return (
            <TouchableOpacity
              key={category}
              style={[styles.chip, active && styles.chipActive]}
              // Volver a tocarla la deselecciona: la categoría es opcional y
              // sin esto no habría forma de volver atrás.
              onPress={() => setItemCategory(active ? null : category)}
            >
              <Ionicons
                name={active ? 'checkmark' : CATEGORY_LABELS[category].icon}
                size={14}
                color={active ? '#FFFFFF' : Colors.textPrimary}
              />
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {CATEGORY_LABELS[category].label}
              </Text>
            </TouchableOpacity>
          )
        })}
      </View>

      <Text style={styles.sectionTitle}>Comentarios para el repartidor</Text>
      <InputComponent
        style={[styles.input, styles.notesInput]}
        value={driverNotes}
        onChangeText={setDriverNotes}
        onFocus={onInputFocus}
        placeholder="Ej: el timbre no funciona, llamar al llegar"
        placeholderTextColor={Colors.textDisabled}
        multiline
        maxLength={DRIVER_NOTES_MAX}
      />

      <TouchableOpacity style={styles.button} onPress={onDone}>
        <Ionicons name="checkmark" size={20} color="#FFFFFF" />
        <Text style={styles.buttonText}>Listo</Text>
      </TouchableOpacity>
    </View>
  )
}

const styles = StyleSheet.create({
  content: {
    gap: 6,
    // Aire de sobra abajo: el último campo es la nota, y sin esto el teclado se
    // le sienta encima sin que quede nada que scrollear para despejarla.
    paddingBottom: 120,
  },
  sectionTitle: {
    ...typography.bodyBold,
    marginTop: 14,
  },
  hint: {
    ...typography.small,
    color: Colors.textDisabled,
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: Colors.background,
    borderRadius: radius.lg,
    padding: 4,
    gap: 4,
    marginTop: 6,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  segmentActive: {
    backgroundColor: Colors.surface,
    ...clayShadow,
  },
  segmentText: {
    ...typography.caption,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  segmentTextActive: {
    color: Colors.textPrimary,
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.background,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 6,
  },
  addressText: {
    ...typography.caption,
    color: Colors.textPrimary,
    flex: 1,
  },
  input: {
    ...clay.input,
    width: '100%',
    marginTop: 8,
  },
  inputInvalid: {
    borderColor: Colors.error,
    borderWidth: 1,
  },
  notesInput: {
    minHeight: 64,
    textAlignVertical: 'top',
  },
  errorText: {
    ...typography.small,
    color: Colors.error,
    marginTop: 4,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: radius.lg,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  chipActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  chipText: {
    ...typography.caption,
    fontWeight: '600',
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  button: {
    ...clay.buttonPrimary,
    marginTop: 20,
  },
  buttonText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
})
