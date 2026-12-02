import React, { useEffect, useMemo, useState } from 'react'
import { ScrollView, StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native'
import Animated, { FadeInDown, FadeOutUp, LinearTransition } from 'react-native-reanimated'
import { Ionicons } from '@expo/vector-icons'
import { UserAvatar } from './UserAvatar'
import { secondsLeft, formatCountdown, BID_TTL_SECONDS } from '../config/bids'
import { formatCurrency, formatDistance } from '../utils'
import { Colors } from '../theme/colors'
import { clayShadow, radius, typography } from '../theme/claymorphism'
import { useToqueArmado } from '../hooks/useToqueArmado'
import type { Bid } from '../services'

interface OfertasArribaProps {
  bids: Bid[]
  onChoose: (bidId: string) => void
  onReject: (bidId: string) => void
  busy?: boolean
  /** Alto disponible entre la cabecera y la hoja de abajo. */
  maxHeight: number
  style?: StyleProp<ViewStyle>
}

/**
 * Las ofertas, arriba y sobre el mapa (2026-11-09).
 *
 * Antes iban dentro de la hoja de espera, apiladas con la ruta, el precio y el
 * "aceptar automáticamente": todo junto y apretado. Ahora la hoja se queda con
 * la ruta y la tarifa, y cada oferta entra por arriba, la más nueva primero.
 * Con varias, se recorren con un scroll discreto dentro del alto que deja la
 * hoja, sin taparla.
 */
export const OfertasArriba = ({ bids, onChoose, onReject, busy = false, maxHeight, style }: OfertasArribaProps) => {
  // La más nueva arriba: es la que acaba de llegar y la que hay que mirar.
  const ordenadas = useMemo(() => [...bids].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [bids])
  if (ordenadas.length === 0) return null

  return (
    <View style={[styles.contenedor, { maxHeight }, style]} pointerEvents="box-none">
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.lista}
        showsVerticalScrollIndicator={ordenadas.length > 1}
        indicatorStyle="black"
        nestedScrollEnabled
      >
        {ordenadas.map((bid) => (
          <Animated.View
            key={bid.id}
            entering={FadeInDown.duration(260)}
            exiting={FadeOutUp.duration(200)}
            layout={LinearTransition.duration(220)}
          >
            <OfertaCard bid={bid} onChoose={onChoose} onReject={onReject} busy={busy} />
          </Animated.View>
        ))}
      </ScrollView>
    </View>
  )
}

const POR_VENCER_S = 10

const OfertaCard = ({
  bid,
  onChoose,
  onReject,
  busy,
}: {
  bid: Bid
  onChoose: (id: string) => void
  onReject: (id: string) => void
  busy: boolean
}) => {
  const [restan, setRestan] = useState(() => secondsLeft(bid.expiresAt))
  const armado = useToqueArmado()
  useEffect(() => {
    setRestan(secondsLeft(bid.expiresAt))
    const id = setInterval(() => setRestan(secondsLeft(bid.expiresAt)), 1000)
    return () => clearInterval(id)
  }, [bid.expiresAt])

  const porVencer = restan <= POR_VENCER_S
  const fraccion = Math.max(0, Math.min(1, restan / BID_TTL_SECONDS))
  const diferencia = Math.round((bid.amount - bid.publishedFee) * 100) / 100
  const aceptaTuPrecio = diferencia <= 0
  const [nombre, inicial] = bid.driverName.split(' ')
  const experiencia =
    bid.completedErrands === 0
      ? 'Nuevo'
      : `${bid.completedErrands} ${bid.completedErrands === 1 ? 'mandado' : 'mandados'}`
  const deshabilitado = busy || restan <= 0 || !armado

  return (
    <View style={[styles.card, porVencer && styles.cardPorVencer]}>
      {/* Lo que le queda a la oferta, como una línea arriba de la tarjeta. */}
      <View style={styles.barra} accessibilityLabel={`La oferta vence en ${formatCountdown(restan)}`}>
        <View
          style={[
            styles.barraLlena,
            { width: `${fraccion * 100}%`, backgroundColor: porVencer ? Colors.error : Colors.success },
          ]}
        />
      </View>

      <View style={styles.fila}>
        <UserAvatar
          userId={bid.driverId}
          photoFileName={bid.driverPhotoFileName ?? null}
          firstName={nombre}
          lastName={inicial}
          size={48}
        />
        <View style={styles.info}>
          <Text style={styles.nombre} numberOfLines={1}>
            {bid.driverName}
          </Text>
          <View style={styles.metaFila}>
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
        </View>
        <View style={styles.derecha}>
          <Text style={styles.precio}>{formatCurrency(bid.amount)}</Text>
          {bid.etaMinutes != null ? <Text style={styles.meta}>{bid.etaMinutes} min</Text> : null}
          {bid.distanceKm != null ? <Text style={styles.meta}>{formatDistance(bid.distanceKm * 1000)}</Text> : null}
        </View>
      </View>

      {!aceptaTuPrecio ? (
        <Text style={styles.pideMas}>Pide {formatCurrency(diferencia)} más que tu precio</Text>
      ) : null}

      <View style={styles.botones}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`Rechazar a ${bid.driverName}`}
          style={[styles.rechazar, (busy || !armado) && styles.apagado]}
          onPress={() => onReject(bid.id)}
          disabled={busy || !armado}
        >
          <Text style={styles.rechazarTexto}>Rechazar</Text>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`Aceptar a ${bid.driverName} por ${formatCurrency(bid.amount)}`}
          style={[styles.aceptar, deshabilitado && styles.apagado]}
          onPress={() => onChoose(bid.id)}
          disabled={deshabilitado}
        >
          <Text style={styles.aceptarTexto}>Aceptar</Text>
        </TouchableOpacity>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  contenedor: {
    position: 'absolute',
    left: 12,
    right: 12,
  },
  scroll: { flexGrow: 0 },
  lista: { gap: 10, paddingBottom: 4 },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    paddingHorizontal: 12,
    paddingTop: 14,
    paddingBottom: 12,
    gap: 10,
    overflow: 'hidden',
    ...clayShadow,
  },
  cardPorVencer: { opacity: 0.6 },
  barra: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 4,
    backgroundColor: Colors.border,
  },
  barraLlena: { height: 4 },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  info: { flex: 1, gap: 2 },
  nombre: { ...typography.bodyBold, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.textPrimary },
  metaFila: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  rating: { ...typography.small, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.textPrimary },
  meta: { ...typography.small, color: Colors.textSecondary },
  derecha: { alignItems: 'flex-end' },
  precio: { ...typography.title, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.successText },
  pideMas: { ...typography.small, color: Colors.warningText, fontFamily: 'NunitoSans_700Bold' },
  botones: { flexDirection: 'row', gap: 10 },
  rechazar: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.full,
    borderWidth: 1.5,
    borderColor: Colors.errorBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rechazarTexto: { ...typography.bodyBold, color: Colors.errorText },
  aceptar: {
    flex: 1.4,
    minHeight: 44,
    borderRadius: radius.full,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aceptarTexto: { ...typography.bodyBold, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.white },
  apagado: { opacity: 0.5 },
})
