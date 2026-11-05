import React from 'react'
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { typography, radius } from '../theme/claymorphism'
import { secondsLeft, formatCountdown } from '../config/bids'
import { formatCurrency, formatDistance } from '../utils'
import type { Bid } from '../services'

/** Bajo estos segundos la fila se apaga: elegirla terminaría en rechazo. */
const POR_VENCER_S = 10

interface BidRowProps {
  bid: Bid
  onChoose: (bidId: string) => void
  busy?: boolean
}

/**
 * Una oferta en la lista del cliente.
 *
 * Sin foto ni estrellas —ninguna de las dos existe en el esquema— y con
 * "mandados completados" en su lugar, que sí es un dato real. El nombre va
 * abreviado: identifica lo justo para elegir sin publicar el apellido de
 * alguien que todavía no tiene nada que ver con este pedido.
 *
 * Vive acá y no dentro de `SearchingSheet` porque Courier elige repartidor con
 * las mismas ofertas, desde el seguimiento del pedido, y la fila tiene que
 * verse y comportarse igual en los dos sitios.
 */
export const BidRow = ({ bid, onChoose, busy = false }: BidRowProps) => {
  const [restan, setRestan] = React.useState(() => secondsLeft(bid.expiresAt))

  React.useEffect(() => {
    setRestan(secondsLeft(bid.expiresAt))
    const id = setInterval(() => setRestan(secondsLeft(bid.expiresAt)), 1000)
    return () => clearInterval(id)
  }, [bid.expiresAt])

  const porVencer = restan <= POR_VENCER_S

  return (
    <View style={[styles.bidRow, porVencer && styles.bidRowExpiring]}>
      <Ionicons name="person-circle-outline" size={38} color={Colors.primary} />

      <View style={styles.bidInfo}>
        <Text style={styles.bidName} numberOfLines={1}>{bid.driverName}</Text>
        <Text style={styles.bidMeta} numberOfLines={1}>
          {bid.completedErrands} {bid.completedErrands === 1 ? 'mandado' : 'mandados'}
          {bid.distanceKm != null ? ` · ${formatDistance(bid.distanceKm * 1000)}` : ''}
          {bid.etaMinutes != null ? ` · ~${bid.etaMinutes} min` : ''}
        </Text>
        <Text style={styles.bidCountdown}>{formatCountdown(restan)}</Text>
      </View>

      <View style={styles.bidAction}>
        <Text style={styles.bidAmount}>{formatCurrency(bid.amount)}</Text>
        <TouchableOpacity
          style={styles.chooseButton}
          onPress={() => onChoose(bid.id)}
          disabled={busy || restan <= 0}
          accessibilityRole="button"
          accessibilityLabel={`Elegir a ${bid.driverName} por ${formatCurrency(bid.amount)}`}
        >
          <Text style={styles.chooseText}>Elegir</Text>
        </TouchableOpacity>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  bidRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.background,
    borderRadius: radius.lg,
    padding: 12,
  },
  bidRowExpiring: {
    opacity: 0.5,
  },
  bidInfo: {
    flex: 1,
  },
  bidName: {
    ...typography.bodyBold,
  },
  bidMeta: {
    ...typography.small,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  bidCountdown: {
    ...typography.small,
    color: Colors.textDisabled,
    fontVariant: ['tabular-nums'],
    marginTop: 1,
  },
  bidAction: {
    alignItems: 'flex-end',
    gap: 6,
  },
  bidAmount: {
    ...typography.bodyBold,
    fontSize: 18,
    color: Colors.successText,
  },
  chooseButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: Colors.primary,
  },
  chooseText: {
    ...typography.small,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.white,
  },
})
