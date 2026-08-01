import React from 'react'
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { typography, clayShadow, radius } from '../theme/claymorphism'
import { formatCurrency } from '../utils'
import { MIN_FEE, FEE_STEP } from '../store/errandDraftStore'
import type { FeeSuggestion } from '../services/orderService'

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
}: SearchingSheetProps) => {
  // El mensaje sale de datos reales —cuánta gente hay cerca y a qué precio se
  // toman los mandados en la zona—, no de un cronómetro. Mientras el servidor
  // no responda se dice lo único que se sabe con certeza.
  const advice = describeSuggestion(suggestion, nearbyCount, fee)

  return (
    <View style={styles.content}>
      <View style={styles.headerRow}>
        <ActivityIndicator size="small" color={Colors.primary} />
        <Text style={styles.title}>Buscando repartidor</Text>
        <Text style={styles.timer}>{formatElapsed(elapsedSeconds)}</Text>
      </View>

      <Text style={styles.hint}>{advice.text}</Text>

      {advice.raiseTo != null && (
        <TouchableOpacity
          style={styles.suggestionButton}
          onPress={() => onRaiseFee(advice.raiseTo!)}
          disabled={busy}
        >
          <Ionicons name="trending-up" size={16} color={Colors.surface} />
          <Text style={styles.suggestionText}>Subir a {formatCurrency(advice.raiseTo)}</Text>
        </TouchableOpacity>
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

      <View style={styles.feeRow}>
        <View>
          <Text style={styles.feeLabel}>Tu oferta</Text>
          <Text style={styles.feeValue}>{formatCurrency(fee)}</Text>
        </View>
        <TouchableOpacity
          style={styles.raiseButton}
          onPress={() => onRaiseFee(Math.max(MIN_FEE, Math.round((fee + FEE_STEP) * 2) / 2))}
          disabled={busy}
        >
          <Ionicons name="trending-up" size={18} color={Colors.primary} />
          <Text style={styles.raiseText}>Subir {formatCurrency(FEE_STEP)}</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity style={styles.cancelButton} onPress={onCancel} disabled={busy}>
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
    color: Colors.primary,
  },
  raiseButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
    ...clayShadow,
  },
  raiseText: {
    ...typography.bodyBold,
    color: Colors.primary,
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
    color: Colors.error,
  },
})
