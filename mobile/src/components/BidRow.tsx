import React from 'react'
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { typography, radius, clayShadow } from '../theme/claymorphism'
import { secondsLeft, formatCountdown, BID_TTL_SECONDS } from '../config/bids'
import { formatCurrency, formatDistance } from '../utils'
import type { Bid } from '../services'
import { UserAvatar } from './UserAvatar'
import { useToqueArmado } from '../hooks/useToqueArmado'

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
 * Sin foto ni estrellas —ninguna de las dos viaja en la oferta— y con
 * "mandados completados" en su lugar, que sí es un dato real. El nombre va
 * abreviado: identifica lo justo para elegir sin publicar el apellido de
 * alguien que todavía no tiene nada que ver con este pedido.
 *
 * Vive acá y no dentro de `SearchingSheet` porque Courier elige repartidor con
 * las mismas ofertas, desde el seguimiento del pedido, y la fila tiene que
 * verse y comportarse igual en los tres sitios (espera, hoja flotante, Courier).
 *
 * 2026-11-09: tarjeta con el precio al frente y si acepta el tuyo o pide más,
 * una barra con el tiempo que le queda y "Elegir por S/ X" a lo ancho.
 */
export const BidRow = ({ bid, onChoose, busy = false }: BidRowProps) => {
  const [restan, setRestan] = React.useState(() => secondsLeft(bid.expiresAt))
  const armado = useToqueArmado()

  React.useEffect(() => {
    setRestan(secondsLeft(bid.expiresAt))
    const id = setInterval(() => setRestan(secondsLeft(bid.expiresAt)), 1000)
    return () => clearInterval(id)
  }, [bid.expiresAt])

  const porVencer = restan <= POR_VENCER_S
  const diferencia = Math.round((bid.amount - bid.publishedFee) * 100) / 100
  const aceptaTuPrecio = diferencia <= 0
  const fraccion = Math.max(0, Math.min(1, restan / BID_TTL_SECONDS))
  const experiencia =
    bid.completedErrands === 0
      ? 'Nuevo en Mandaditos'
      : `${bid.completedErrands} ${bid.completedErrands === 1 ? 'mandado' : 'mandados'}`

  return (
    <View style={[styles.card, porVencer && styles.cardPorVencer]}>
      <View style={styles.fila}>
        {/* 2026-11-09: la cara del repartidor, si subió foto; si no, sus iniciales. */}
        <UserAvatar
          userId={bid.driverId}
          photoFileName={bid.driverPhotoFileName ?? null}
          firstName={bid.driverName.split(' ')[0]}
          lastName={bid.driverName.split(' ')[1]}
          size={46}
        />

        <View style={styles.info}>
          <Text style={styles.nombre} numberOfLines={1}>
            {bid.driverName}
          </Text>
          <View style={styles.cerca}>
            {bid.driverRating != null ? (
              <>
                <Ionicons name="star" size={12} color={Colors.warning} />
                <Text style={styles.rating}>{bid.driverRating.toFixed(1)}</Text>
                <Text style={styles.meta}>({bid.driverRatingCount ?? 0}) · </Text>
              </>
            ) : null}
            <Text style={styles.meta} numberOfLines={1}>
              {experiencia}
            </Text>
          </View>
          {bid.distanceKm != null || bid.etaMinutes != null ? (
            <View style={styles.cerca}>
              <Ionicons name="navigate" size={12} color={Colors.textSecondary} />
              <Text style={styles.meta}>
                {bid.distanceKm != null ? formatDistance(bid.distanceKm * 1000) : ''}
                {bid.distanceKm != null && bid.etaMinutes != null ? ' · ' : ''}
                {bid.etaMinutes != null ? `llega en ~${bid.etaMinutes} min` : ''}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.precioCol}>
          <Text style={styles.precio}>{formatCurrency(bid.amount)}</Text>
          <View style={[styles.etiqueta, aceptaTuPrecio ? styles.etiquetaOk : styles.etiquetaMas]}>
            <Text style={[styles.etiquetaTexto, { color: aceptaTuPrecio ? Colors.successText : Colors.warningText }]}>
              {aceptaTuPrecio ? 'Acepta tu precio' : `+${formatCurrency(diferencia)}`}
            </Text>
          </View>
        </View>
      </View>

      {/* Cuánto le queda a la oferta: en dos minutos se va sola. */}
      <View style={styles.tiempoFila} accessibilityLabel={`La oferta vence en ${formatCountdown(restan)}`}>
        <View style={styles.barra}>
          <View
            style={[
              styles.barraLlena,
              { width: `${fraccion * 100}%`, backgroundColor: porVencer ? Colors.error : Colors.primary },
            ]}
          />
        </View>
        <Text style={styles.tiempo}>{formatCountdown(restan)}</Text>
      </View>

      <TouchableOpacity
        style={[styles.elegir, (busy || restan <= 0 || !armado) && styles.deshabilitado]}
        onPress={() => onChoose(bid.id)}
        disabled={busy || restan <= 0 || !armado}
        accessibilityRole="button"
        accessibilityLabel={`Elegir a ${bid.driverName} por ${formatCurrency(bid.amount)}`}
      >
        <Text style={styles.elegirTexto}>Elegir por {formatCurrency(bid.amount)}</Text>
      </TouchableOpacity>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    ...clayShadow,
  },
  cardPorVencer: {
    opacity: 0.55,
  },
  fila: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  info: {
    flex: 1,
    gap: 1,
  },
  nombre: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
  },
  rating: {
    ...typography.small,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textPrimary,
  },
  meta: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  cerca: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  precioCol: {
    alignItems: 'flex-end',
    gap: 4,
  },
  precio: {
    ...typography.title,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textPrimary,
  },
  etiqueta: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  etiquetaOk: { backgroundColor: Colors.successBg },
  etiquetaMas: { backgroundColor: Colors.warningBg },
  etiquetaTexto: {
    ...typography.small,
    fontFamily: 'NunitoSans_800ExtraBold',
  },
  tiempoFila: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  barra: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.border,
    overflow: 'hidden',
  },
  barraLlena: {
    height: 4,
    borderRadius: 2,
  },
  tiempo: {
    ...typography.small,
    color: Colors.textSecondary,
    fontVariant: ['tabular-nums'],
    minWidth: 34,
    textAlign: 'right',
  },
  elegir: {
    minHeight: 46,
    borderRadius: radius.full,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deshabilitado: { opacity: 0.5 },
  elegirTexto: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.white,
  },
})
