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
import { clay, typography, radius, clayShadow, spacing } from '../theme/claymorphism'
import { CATEGORY_LABELS, DELIVERY_MODE_LABELS } from '../config/errandDetails'
import { formatCurrency } from '../utils'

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
  const description = useErrandDraftStore((s) => s.description)
  const setDescription = useErrandDraftStore((s) => s.setDescription)
  const fee = useErrandDraftStore((s) => s.fee)
  const deliveryMode = useErrandDraftStore((s) => s.deliveryMode)
  const itemCategory = useErrandDraftStore((s) => s.itemCategory)
  const [clausulaVisible, setClausulaVisible] = useState(false)

  const modeLabel = deliveryMode === 'A_LA_PUERTA' ? 'A la puerta' : 'Al inmueble'
  const categoryLabel = itemCategory ? CATEGORY_LABELS[itemCategory]?.label : null

  return (
    <View style={styles.content}>
      <Text style={styles.title}>Entrega con repartidor</Text>

      {/* Qué recogemos */}
      <View style={styles.descriptionBox}>
        <View style={styles.descIconWrap}>
          <Ionicons name="cube" size={18} color={Colors.mapStore} />
        </View>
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

      {/* Recorrido */}
      <View style={styles.routeCard}>
        <View style={styles.locationRow}>
          <View style={styles.iconContainer}>
            <View style={[styles.outerRing, { borderColor: Colors.mapStore }]}>
              <View style={[styles.innerDot, { backgroundColor: Colors.mapStore }]} />
            </View>
          </View>
          <View style={styles.addressTextWrap}>
            <Text style={styles.addressLabel}>Punto de recojo</Text>
            <Text style={styles.addressText} numberOfLines={1}>
              {pickupAddress || 'Sin dirección'}
            </Text>
          </View>
        </View>

        <View style={styles.connectorWrap}>
          <View style={styles.connectorLine} />
        </View>

        <View style={styles.locationRow}>
          <View style={styles.iconContainer}>
            <View style={[styles.outerRing, { borderColor: Colors.mapDelivery }]}>
              <View style={[styles.innerDot, { backgroundColor: Colors.mapDelivery }]} />
            </View>
          </View>
          <View style={styles.addressTextWrap}>
            <Text style={styles.addressLabel}>Punto de entrega</Text>
            <Text style={styles.addressText} numberOfLines={1}>
              {deliveryAddress || 'Sin dirección'}
            </Text>
          </View>
        </View>
      </View>

      {/* Opciones configuradas */}
      <View style={styles.actionsContainer}>
        <TouchableOpacity
          accessibilityRole="button"
          style={styles.actionRow}
          onPress={onOpenDetails}
          activeOpacity={0.7}
        >
          <View style={[styles.actionIconWrap, { backgroundColor: Colors.infoBg }]}>
            <Ionicons name="options-outline" size={18} color={Colors.infoText} />
          </View>
          <View style={styles.actionMain}>
            <Text style={styles.actionText}>Detalles de la solicitud</Text>
            <Text style={styles.actionSubtext}>
              {modeLabel}
              {categoryLabel ? ` · ${categoryLabel}` : ''}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={Colors.textDisabled} />
        </TouchableOpacity>

        <TouchableOpacity
          accessibilityRole="button"
          style={styles.actionRow}
          onPress={onOpenPrice}
          activeOpacity={0.7}
        >
          <View style={[styles.actionIconWrap, { backgroundColor: Colors.successBg }]}>
            <Ionicons name="cash-outline" size={18} color={Colors.successText} />
          </View>
          <View style={styles.actionMain}>
            <Text style={styles.actionText}>Ofrece tu precio</Text>
            <Text style={styles.actionSubtext}>Tu tarifa propuesta</Text>
          </View>
          <View style={styles.pricePill}>
            <Text style={styles.pricePillText}>{formatCurrency(fee)}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={Colors.textDisabled} />
        </TouchableOpacity>
      </View>

      {/* Cláusula 5 */}
      <TouchableOpacity
        style={styles.bannerRow}
        onPress={() => setClausulaVisible(true)}
        accessibilityRole="link"
        accessibilityHint="Abre la cláusula 5 de los términos"
        activeOpacity={0.8}
      >
        <Ionicons name="shield-checkmark-outline" size={20} color={Colors.primary} />
        <Text style={styles.bannerText}>
          Cancelar es gratis hasta que el repartidor recoge tu encargo. Después, la tarifa se cobra y el encargo queda para él.{' '}
          <Text style={styles.bannerLink}>Ver cláusula 5</Text>
        </Text>
      </TouchableOpacity>
      <TermsModal visible={clausulaVisible} onClose={() => setClausulaVisible(false)} irACancelacion />

      {/* Botón principal */}
      <TouchableOpacity
        accessibilityRole="button"
        style={[styles.button, busy && styles.buttonDisabled]}
        onPress={onSearchDriver}
        disabled={busy}
        activeOpacity={0.85}
      >
        {busy ? (
          <ActivityIndicator size="small" color={Colors.white} />
        ) : (
          <View style={styles.buttonContent}>
            <Ionicons name="search" size={18} color={Colors.white} />
            <Text style={styles.buttonText}>
              {isLoading ? 'Creando mandado...' : 'Buscar un repartidor'}
            </Text>
          </View>
        )}
      </TouchableOpacity>
    </View>
  )
}

const styles = StyleSheet.create({
  content: {
    gap: 12,
    paddingBottom: 24,
  },
  title: {
    ...typography.title,
    color: Colors.textPrimary,
    fontSize: 20,
  },
  descriptionBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    ...clayShadow,
  },
  descIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  descriptionInput: {
    ...typography.body,
    color: Colors.textPrimary,
    flex: 1,
    minHeight: 34,
    padding: 0,
    fontSize: 14,
  },
  routeCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    ...clayShadow,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 24,
    height: 24,
  },
  outerRing: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.white,
  },
  innerDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  addressTextWrap: {
    flex: 1,
  },
  addressLabel: {
    ...typography.small,
    fontSize: 11,
    color: Colors.textDisabled,
    fontFamily: 'NunitoSans_600SemiBold',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  addressText: {
    ...typography.bodyBold,
    fontSize: 14,
    color: Colors.textPrimary,
  },
  connectorWrap: {
    height: 18,
    marginLeft: 11,
    justifyContent: 'center',
  },
  connectorLine: {
    width: 2,
    height: '100%',
    backgroundColor: Colors.border,
    borderRadius: 1,
  },
  actionsContainer: {
    gap: 8,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    ...clayShadow,
  },
  actionIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionMain: {
    flex: 1,
  },
  actionText: {
    ...typography.bodyBold,
    fontSize: 14,
    color: Colors.textPrimary,
  },
  actionSubtext: {
    ...typography.small,
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  pricePill: {
    backgroundColor: Colors.successBg,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: Colors.successBorder,
  },
  pricePillText: {
    ...typography.caption,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.successText,
    fontSize: 12,
  },
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.chipBg,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
  },
  bannerLink: {
    color: Colors.primaryText,
    fontFamily: 'NunitoSans_700Bold',
    textDecorationLine: 'underline',
  },
  bannerText: {
    ...typography.small,
    fontSize: 12,
    color: Colors.textPrimary,
    flex: 1,
    lineHeight: 16,
  },
  button: {
    ...clay.buttonPrimary,
    backgroundColor: Colors.primary,
    marginTop: 4,
    paddingVertical: 14,
    borderRadius: radius.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    ...typography.bodyBold,
    color: Colors.white,
    fontSize: 15,
  },
})
