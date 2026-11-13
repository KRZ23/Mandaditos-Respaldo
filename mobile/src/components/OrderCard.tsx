import React from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors, legible } from '../theme/colors'
import { clayShadow, radius, spacing } from '../theme/claymorphism'
import { formatCurrency, formatDistance } from '../utils'
import { formatCountdown, secondsLeft } from '../config/bids'
import type { BidOutcome } from '../store/bidStore'
import type { Order } from '../types'

interface OrderCardProps {
  order: Order
  /**
   * Metros desde donde está el repartidor hasta el punto de recojo.
   *
   * Es lo primero que necesita para decidir: cuánto tiene que moverse antes de
   * empezar a cobrar. `undefined` cuando no hay posición fiable — inventarla
   * sería peor que no mostrarla.
   */
  distance?: number
  /** Metros del recorrido, de recojo a entrega. Lo que dura el mandado. */
  tripDistance?: number
  /** Mi oferta viva en este mandado, si la tengo. */
  myBid?: { amount: number; expiresAt: string } | null
  /** Cómo se cayó mi última oferta. Se queda hasta que vuelve a ofertar. */
  bidOutcome?: BidOutcome | null
  /**
   * 2026-11-09. La tarjeta es solo para mirar: todo el cuerpo es tocable y abre
   * la solicitud, donde están aceptar y ofertar.
   */
  onPress?: (order: Order) => void
}

/**
 * Cómo se distingue un pedido de Courier de un mandado, de un vistazo.
 *
 * Los dos llegaban con la misma tarjeta y el mismo rótulo fijo "Recojo y
 * entrega": el repartidor no tenía forma de saber si iba a buscar comida a un
 * local —con su código de recojo y su espera— o a hacer un encargo. El color
 * sigue al que ya usa `ModuleSwitchFAB` para cada módulo, para no inventar una
 * clave nueva.
 */
const TIPO_PEDIDO = {
  MERCHANT: {
    etiqueta: 'Courier',
    icono: 'storefront-outline' as const,
    color: Colors.primary,
  },
  MANDADO: {
    etiqueta: 'Mandado',
    icono: 'bicycle-outline' as const,
    color: Colors.success,
  },
}

/** Qué se le dice al repartidor cuando su oferta ya no está. */
const OUTCOME_TEXT: Record<BidOutcome, string> = {
  other_driver: 'Eligieron a otro repartidor',
  expired: 'Tu oferta venció',
  busy: 'Tu oferta se retiró',
  client_rejected: 'El cliente rechazó tu oferta',
}

export const OrderCard = ({
  order,
  onPress,
  distance,
  tripDistance,
  myBid,
  bidOutcome,
}: OrderCardProps) => {
  const esCourier = order.orderKind === 'MERCHANT'
  const tipo = esCourier ? TIPO_PEDIDO.MERCHANT : TIPO_PEDIDO.MANDADO

  // 2026-11-09: tarjeta compacta. En la lista se comparan varios pedidos de un
  // vistazo; categoría, modo de entrega y la nota del cliente viven en la
  // solicitud (`SolicitudSheet`), que se abre al tocarla.
  const Contenedor = onPress ? TouchableOpacity : View
  const tocable = onPress
    ? {
        onPress: () => onPress(order),
        activeOpacity: 0.85,
        accessibilityRole: 'button' as const,
        accessibilityLabel: `${order.urgent ? 'Urgente. ' : ''}${tipo.etiqueta}: ${order.itemDescription ?? ''}. Ganas ${formatCurrency(order.deliveryFee)}. Ver ruta y ofertar`,
      }
    : {}

  // Lo que hay que saber antes de abrirla, en una línea. Un relevo va primero:
  // sin saberlo, iría a recoger a un lugar donde el encargo ya no está.
  const aviso = order.isHandoff
    ? { icono: 'swap-horizontal' as const, texto: 'Encargo ya recogido', color: Colors.warningText }
    : esCourier && order.merchantStatus === 'PREPARING' && !order.quickOrder
      ? { icono: 'time-outline' as const, texto: 'Preparándose', color: Colors.warningText }
      : null

  return (
    <Contenedor style={styles.container} {...tocable}>
      {/* Franja lateral: lo que se ve primero al recorrer la lista, sin leer. */}
      <View style={[styles.franjaTipo, { backgroundColor: tipo.color }]} />

      <View style={styles.header}>
        <View style={[styles.storeBadge, { backgroundColor: tipo.color + '20' }]}>
          <Ionicons name={tipo.icono} size={13} color={tipo.color} />
          <Text style={[styles.badgeText, { color: legible(tipo.color) }]}>{tipo.etiqueta}</Text>
        </View>
        {/* Plan 93: traspaso que nadie tomó. Va primero en la lista y se nota. */}
        {order.urgent && (
          <View style={styles.urgentBadge}>
            <Ionicons name="flash" size={12} color={Colors.errorText} />
            <Text style={styles.urgentText}>URGENTE</Text>
          </View>
        )}
        {distance !== undefined && (
          <View style={styles.distanceBadge}>
            <Ionicons name="navigate-outline" size={12} color={Colors.warning} />
            <Text style={styles.distanceText}>a {formatDistance(distance)}</Text>
          </View>
        )}
        <Text style={styles.payAmount}>{formatCurrency(order.deliveryFee)}</Text>
      </View>

      <Text style={styles.description} numberOfLines={1}>
        {esCourier && order.merchantName ? `${order.merchantName} · ${order.itemDescription ?? ''}` : order.itemDescription}
      </Text>

      <View style={styles.addressSection}>
        <View style={styles.addressRow}>
          <View style={[styles.addressDot, { backgroundColor: Colors.mapStore }]} />
          <Text style={[styles.addressText, order.isHandoff && styles.addressTachada]} numberOfLines={1}>
            {order.pickupAddress}
          </Text>
        </View>
        <View style={styles.addressRow}>
          <View style={[styles.addressDot, { backgroundColor: Colors.textPrimary }]} />
          <Text style={styles.addressText} numberOfLines={1}>
            {order.deliveryAddress}
          </Text>
        </View>
      </View>

      {/* Pie de una línea: mi oferta, cómo terminó, o el recorrido y "Ver ruta". */}
      <View style={styles.footer}>
        {myBid ? (
          <>
            <Text style={styles.footerStrong}>Ofertaste {formatCurrency(myBid.amount)}</Text>
            <Countdown expiresAt={myBid.expiresAt} />
          </>
        ) : bidOutcome ? (
          <View style={styles.outcomeRow}>
            {/* El rechazo del cliente, en rojo: es lo único de acá que le pide actuar. */}
            <Ionicons
              name={bidOutcome === 'client_rejected' ? 'close-circle' : 'information-circle-outline'}
              size={15}
              color={bidOutcome === 'client_rejected' ? Colors.errorText : Colors.textSecondary}
            />
            <Text style={[styles.outcomeText, bidOutcome === 'client_rejected' && { color: Colors.errorText }]}>
              {OUTCOME_TEXT[bidOutcome]}
            </Text>
          </View>
        ) : aviso ? (
          <View style={styles.outcomeRow}>
            <Ionicons name={aviso.icono} size={15} color={aviso.color} />
            <Text style={[styles.outcomeText, { color: aviso.color }]}>{aviso.texto}</Text>
          </View>
        ) : (
          <Text style={styles.tripText}>
            {tripDistance !== undefined ? `${formatDistance(tripDistance)} de recorrido` : ' '}
          </Text>
        )}
        {onPress && !myBid && (
          <View style={styles.verRuta}>
            <Text style={styles.verRutaTexto}>Ver ruta</Text>
            <Ionicons name="chevron-forward" size={16} color={Colors.primaryText} />
          </View>
        )}
      </View>
    </Contenedor>
  )
}

/**
 * Lo que le queda a la oferta, contado en el propio dispositivo.
 *
 * El servidor manda `expiresAt` una sola vez: pedirle la cuenta atrás cada
 * segundo sería un sondeo por cada tarjeta en pantalla. Quien decide de verdad
 * si la oferta vale sigue siendo él — esto solo lo muestra.
 */
const Countdown = ({ expiresAt }: { expiresAt: string }) => {
  const [left, setLeft] = React.useState(() => secondsLeft(expiresAt))

  React.useEffect(() => {
    setLeft(secondsLeft(expiresAt))
    const id = setInterval(() => setLeft(secondsLeft(expiresAt)), 1000)
    return () => clearInterval(id)
  }, [expiresAt])

  return <Text style={styles.countdown}>{formatCountdown(left)}</Text>
}

// ⚠ `OrderCardCompactBones` (components/skeleton/presets.tsx) copia estas medidas:
// si cambia la forma de la tarjeta, actualízalo en el mismo cambio.
const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    paddingVertical: 12,
    paddingRight: spacing.md - 2,
    paddingLeft: spacing.md + 4,
    marginBottom: 10,
    gap: 6,
    // La franja va pegada al borde, así que el contenido no puede quedar
    // debajo: se recorta con el radio de la tarjeta.
    overflow: 'hidden',
    ...clayShadow,
  },
  franjaTipo: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 5,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  storeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radius.sm,
  },
  badgeText: {
    fontSize: 11,
    fontFamily: 'NunitoSans_700Bold',
  },
  urgentBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    backgroundColor: Colors.error + '20',
    borderRadius: radius.sm,
  },
  urgentText: {
    fontSize: 11,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.errorText,
    letterSpacing: 0.3,
  },
  distanceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    backgroundColor: Colors.warning + '20',
    borderRadius: radius.sm,
  },
  distanceText: {
    fontSize: 11,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.warningText,
  },
  payAmount: {
    marginLeft: 'auto',
    fontSize: 19,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textPrimary,
  },
  description: {
    fontSize: 15,
    lineHeight: 20,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.textPrimary,
  },
  addressSection: {
    gap: 3,
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  addressDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  addressText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: 'NunitoSans_400Regular',
    color: Colors.textSecondary,
  },
  addressTachada: {
    textDecorationLine: 'line-through',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 28,
    marginTop: 2,
  },
  footerStrong: {
    fontSize: 13,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.primaryText,
  },
  tripText: {
    fontSize: 12,
    fontFamily: 'NunitoSans_500Medium',
    color: Colors.textSecondary,
  },
  outcomeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
  },
  outcomeText: {
    fontSize: 12,
    fontFamily: 'NunitoSans_700Bold',
    color: Colors.textSecondary,
    flexShrink: 1,
  },
  countdown: {
    fontSize: 13,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  verRuta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
  },
  verRutaTexto: {
    fontSize: 13,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.primaryText,
  },
})
