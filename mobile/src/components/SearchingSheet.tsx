import React from 'react'
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { BidRow } from './BidRow'
import { Colors } from '../theme/colors'
import { typography, radius } from '../theme/claymorphism'
import { formatCurrency } from '../utils'
import { MIN_FEE } from '../store/errandDraftStore'

/** Ajustes rápidos de la tarifa mientras se espera, como en la hoja de precio. */
const FEE_UP_STEPS = [2, 3, 5] as const
const FEE_DOWN_STEP = 0.5

/** Suma y redondea a medio sol, sin bajar nunca del mínimo. */
function ajustar(fee: number, delta: number): number {
  return Math.max(MIN_FEE, Math.round((fee + delta) * 2) / 2)
}
import type { FeeSuggestion } from '../services/orderService'
import type { Bid } from '../services'

interface SearchingSheetProps {
  fee: number
  pickupAddress: string
  deliveryAddress: string
  /** Segundos desde que se creó el mandado. */
  elapsedSeconds: number
  /** Repartidores dentro del radio. Conteo real, no estimado. */
  nearbyCount: number
  /** Recomendación del servidor; `null` mientras no haya respuesta todavía. */
  suggestion: FeeSuggestion | null
  /** Sube la tarifa sin salir de la espera; el cambio va en vivo a los repartidores. */
  onRaiseFee: (fee: number) => void
  onCancel: () => void
  busy?: boolean
  /** Ofertas recibidas (ciclo 27), precio ascendente. Vacío = espera de siempre. */
  bids?: Bid[]
  onChooseBid?: (bidId: string) => void
  /** Rechazo del servidor al elegir. Franja dentro de la hoja, no `Alert`. */
  chooseError?: string | null
  onDismissChooseError?: () => void
}

function formatElapsed(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}

/**
 * Espera en el mapa mientras un repartidor toma el mandado.
 *
 * Antes de esto, crear el pedido saltaba a Mis Mandados: el usuario perdía de
 * vista el mapa justo en el momento en que más quiere mirarlo. Acá se queda
 * viendo su punto de recojo con las ondas, con la tarifa a mano por si nadie
 * pica.
 */
interface Advice {
  text: string
  /** Tarifa a la que invita a subir, si corresponde. */
  raiseTo: number | null
}

/**
 * Traduce la recomendación del servidor a lo que ve el usuario.
 *
 * Dos reglas que no hay que romper:
 *
 *   · Sin repartidores cerca NO se ofrece subir. Subir el precio no hace
 *     aparecer gente, y empujar una subida que no va a cambiar el resultado es
 *     venderle humo a alguien que está esperando.
 *   · Solo se dice que alguien "lo está viendo" cuando de verdad hay gente
 *     cerca a la que se le notificó. Si eso cambia, este texto cambia con ello.
 */
function describeSuggestion(
  suggestion: FeeSuggestion | null,
  nearbyCount: number,
  fee: number,
): Advice {
  if (!suggestion) {
    return { text: 'Avisamos a los repartidores cerca del punto de recojo', raiseTo: null }
  }

  switch (suggestion.reason) {
    case 'no_drivers':
      return { text: 'No hay repartidores cerca en este momento', raiseTo: null }
    case 'below_average':
      return {
        text: suggestion.acceptedAverage
          ? `Los mandados de esta zona se toman en promedio por ${formatCurrency(suggestion.acceptedAverage)}`
          : 'Una tarifa más alta se toma antes',
        raiseTo: suggestion.suggested,
      }
    case 'waiting_too_long':
      return { text: 'Está tardando. Subir la tarifa suele acelerarlo', raiseTo: suggestion.suggested }
    case 'ok':
    default:
      return {
        text:
          nearbyCount > 0
            ? `${nearbyCount} ${nearbyCount === 1 ? 'repartidor' : 'repartidores'} cerca ya lo ${nearbyCount === 1 ? 'está viendo' : 'están viendo'}`
            : 'Avisamos a los repartidores cerca del punto de recojo',
        raiseTo: null,
      }
  }
}

export const SearchingSheet = ({
  fee,
  pickupAddress,
  deliveryAddress,
  elapsedSeconds,
  nearbyCount,
  suggestion,
  onRaiseFee,
  onCancel,
  busy = false,
  bids = [],
  onChooseBid,
  chooseError,
  onDismissChooseError,
}: SearchingSheetProps) => {
  // El mensaje sale de datos reales —cuánta gente hay cerca y a qué precio se
  // toman los mandados en la zona—, no de un cronómetro. Mientras el servidor
  // no responda se dice lo único que se sabe con certeza.
  const advice = describeSuggestion(suggestion, nearbyCount, fee)
  const hasBids = bids.length > 0 && !!onChooseBid

  return (
    <View style={styles.content}>
      <View style={styles.headerRow}>
        <ActivityIndicator size="small" color={Colors.primary} />
        <Text style={styles.title}>
          {hasBids
            ? `${bids.length} ${bids.length === 1 ? 'oferta' : 'ofertas'}`
            : 'Buscando repartidor'}
        </Text>
        <Text style={styles.timer}>{formatElapsed(elapsedSeconds)}</Text>
      </View>

      {/* Con ofertas en pantalla, la sugerencia de tarifa sobra: compite con la
          información de verdad, que son los precios concretos de abajo. */}
      {hasBids ? (
        <>
          <Text style={styles.hint}>Elige con quién quieres hacer tu mandado</Text>

          {chooseError ? (
            <TouchableOpacity accessibilityRole="button" style={styles.errorCard} onPress={onDismissChooseError}>
              <Ionicons name="alert-circle" size={18} color={Colors.error} />
              <Text style={styles.errorText}>{chooseError}</Text>
            </TouchableOpacity>
          ) : null}

          <View style={styles.bidList}>
            {bids.map((bid) => (
              <BidRow key={bid.id} bid={bid} onChoose={onChooseBid!} busy={busy} />
            ))}
          </View>
        </>
      ) : (
        <>
          <Text style={styles.hint}>{advice.text}</Text>

          {advice.raiseTo != null && (
            <TouchableOpacity accessibilityRole="button"
              style={styles.suggestionButton}
              onPress={() => onRaiseFee(advice.raiseTo!)}
              disabled={busy}
            >
              <Ionicons name="trending-up" size={16} color={Colors.surface} />
              <Text style={styles.suggestionText}>Subir a {formatCurrency(advice.raiseTo)}</Text>
            </TouchableOpacity>
          )}
        </>
      )}

      <View style={styles.tripCard}>
        <View style={styles.tripRow}>
          <Ionicons name="cube" size={16} color={Colors.mapStore} />
          <Text style={styles.tripAddress} numberOfLines={1}>{pickupAddress}</Text>
        </View>
        <View style={styles.tripRow}>
          <Ionicons name="home" size={16} color={Colors.mapDelivery} />
          <Text style={styles.tripAddress} numberOfLines={1}>{deliveryAddress}</Text>
        </View>
      </View>

      {/* Cambiar la tarifa solo sirve MIENTRAS nadie ha ofertado. En cuanto
          hay ofertas en pantalla, el precio ya no es el publicado sino el de
          cada repartidor: tocar el propio no cambia ninguna de las que están
          abajo ni acelera nada, y encima confunde sobre cuál es el precio que
          se va a pagar. Con ofertas se muestra el monto, sin los botones. */}
      <View style={styles.feeRow}>
        <View>
          <Text style={styles.feeLabel}>{hasBids ? 'Tu oferta publicada' : 'Tu oferta'}</Text>
          <Text style={styles.feeValue}>{formatCurrency(fee)}</Text>
        </View>
        {hasBids ? <Text style={styles.feeNote}>Elige una oferta de arriba</Text> : null}
      </View>

      {!hasBids && (
        <View style={styles.feeSteps}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Bajar ${formatCurrency(FEE_DOWN_STEP)}`}
            style={[styles.feeStep, (busy || fee <= MIN_FEE) && styles.feeStepDisabled]}
            onPress={() => onRaiseFee(ajustar(fee, -FEE_DOWN_STEP))}
            disabled={busy || fee <= MIN_FEE}
          >
            <Ionicons name="remove" size={16} color={fee <= MIN_FEE ? Colors.textDisabled : Colors.textPrimary} />
            <Text style={[styles.feeStepText, fee <= MIN_FEE && styles.feeStepTextDisabled]}>
              {FEE_DOWN_STEP.toFixed(2)}
            </Text>
          </TouchableOpacity>
          {FEE_UP_STEPS.map((delta) => (
            <TouchableOpacity
              key={delta}
              accessibilityRole="button"
              accessibilityLabel={`Subir ${formatCurrency(delta)}`}
              style={[styles.feeStep, busy && styles.feeStepDisabled]}
              onPress={() => onRaiseFee(ajustar(fee, delta))}
              disabled={busy}
            >
              <Ionicons name="add" size={16} color={Colors.primary} />
              <Text style={styles.feeStepTextUp}>S/ {delta}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      <TouchableOpacity accessibilityRole="button" style={styles.cancelButton} onPress={onCancel} disabled={busy}>
        {busy ? (
          <ActivityIndicator size="small" color={Colors.error} />
        ) : (
          <Ionicons name="close-circle-outline" size={18} color={Colors.error} />
        )}
        <Text style={styles.cancelText}>Cancelar mandado</Text>
      </TouchableOpacity>
    </View>
  )
}

const styles = StyleSheet.create({
  content: {
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    ...typography.title,
    flex: 1,
  },
  timer: {
    ...typography.caption,
    fontVariant: ['tabular-nums'],
    color: Colors.textSecondary,
  },
  hint: {
    ...typography.caption,
  },
  suggestionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: Colors.primary,
  },
  suggestionText: {
    ...typography.bodyBold,
    color: Colors.surface,
  },
  tripCard: {
    backgroundColor: Colors.background,
    borderRadius: 16,
    padding: 12,
    gap: 6,
  },
  tripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tripAddress: {
    ...typography.body,
    flex: 1,
  },
  feeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  feeLabel: {
    ...typography.caption,
  },
  feeValue: {
    ...typography.metric,
    color: Colors.primaryText,
  },
  feeNote: {
    ...typography.small,
    color: Colors.textSecondary,
    maxWidth: 130,
    textAlign: 'right',
  },
  feeSteps: {
    flexDirection: 'row',
    gap: 8,
  },
  feeStep: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  feeStepDisabled: {
    opacity: 0.4,
  },
  feeStepText: {
    ...typography.caption,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.textPrimary,
  },
  feeStepTextDisabled: {
    color: Colors.textDisabled,
  },
  feeStepTextUp: {
    ...typography.caption,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.primaryText,
  },
  cancelButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
  },
  cancelText: {
    ...typography.bodyBold,
    color: Colors.errorText,
  },
  // ── Ofertas (ciclo 27) ──
  bidList: {
    gap: 8,
  },
  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.error + '18',
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorText: {
    ...typography.small,
    color: Colors.textPrimary,
    flex: 1,
  },
})
