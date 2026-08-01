import React, { useEffect, useState } from 'react'
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { typography, clayShadow, radius } from '../theme/claymorphism'
import { formatCurrency } from '../utils'
import { MIN_FEE, FEE_STEP } from '../store/errandDraftStore'

interface SearchingSheetProps {
  fee: number
  pickupAddress: string
  deliveryAddress: string
  /** Segundos desde que se creó el mandado. */
  elapsedSeconds: number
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
export const SearchingSheet = ({
  fee,
  pickupAddress,
  deliveryAddress,
  elapsedSeconds,
  onRaiseFee,
  onCancel,
  busy = false,
}: SearchingSheetProps) => {
  // El mensaje sube de tono con el tiempo: a los dos minutos sin repartidor,
  // sugerir subir la tarifa es más útil que repetir "buscando".
  const [hint, setHint] = useState<string>('')
  useEffect(() => {
    if (elapsedSeconds < 45) setHint('Avisamos a los repartidores cerca del punto de recojo')
    else if (elapsedSeconds < 120) setHint('Seguimos buscando. Los mandados con mejor tarifa se toman primero')
    else setHint('Está tardando. Sube la tarifa para que alguien lo tome antes')
  }, [elapsedSeconds])

  return (
    <View style={styles.content}>
      <View style={styles.headerRow}>
        <ActivityIndicator size="small" color={Colors.primary} />
        <Text style={styles.title}>Buscando repartidor</Text>
        <Text style={styles.timer}>{formatElapsed(elapsedSeconds)}</Text>
      </View>

      <Text style={styles.hint}>{hint}</Text>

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
