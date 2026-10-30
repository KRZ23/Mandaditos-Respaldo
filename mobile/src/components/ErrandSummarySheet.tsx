import React, { useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  type TextInputProps,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useErrandDraftStore } from '../store/errandDraftStore'
import { TermsModal } from './TermsModal'
import { Colors } from '../theme/colors'
import { clay, typography, radius } from '../theme/claymorphism'

interface ErrandSummarySheetProps {
  pickupAddress: string
  deliveryAddress: string
  onOpenDetails: () => void
  onOpenPrice: () => void
  onSearchDriver: () => void
  busy: boolean
  isLoading: boolean
  /** `BottomSheetTextInput` cuando la hoja vive dentro del bottom-sheet. */
  InputComponent?: React.ComponentType<TextInputProps>
  onInputFocus?: () => void
}

export const ErrandSummarySheet = ({
  pickupAddress,
  deliveryAddress,
  onOpenDetails,
  onOpenPrice,
  onSearchDriver,
  busy,
  isLoading,
  InputComponent = TextInput,
  onInputFocus,
}: ErrandSummarySheetProps) => {
  // Qué hay que recoger. Es el único dato del mandado que NO se puede deducir
  // del mapa, y sin él el repartidor no sabe qué va a buscar.
  //
  // Vivía en la hoja de detalles que el rediseño retiró: el campo desapareció
  // de la pantalla pero `createOrder` seguía leyendo `draft.description`, así
  // que pedir un mandado era imposible.
  const description = useErrandDraftStore((s) => s.description)
  const setDescription = useErrandDraftStore((s) => s.setDescription)
  const [clausulaVisible, setClausulaVisible] = useState(false)

  return (
    <View style={styles.content}>
      <Text style={styles.title}>Entrega con repartidor</Text>

      <View style={styles.descriptionBox}>
        <Ionicons name="cube-outline" size={20} color={Colors.mapStore} />
        <InputComponent
          style={styles.descriptionInput}
          value={description}
          onChangeText={setDescription}
          onFocus={onInputFocus}
          placeholder="¿Qué recogemos? Ej: sobre con documentos"
          placeholderTextColor={Colors.textDisabled}
          multiline
          maxLength={200}
        />
      </View>

      <View style={styles.locationsContainer}>
        <View style={styles.locationRow}>
          <View style={styles.iconContainer}>
            <Ionicons name="ellipse-outline" size={20} color={Colors.mapStore} style={{ fontWeight: 'bold' }} />
            <View style={[styles.innerDot, { backgroundColor: Colors.mapStore }]} />
          </View>
          <Text style={styles.addressText} numberOfLines={1}>{pickupAddress || 'Sin dirección'}</Text>
        </View>

        <View style={styles.locationDivider} />

        <View style={styles.locationRow}>
          <View style={styles.iconContainer}>
            <Ionicons name="ellipse-outline" size={20} color={Colors.mapDelivery} style={{ fontWeight: 'bold' }} />
            <View style={[styles.innerDot, { backgroundColor: Colors.mapDelivery }]} />
          </View>
          <Text style={styles.addressText} numberOfLines={1}>{deliveryAddress || 'Sin dirección'}</Text>
          <Ionicons name="add" size={24} color={Colors.textSecondary} />
        </View>

        <TouchableOpacity accessibilityRole="button" style={styles.actionRow} onPress={onOpenDetails}>
          <Ionicons name="options-outline" size={20} color={Colors.textSecondary} />
          <Text style={styles.actionText}>Detalles de la solicitud</Text>
          <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
        </TouchableOpacity>

        <TouchableOpacity accessibilityRole="button" style={styles.actionRow} onPress={onOpenPrice}>
          <Ionicons name="cash-outline" size={20} color={Colors.textSecondary} />
          <Text style={styles.actionText}>Ofrece tu precio</Text>
          <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
        </TouchableOpacity>
      </View>

      {/*
        Ciclo 77: la cláusula 5 se ve antes de pedir, no recién al cancelar.
        Reemplaza el banner promocional que ocupaba este lugar.
      */}
      <TouchableOpacity
        style={styles.bannerRow}
        onPress={() => setClausulaVisible(true)}
        accessibilityRole="link"
        accessibilityHint="Abre la cláusula 5 de los términos"
      >
        <Ionicons name="alert-circle-outline" size={24} color={Colors.primary} />
        <Text style={styles.bannerText}>
          Cancelar es gratis hasta que el repartidor recoge tu encargo. Después, la tarifa se cobra
          y el encargo queda para él.{' '}
          <Text style={styles.bannerLink}>Ver cláusula 5</Text>
        </Text>
      </TouchableOpacity>
      <TermsModal visible={clausulaVisible} onClose={() => setClausulaVisible(false)} irACancelacion />

      <TouchableOpacity accessibilityRole="button"
        style={[styles.button, busy && styles.buttonDisabled]}
        onPress={onSearchDriver}
        disabled={busy}
      >
        {busy ? (
          <ActivityIndicator size="small" color="#000000" />
        ) : (
          <Text style={styles.buttonText}>
            {isLoading ? 'Creando...' : 'Buscar un repartidor'}
          </Text>
        )}
      </TouchableOpacity>
    </View>
  )
}

const styles = StyleSheet.create({
  content: {
    gap: 16,
    paddingBottom: 24,
  },
  title: {
    ...typography.title,
    color: Colors.textPrimary,
  },
  descriptionBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  descriptionInput: {
    ...typography.body,
    color: Colors.textPrimary,
    flex: 1,
    // `multiline` en Android arranca con una sola línea y crece; el mínimo
    // evita que el campo se vea como un renglón suelto al lado del icono.
    minHeight: 24,
    padding: 0,
  },
  locationsContainer: {
    gap: 8,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  iconContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 24,
    height: 24,
  },
  innerDot: {
    position: 'absolute',
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  addressText: {
    ...typography.body,
    color: Colors.textPrimary,
    flex: 1,
  },
  locationDivider: {
    position: 'absolute',
    left: 11,
    top: 36,
    bottom: 124,
    width: 2,
    backgroundColor: Colors.border,
    zIndex: -1,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.surface,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: radius.md,
    marginTop: 4,
  },
  actionText: {
    ...typography.body,
    color: Colors.textPrimary,
    flex: 1,
  },
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.chipBg,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  bannerLink: {
    color: Colors.primaryText,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  bannerText: {
    ...typography.small,
    color: Colors.textPrimary,
    flex: 1,
  },
  button: {
    ...clay.buttonPrimary,
    backgroundColor: Colors.primary,
    marginTop: 8,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
})
