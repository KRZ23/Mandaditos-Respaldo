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
import { typography, radius } from '../theme/claymorphism'
import { formatCurrency } from '../utils'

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


  /** Campo de teléfono con el +51 delante. */
  const campoTelefono = (
    etiqueta: string,
    valor: string,
    cambiar: (v: string) => void,
    invalido: boolean,
    alSalir: () => void,
  ) => (
    <View style={[styles.phoneInputContainer, invalido && styles.phoneInvalid]}>
      <Ionicons name="call-outline" size={18} color={invalido ? Colors.errorText : Colors.textSecondary} />
      <View style={styles.phoneContent}>
        <Text style={[styles.phoneLabel, invalido && { color: Colors.errorText }]}>{etiqueta}</Text>
        <View style={styles.phoneRow}>
          <Text style={styles.phonePrefix}>🇵🇪 +51 </Text>
          <InputComponent
            style={[styles.phoneInput, invalido && styles.inputInvalid]}
            value={valor}
            onChangeText={cambiar}
            onFocus={onInputFocus}
            onBlur={alSalir}
            placeholder="999 999 999"
            placeholderTextColor={Colors.textDisabled}
            keyboardType="phone-pad"
            maxLength={9}
          />
        </View>
      </View>
    </View>
  )

  return (
    <View style={styles.content}>
      <View style={styles.header}>
        <View style={styles.headerTexto}>
          <Text style={styles.title}>Detalles de la entrega</Text>
          <Text style={styles.subtitle}>Ayudan al repartidor a decidir. Nada cambia el precio.</Text>
        </View>
        <TouchableOpacity hitSlop={8} accessibilityLabel="Cerrar" accessibilityRole="button" style={styles.closeButton} onPress={onDone}>
          <Ionicons name="close" size={20} color={Colors.textSecondary} />
        </TouchableOpacity>
      </View>

      <Text style={styles.sectionTitle}>¿Hasta dónde lo lleva?</Text>
      <View style={styles.segmented}>
        {DELIVERY_MODES.map((mode) => {
          const isActive = deliveryMode === mode
          return (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
              key={mode}
              style={[styles.segment, isActive && styles.segmentActive]}
              onPress={() => setDeliveryMode(mode)}
            >
              <View style={styles.segmentContent}>
                <Ionicons
                  name={MODE_ICONS[mode] || 'walk-outline'}
                  size={16}
                  color={isActive ? Colors.primary : Colors.textSecondary}
                />
                <Text style={[styles.segmentText, isActive && styles.segmentTextActive]}>
                  {DELIVERY_MODE_LABELS[mode].label}
                </Text>
              </View>
            </TouchableOpacity>
          )
        })}
      </View>

      {/* Recojo (A), en el naranja de marca, como el paquete del mapa */}
      <View style={[styles.bloque, styles.bloqueRecojo]}>
        <View style={styles.bloqueCabecera}>
          <View style={[styles.punto, { backgroundColor: Colors.primary }]}>
            <Ionicons name="cube" size={14} color={Colors.white} />
          </View>
          <View style={styles.flex}>
            <Text style={[styles.bloqueEtiqueta, { color: Colors.primaryText }]}>Recojo</Text>
            <Text style={styles.bloqueDireccion} numberOfLines={2}>
              {pickupAddress || 'Sin dirección'}
            </Text>
          </View>
        </View>
        {campoTelefono('Teléfono de quien entrega', senderPhone, setSenderPhone, senderInvalid, () =>
          setTouched((t) => ({ ...t, sender: true })),
        )}
      </View>

      {/* Entrega (B), en el teal de la bandera */}
      <View style={[styles.bloque, styles.bloqueEntrega]}>
        <View style={styles.bloqueCabecera}>
          <View style={[styles.punto, { backgroundColor: Colors.success }]}>
            <Ionicons name="flag" size={14} color={Colors.white} />
          </View>
          <View style={styles.flex}>
            <Text style={[styles.bloqueEtiqueta, { color: Colors.successText }]}>Entrega</Text>
            <Text style={styles.bloqueDireccion} numberOfLines={2}>
              {deliveryAddress || 'Sin dirección'}
            </Text>
          </View>
        </View>

        <View style={[styles.segmented, styles.segmentedEntrega]}>
          {RECIPIENT_TYPES.map((type) => {
            const isActive = recipientType === type
            return (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityState={{ selected: isActive }}
                key={type}
                style={[styles.segment, isActive && styles.segmentActive]}
                onPress={() => setRecipientType(type)}
              >
                <View style={styles.segmentContent}>
                  <Ionicons
                    name={RECIPIENT_ICONS[type] || 'person-outline'}
                    size={16}
                    color={isActive ? Colors.success : Colors.textSecondary}
                  />
                  <Text style={[styles.segmentText, isActive && { color: Colors.successText }]}>
                    {RECIPIENT_TYPE_LABELS[type]}
                  </Text>
                </View>
              </TouchableOpacity>
            )
          })}
        </View>

        {recipientType === 'OTHER' && (
          <View style={styles.phoneInputContainer}>
            <Ionicons name="person-outline" size={18} color={Colors.textSecondary} />
            <InputComponent
              style={[styles.plainInput, styles.flex]}
              value={recipientName}
              onChangeText={setRecipientName}
              onFocus={onInputFocus}
              placeholder="Nombre de quien recibe"
              placeholderTextColor={Colors.textDisabled}
              maxLength={100}
            />
          </View>
        )}

        {campoTelefono(
          recipientType === 'SELF' ? 'Tu teléfono de contacto' : 'Teléfono de quien recibe',
          recipientPhone,
          setRecipientPhone,
          recipientInvalid,
          () => setTouched((t) => ({ ...t, recipient: true })),
        )}
      </View>

      <Text style={styles.sectionTitle}>¿Qué hay que entregar?</Text>
      <View style={styles.chipRow}>
        {ERRAND_CATEGORIES.map((category) => {
          const active = itemCategory === category
          return (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              key={category}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => setItemCategory(active ? null : category)}
            >
              <Ionicons
                name={CATEGORY_ICONS[category] || 'cube-outline'}
                size={15}
                color={active ? Colors.white : Colors.primary}
              />
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {CATEGORY_LABELS[category].label}
              </Text>
            </TouchableOpacity>
          )
        })}
      </View>

      <Text style={styles.sectionTitle}>Nota para el repartidor</Text>
      <View style={styles.notesContainer}>
        <InputComponent
          style={styles.notesInput}
          value={driverNotes}
          onChangeText={setDriverNotes}
          onFocus={onInputFocus}
          placeholder="Ej.: tocar el timbre dos veces, preguntar por Rosa…"
          placeholderTextColor={Colors.textDisabled}
          multiline
          maxLength={DRIVER_NOTES_MAX}
        />
        <Text style={styles.notesCounter}>{driverNotes.length} / {DRIVER_NOTES_MAX}</Text>
      </View>

      <View style={styles.footer}>
        <View>
          <Text style={styles.footerEtiqueta}>Tu oferta</Text>
          <Text style={styles.footerPrice}>{formatCurrency(fee)}</Text>
        </View>
        <TouchableOpacity accessibilityRole="button" style={styles.saveButton} onPress={onDone}>
          <Text style={styles.saveButtonText}>Guardar</Text>
        </TouchableOpacity>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  content: {
    gap: 10,
    paddingBottom: 24,
  },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerTexto: { flex: 1, gap: 2 },
  title: {
    ...typography.title,
    color: Colors.textPrimary,
  },
  subtitle: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    ...typography.bodyBold,
    marginTop: 8,
    color: Colors.textPrimary,
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: Colors.chipBg,
    borderRadius: radius.lg,
    padding: 4,
  },
  segmentedEntrega: {
    backgroundColor: Colors.white,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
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
    ...typography.caption,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.textSecondary,
  },
  segmentTextActive: {
    color: Colors.primaryText,
  },
  bloque: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 12,
    gap: 10,
    marginTop: 6,
  },
  bloqueRecojo: {
    backgroundColor: Colors.chipBg,
    borderColor: Colors.primaryBorder,
  },
  bloqueEntrega: {
    backgroundColor: Colors.successBg,
    borderColor: Colors.successBorder,
  },
  bloqueCabecera: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  punto: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bloqueEtiqueta: {
    ...typography.small,
    fontFamily: 'NunitoSans_800ExtraBold',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  bloqueDireccion: {
    ...typography.caption,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.textPrimary,
  },
  phoneInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.white,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 48,
  },
  phoneInvalid: {
    borderColor: Colors.errorBorder,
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
    padding: 0,
  },
  plainInput: {
    ...typography.body,
    color: Colors.textPrimary,
    padding: 0,
  },
  inputInvalid: {
    color: Colors.errorText,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.chipBg,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    borderRadius: radius.full,
    paddingHorizontal: 14,
    minHeight: 38,
  },
  chipActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  chipText: {
    ...typography.caption,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.textPrimary,
  },
  chipTextActive: {
    color: Colors.white,
  },
  notesContainer: {
    backgroundColor: Colors.background,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.borderWarm,
    padding: 14,
  },
  notesInput: {
    ...typography.body,
    color: Colors.textPrimary,
    minHeight: 60,
    textAlignVertical: 'top',
    padding: 0,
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
    marginTop: 16,
  },
  footerEtiqueta: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  footerPrice: {
    ...typography.title,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textPrimary,
  },
  saveButton: {
    backgroundColor: Colors.primary,
    paddingHorizontal: 32,
    minHeight: 48,
    justifyContent: 'center',
    borderRadius: radius.lg,
  },
  saveButtonText: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.white,
  },
})
