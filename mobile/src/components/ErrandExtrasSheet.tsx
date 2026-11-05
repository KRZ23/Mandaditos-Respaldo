import React from 'react'
import { View, Text, TextInput, TouchableOpacity, StyleSheet, type TextInputProps, ActivityIndicator } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useErrandDraftStore, MIN_FEE } from '../store/errandDraftStore'
import { useAuthStore } from '../store/authStore'
import {
  CATEGORY_LABELS,
  DELIVERY_MODES,
  DELIVERY_MODE_LABELS,
  DRIVER_NOTES_MAX,
  ERRAND_CATEGORIES,
  RECIPIENT_TYPES,
  RECIPIENT_TYPE_LABELS,
  isValidPeruPhone,
} from '../config/errandDetails'
import { Colors } from '../theme/colors'
import { clay, typography, radius } from '../theme/claymorphism'

interface ErrandExtrasSheetProps {
  onDone: () => void
  InputComponent?: React.ComponentType<TextInputProps>
  onInputFocus?: () => void
}

const MODE_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  A_LA_PUERTA: 'walk-outline',
  AL_INMUEBLE: 'business-outline',
}

const CATEGORY_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  ALIMENTOS: 'fast-food-outline',
  ROPA: 'shirt-outline',
  DOCUMENTOS: 'document-text-outline',
  ELECTRONICOS: 'hardware-chip-outline',
  FARMACIA: 'medkit-outline',
  OTROS: 'cube-outline',
}

const RECIPIENT_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  SELF: 'person-outline',
  OTHER: 'people-outline',
}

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
  const recipientType = useErrandDraftStore((s) => s.recipientType)
  const setRecipientType = useErrandDraftStore((s) => s.setRecipientType)
  const recipientName = useErrandDraftStore((s) => s.recipientName)
  const setRecipientName = useErrandDraftStore((s) => s.setRecipientName)
  const userPhone = useAuthStore((s) => s.user?.phone)
  const fee = useErrandDraftStore((s) => s.fee)

  const [touched, setTouched] = React.useState({ sender: false, recipient: false })

  React.useEffect(() => {
    if (!senderPhone && userPhone) setSenderPhone(userPhone)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /**
   * El teléfono de quien recibe sigue a quién va dirigido el mandado.
   *
   * Con "Para mí" se rellena con el número registrado: preguntarlo era
   * redundante, el destinatario es quien está pidiendo y su número ya está en
   * la cuenta. Queda editable porque el de la cuenta no siempre es el bueno
   * para ese encargo — el del trabajo, el de casa, el de alguien que espera.
   *
   * Al pasar a "Para otra persona" se vacía. Dejar ahí el número propio es
   * peor que no tener nada: se envía sin querer y el repartidor llama al
   * remitente creyendo que habla con quien recibe.
   *
   * Ambas cosas solo al CAMBIAR de tipo, no en cada render: si no, borrar el
   * campo a propósito sería imposible, volvería a escribirse solo.
   */
  const tipoPrevio = React.useRef(recipientType)
  React.useEffect(() => {
    const cambioDeTipo = tipoPrevio.current !== recipientType
    tipoPrevio.current = recipientType

    if (recipientType === 'SELF') {
      // `!recipientPhone` cubre el primer montaje con el campo vacío, que no
      // llega a ser un cambio de tipo pero necesita el mismo relleno.
      if (userPhone && (cambioDeTipo || !recipientPhone)) setRecipientPhone(userPhone)
      return
    }
    if (cambioDeTipo) {
      setRecipientPhone('')
      // Sin esto el campo recién vaciado se marcaría en rojo por un `onBlur`
      // anterior, señalando un error que el usuario no cometió.
      setTouched((t) => ({ ...t, recipient: false }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipientType, userPhone])

  const senderInvalid = touched.sender && !isValidPeruPhone(senderPhone)
  const recipientInvalid = touched.recipient && !isValidPeruPhone(recipientPhone)

  return (
    <View style={styles.content}>
      <View style={styles.header}>
        <Text style={styles.title}>Detalles de la solicitud</Text>
        <TouchableOpacity hitSlop={8} accessibilityLabel="Cerrar" accessibilityRole="button" style={styles.closeButton} onPress={onDone}>
          <Ionicons name="close" size={20} color={Colors.textSecondary} />
        </TouchableOpacity>
      </View>

      <View style={styles.segmented}>
        {DELIVERY_MODES.map((mode) => {
          const isActive = deliveryMode === mode
          return (
            <TouchableOpacity
              accessibilityRole="button"
              key={mode}
              style={[styles.segment, isActive && styles.segmentActive]}
              onPress={() => setDeliveryMode(mode)}
            >
              <View style={styles.segmentContent}>
                <Ionicons
                  name={MODE_ICONS[mode] || 'walk-outline'}
                  size={16}
                  color={isActive ? Colors.black : Colors.textSecondary}
                />
                <Text style={[styles.segmentText, isActive && styles.segmentTextActive]}>
                  {DELIVERY_MODE_LABELS[mode].label}
                </Text>
              </View>
            </TouchableOpacity>
          )
        })}
      </View>

      <Text style={styles.sectionTitle}>Lugar de recogida</Text>
      <View style={styles.inputCard}>
        <Text style={styles.inputCardLabel}>Dirección, edificio</Text>
        <Text style={styles.inputCardText} numberOfLines={1}>{pickupAddress || 'Sin dirección'}</Text>
      </View>
      
      <View style={styles.phoneInputContainer}>
        <View style={styles.flagContainer}>
          <Text style={styles.flagEmoji}>🇵🇪</Text>
          <Ionicons name="caret-down" size={10} color={Colors.textSecondary} style={{ marginLeft: 2 }} />
        </View>
        <View style={styles.phoneContent}>
          <Text style={styles.phoneLabel}>Teléfono del remitente</Text>
          <View style={styles.phoneRow}>
            <Text style={styles.phonePrefix}>+51 </Text>
            <InputComponent
              style={[styles.phoneInput, senderInvalid && styles.inputInvalid]}
              value={senderPhone}
              onChangeText={setSenderPhone}
              onFocus={onInputFocus}
              onBlur={() => setTouched((t) => ({ ...t, sender: true }))}
              placeholder="999 999 999"
              placeholderTextColor={Colors.textDisabled}
              keyboardType="phone-pad"
              maxLength={9}
            />
          </View>
        </View>
        <Ionicons name="person-outline" size={20} color={Colors.textSecondary} style={styles.contactIcon} />
      </View>

      <Text style={styles.sectionTitle}>Lugar de entrega</Text>
      <View style={styles.inputCard}>
        <Text style={styles.inputCardLabel}>Dirección, edificio</Text>
        <Text style={styles.inputCardText} numberOfLines={1}>{deliveryAddress || 'Sin dirección'}</Text>
      </View>

      <View style={[styles.segmented, { marginTop: 8 }]}>
        {RECIPIENT_TYPES.map((type) => {
          const isActive = recipientType === type
          return (
            <TouchableOpacity
              accessibilityRole="button"
              key={type}
              style={[styles.segment, isActive && styles.segmentActive]}
              onPress={() => setRecipientType(type)}
            >
              <View style={styles.segmentContent}>
                <Ionicons
                  name={RECIPIENT_ICONS[type] || 'person-outline'}
                  size={16}
                  color={isActive ? Colors.black : Colors.textSecondary}
                />
                <Text style={[styles.segmentText, isActive && styles.segmentTextActive]}>
                  {RECIPIENT_TYPE_LABELS[type]}
                </Text>
              </View>
            </TouchableOpacity>
          )
        })}
      </View>

      {recipientType === 'OTHER' && (
        <View style={[styles.inputCard, { marginTop: 8 }]}>
          <InputComponent
            style={styles.plainInput}
            value={recipientName}
            onChangeText={setRecipientName}
            onFocus={onInputFocus}
            placeholder="Nombre de quien recibe"
            placeholderTextColor={Colors.textDisabled}
            maxLength={100}
          />
        </View>
      )}

      <View style={[styles.phoneInputContainer, { marginTop: 8 }]}>
        <View style={styles.flagContainer}>
          <Text style={styles.flagEmoji}>🇵🇪</Text>
          <Ionicons name="caret-down" size={10} color={Colors.textSecondary} style={{ marginLeft: 2 }} />
        </View>
        <View style={styles.phoneContent}>
          <Text style={styles.phoneLabel}>
            {recipientType === 'SELF' ? 'Tu teléfono de contacto' : 'Teléfono de quien recibe'}
          </Text>
          <View style={styles.phoneRow}>
            <Text style={styles.phonePrefix}>+51 </Text>
            <InputComponent
              style={[styles.phoneInput, recipientInvalid && styles.inputInvalid]}
              value={recipientPhone}
              onChangeText={setRecipientPhone}
              onFocus={onInputFocus}
              onBlur={() => setTouched((t) => ({ ...t, recipient: true }))}
              placeholder="999 999 999"
              placeholderTextColor={Colors.textDisabled}
              keyboardType="phone-pad"
              maxLength={9}
            />
          </View>
        </View>
        <Ionicons name="person-outline" size={20} color={Colors.textSecondary} style={styles.contactIcon} />
      </View>

      <TouchableOpacity accessibilityRole="button" style={styles.addStopButton}>
        <Ionicons name="add-circle-outline" size={20} color={Colors.textPrimary} />
        <Text style={styles.addStopText}>Añadir paradas</Text>
      </TouchableOpacity>

      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionTitle}>¿Qué hay que entregar?</Text>
        <Ionicons name="information-circle-outline" size={18} color={Colors.textSecondary} style={{ marginTop: 14 }} />
      </View>
      <View style={styles.chipRow}>
        {ERRAND_CATEGORIES.map((category) => {
          const active = itemCategory === category
          return (
            <TouchableOpacity
              accessibilityRole="button"
              key={category}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => setItemCategory(active ? null : category)}
            >
              <Ionicons
                name={CATEGORY_ICONS[category] || 'cube-outline'}
                size={15}
                color={active ? Colors.white : Colors.textPrimary}
              />
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {CATEGORY_LABELS[category].label}
              </Text>
            </TouchableOpacity>
          )
        })}
      </View>

      <View style={styles.notesContainer}>
        <InputComponent
          style={styles.notesInput}
          value={driverNotes}
          onChangeText={setDriverNotes}
          onFocus={onInputFocus}
          placeholder="Comentarios para el repartidor"
          placeholderTextColor={Colors.textDisabled}
          multiline
          maxLength={DRIVER_NOTES_MAX}
        />
        <Text style={styles.notesCounter}>{driverNotes.length} / {DRIVER_NOTES_MAX}</Text>
      </View>

      <View style={styles.footer}>
        <Text style={styles.footerPrice}>desde S/ {fee.toFixed(2)}</Text>
        <TouchableOpacity accessibilityRole="button" style={styles.saveButton} onPress={onDone}>
          <Text style={styles.saveButtonText}>Guardar</Text>
        </TouchableOpacity>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  content: {
    gap: 12,
    paddingBottom: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  title: {
    ...typography.title,
    color: Colors.textPrimary,
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 4,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  segmentContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  segmentActive: {
    backgroundColor: Colors.white,
    shadowColor: Colors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  segmentText: {
    ...typography.bodyBold,
    color: Colors.textSecondary,
  },
  segmentTextActive: {
    color: Colors.black,
  },
  sectionTitle: {
    ...typography.bodyBold,
    marginTop: 14,
    color: Colors.textPrimary,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  inputCard: {
    backgroundColor: Colors.surface,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: radius.md,
    gap: 2,
  },
  inputCardLabel: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  inputCardText: {
    ...typography.body,
    color: Colors.textPrimary,
  },
  phoneInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 8,
    marginTop: 8,
  },
  flagContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 12,
  },
  flagEmoji: {
    fontFamily: 'NunitoSans_400Regular',
    fontSize: 20,
  },
  phoneContent: {
    flex: 1,
  },
  phoneLabel: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  phonePrefix: {
    ...typography.body,
    color: Colors.textPrimary,
  },
  phoneInput: {
    ...typography.body,
    color: Colors.textPrimary,
    flex: 1,
    padding: 0, // Remove default padding
  },
  plainInput: {
    ...typography.body,
    color: Colors.textPrimary,
    padding: 0,
  },
  inputInvalid: {
    color: Colors.errorText,
  },
  contactIcon: {
    paddingLeft: 12,
    borderLeftWidth: 1,
    borderLeftColor: Colors.border,
  },
  addStopButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
    paddingVertical: 14,
    borderRadius: radius.md,
    gap: 8,
    marginTop: 8,
  },
  addStopText: {
    ...typography.body,
    color: Colors.textPrimary,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.surface,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipActive: {
    backgroundColor: Colors.primary,
  },
  chipText: {
    ...typography.caption,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  chipTextActive: {
    color: Colors.white,
  },
  notesContainer: {
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    padding: 16,
    marginTop: 12,
  },
  notesInput: {
    ...typography.body,
    color: Colors.textPrimary,
    minHeight: 60,
    textAlignVertical: 'top',
  },
  notesCounter: {
    ...typography.small,
    color: Colors.textDisabled,
    textAlign: 'right',
    marginTop: 8,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 24,
  },
  footerPrice: {
    ...typography.title,
    color: Colors.textPrimary,
  },
  saveButton: {
    backgroundColor: Colors.primary,
    paddingHorizontal: 32,
    paddingVertical: 14,
    borderRadius: radius.lg,
  },
  saveButtonText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
})
