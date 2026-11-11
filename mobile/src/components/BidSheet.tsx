import React from 'react'
import {
  View,
  Text,
  Pressable,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { typography, radius, clayShadow, clayPrimaryShadow } from '../theme/claymorphism'
import { formatCurrency, formatDistance } from '../utils'
import { BID_STEP, BID_MAX_MULTIPLIER, BID_TTL_SECONDS } from '../config/bids'
import { MIN_FEE } from '../store/errandDraftStore'
import type { Order } from '../types'
import { HojaModal } from './HojaModal'

interface BidSheetProps {
  /** Mandado sobre el que se va a ofertar. `null` cierra la hoja. */
  order: Order | null
  /** Metros hasta el recojo y del recorrido: es lo que decide si el precio sale. */
  toPickup?: number
  trip?: number
  onClose: () => void
  onSubmit: (amount: number) => void
  busy?: boolean
  /** Rechazo del servidor, tal como lo explicó. Se muestra dentro de la hoja. */
  error?: string | null
}

/**
 * Proponer un precio por un mandado (ciclo 27).
 *
 * Hoja propia, como `OrderActionsSheet`: un `Alert` del sistema no puede tener
 * un stepper, y el teclado numérico obligaría a escribir donde alcanza con
 * tocar dos veces.
 *
 * El texto de abajo no es decorativo. Sin él, el repartidor que oferta y no
 * recibe respuesta no tiene forma de saber si el sistema falló o si
 * simplemente no lo eligieron.
 */
export const BidSheet = ({
  order: orderProp,
  toPickup,
  trip,
  onClose,
  onSubmit,
  busy = false,
  error,
}: BidSheetProps) => {
  const insets = useSafeAreaInsets()
  // El último pedido mostrado sigue en pantalla mientras la hoja sale: sin
  // esto se desmontaba de golpe y la sombra desaparecía sin animación.
  const [ultimo, setUltimo] = React.useState(orderProp)
  React.useEffect(() => {
    if (orderProp) setUltimo(orderProp)
  }, [orderProp])
  const order = orderProp ?? ultimo
  const published = order?.deliveryFee ?? MIN_FEE
  const [amount, setAmount] = React.useState(published)

  // Al abrirse para otro mandado arranca en la tarifa publicada: es la oferta
  // más probable y deja el stepper a un toque de las demás.
  React.useEffect(() => {
    if (order) setAmount(order.deliveryFee)
  }, [order])

  if (!order) return null

  const max = Math.max(MIN_FEE, published * BID_MAX_MULTIPLIER)
  const step = (delta: number) =>
    setAmount((current) => Math.min(max, Math.max(MIN_FEE, Math.round((current + delta) * 2) / 2)))

  const quickOptions = [published, published + 1, published + 2].filter((value) => value <= max)

  return (
    <HojaModal visible={orderProp != null} onRequestClose={onClose} statusBarTranslucent>
      <Pressable accessible={false} style={styles.backdrop} onPress={onClose}>
        <Pressable accessible={false} style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]} onPress={() => {}}>
          <View style={styles.handle} />

          <Text style={styles.errand} numberOfLines={1}>{order.itemDescription}</Text>

          {/* Poner precio sin saber cuánto hay que moverse es adivinar. Va acá
              arriba, no solo en la tarjeta de atrás, porque este es el momento
              en que se decide el número. */}
          {(toPickup !== undefined || trip !== undefined) && (
            <View style={styles.distanceRow}>
              {toPickup !== undefined && (
                <View style={styles.distanceChip}>
                  <Ionicons name="navigate-outline" size={13} color={Colors.warning} />
                  <Text style={styles.distanceChipText}>
                    a {formatDistance(toPickup)} del recojo
                  </Text>
                </View>
              )}
              {trip !== undefined && (
                <View style={styles.distanceChip}>
                  <Ionicons name="git-commit-outline" size={13} color={Colors.textSecondary} />
                  <Text style={styles.distanceChipText}>
                    {formatDistance(trip)} de recorrido
                  </Text>
                </View>
              )}
            </View>
          )}

          <Text style={styles.label}>Tu oferta</Text>

          <View style={styles.stepperRow}>
            <TouchableOpacity accessibilityLabel="Bajar la oferta" accessibilityRole="button"
              style={[styles.stepButton, amount <= MIN_FEE && styles.stepButtonDisabled]}
              onPress={() => step(-BID_STEP)}
              disabled={amount <= MIN_FEE}
            >
              <Ionicons name="remove" size={24} color={Colors.textPrimary} />
            </TouchableOpacity>

            <Text style={styles.amount}>{formatCurrency(amount)}</Text>

            <TouchableOpacity accessibilityLabel="Subir la oferta" accessibilityRole="button"
              style={[styles.stepButton, amount >= max && styles.stepButtonDisabled]}
              onPress={() => step(BID_STEP)}
              disabled={amount >= max}
            >
              <Ionicons name="add" size={24} color={Colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <View style={styles.chipRow}>
            {quickOptions.map((value) => (
              <TouchableOpacity accessibilityRole="button"
                key={value}
                style={[styles.chip, amount === value && styles.chipActive]}
                onPress={() => setAmount(value)}
              >
                <Text style={[styles.chipText, amount === value && styles.chipTextActive]}>
                  {value === published ? `Pide ${formatCurrency(value)}` : formatCurrency(value)}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.hint}>
            El cliente compara las ofertas y elige. La tuya vence en{' '}
            {Math.round(BID_TTL_SECONDS / 60)} minutos.
          </Text>

          {error ? (
            <View style={styles.errorCard}>
              <Ionicons name="alert-circle" size={18} color={Colors.error} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <TouchableOpacity accessibilityRole="button"
            style={styles.submit}
            onPress={() => onSubmit(amount)}
            disabled={busy}
          >
            {busy ? (
              <ActivityIndicator size="small" color={Colors.white} />
            ) : (
              <Ionicons name="paper-plane" size={18} color={Colors.white} />
            )}
            <Text style={styles.submitText}>Enviar oferta</Text>
          </TouchableOpacity>

          <TouchableOpacity accessibilityRole="button" style={styles.cancel} onPress={onClose} disabled={busy}>
            <Text style={styles.cancelText}>Cancelar</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </HojaModal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 12,
    ...clayShadow,
  },
  handle: {
    alignSelf: 'center',
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: Colors.border,
    marginBottom: 4,
  },
  errand: {
    ...typography.bodyBold,
    textAlign: 'center',
  },
  label: {
    ...typography.caption,
    textAlign: 'center',
  },
  distanceRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  distanceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.sm,
    backgroundColor: Colors.background,
  },
  distanceChipText: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
  },
  stepButton: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.background,
    ...clayShadow,
  },
  stepButtonDisabled: {
    opacity: 0.4,
  },
  amount: {
    ...typography.metric,
    fontSize: 34,
    color: Colors.primaryText,
  },
  chipRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
  },
  chipActive: {
    backgroundColor: Colors.primary + '22',
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  chipText: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  chipTextActive: {
    color: Colors.primaryText,
  },
  hint: {
    ...typography.small,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  errorCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: Colors.error + '15',
    borderRadius: radius.lg,
    padding: 12,
  },
  errorText: {
    ...typography.caption,
    color: Colors.textPrimary,
    flex: 1,
  },
  submit: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.primary,
    paddingVertical: 14,
    borderRadius: radius.lg,
    ...clayPrimaryShadow,
  },
  submitText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
  cancel: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  cancelText: {
    ...typography.body,
    color: Colors.textSecondary,
  },
})
