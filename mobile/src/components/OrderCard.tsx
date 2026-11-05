import React from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors, legible } from '../theme/colors'
import { clay, clayShadow, clayPrimaryShadow, radius, spacing, typography } from '../theme/claymorphism'
import { formatCurrency, formatDistance } from '../utils'
import {
  CATEGORY_LABELS,
  categoryLabel,
  deliveryModeLabel,
  type ErrandCategory,
} from '../config/errandDetails'
import { formatCountdown, secondsLeft } from '../config/bids'
import type { BidOutcome } from '../store/bidStore'
import type { Order } from '../types'

interface OrderCardProps {
  order: Order
  /** Ofertar por la tarifa publicada — un toque, sin abrir nada. */
  onAccept?: (orderId: string) => void
  /** Abre la hoja para proponer otro precio. */
  onBid?: (order: Order) => void
  onWithdraw?: (orderId: string) => void
  showAccept?: boolean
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
  /** Cómo se cayó mi última oferta. Se muestra hasta que el repartidor lo descarta. */
  bidOutcome?: BidOutcome | null
  onDismissOutcome?: (orderId: string) => void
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
}

export const OrderCard = ({
  order,
  onAccept,
  onBid,
  onWithdraw,
  showAccept,
  distance,
  tripDistance,
  myBid,
  bidOutcome,
  onDismissOutcome,
}: OrderCardProps) => {
  const category = categoryLabel(order.itemCategory)
  const categoryIcon =
    CATEGORY_LABELS[order.itemCategory as ErrandCategory]?.icon ?? 'pricetag-outline'

  const esCourier = order.orderKind === 'MERCHANT'
  const tipo = esCourier ? TIPO_PEDIDO.MERCHANT : TIPO_PEDIDO.MANDADO

  return (
    <View style={styles.container}>
      {/* Franja lateral: lo que se ve primero al recorrer la lista, sin leer. */}
      <View style={[styles.franjaTipo, { backgroundColor: tipo.color }]} />

      <View style={styles.header}>
        <View style={[styles.storeBadge, { backgroundColor: tipo.color + '20' }]}>
          <Ionicons name={tipo.icono} size={16} color={tipo.color} />
          <Text style={[styles.badgeText, { color: legible(tipo.color) }]}>{tipo.etiqueta}</Text>
        </View>
        {distance !== undefined && (
          <View style={styles.distanceBadge}>
            <Ionicons name="navigate-outline" size={14} color={Colors.warning} />
            <Text style={styles.distanceText}>a {formatDistance(distance)}</Text>
          </View>
        )}
      </View>

      <Text style={styles.description} numberOfLines={2}>
        {order.itemDescription}
      </Text>

      {/* Ciclo 23: qué lleva y hasta dónde hay que subir, antes de aceptar. La
          categoría falta en los mandados anteriores al ciclo — se omite en vez
          de mostrar un valor inventado. */}
      {/* En Courier el dato que decide es dónde se recoge: el local. Lo demás
          —categoría, modo de entrega, destinatario— no lo eligió nadie; son
          los valores por defecto de la columna, y mostrarlos los haría pasar
          por decisiones del cliente. */}
      {esCourier ? (
        <View style={styles.tagRow}>
          <View style={styles.tag}>
            <Ionicons name="storefront-outline" size={12} color={Colors.textSecondary} />
            <Text style={styles.tagText}>{order.merchantName || 'Comercio'}</Text>
          </View>
          <View style={styles.tag}>
            <Ionicons name="fast-food-outline" size={12} color={Colors.textSecondary} />
            <Text style={styles.tagText}>Comida pagada</Text>
          </View>
          {/* Con despacho inmediato el pedido sale a la flota antes de estar
              embolsado. Decirlo evita que el repartidor llegue, pida el código
              y crea que la app falló. */}
          {order.merchantStatus === 'PREPARING' && (
            <View style={[styles.tag, { backgroundColor: Colors.warningBg }]}>
              <Ionicons name="time-outline" size={12} color={Colors.warning} />
              <Text style={[styles.tagText, { color: Colors.warningText }]}>Preparándose</Text>
            </View>
          )}
        </View>
      ) : (
      <View style={styles.tagRow}>
        {category && (
          <View style={styles.tag}>
            <Ionicons name={categoryIcon} size={12} color={Colors.textSecondary} />
            <Text style={styles.tagText}>{category}</Text>
          </View>
        )}
        <View style={styles.tag}>
          <Ionicons
            name={order.deliveryMode === 'AL_INMUEBLE' ? 'business-outline' : 'walk-outline'}
            size={12}
            color={Colors.textSecondary}
          />
          <Text style={styles.tagText}>{deliveryModeLabel(order.deliveryMode)}</Text>
        </View>
        {/* No es lo mismo entregarle a quien pidió el mandado que a un tercero
            que quizá no espera nada: se prepara distinto. El nombre no llega
            hasta aceptarlo — es PII de alguien que no usa la app. */}
        {order.recipientType === 'OTHER' && (
          <View style={styles.tag}>
            <Ionicons name="person-outline" size={12} color={Colors.textSecondary} />
            <Text style={styles.tagText}>Para otra persona</Text>
          </View>
        )}
      </View>
      )}

      {order.driverNotes ? (
        <View style={styles.noteRow}>
          <Ionicons name="chatbubble-ellipses-outline" size={13} color={Colors.textDisabled} />
          <Text style={styles.noteText} numberOfLines={2}>{order.driverNotes}</Text>
        </View>
      ) : null}

      {/*
        Relevo (ciclo 38): este mandado NO empieza en la dirección de recojo. El
        encargo ya está en la calle, en manos del repartidor anterior, y quien
        lo tome tiene que ir a buscarlo ahí. Sin decirlo, iría al origen a
        recoger algo que ya no está.
      */}
      {order.isHandoff && (
        <View style={styles.relevoRow}>
          <Ionicons name="swap-horizontal" size={16} color={Colors.warning} />
          <Text style={styles.relevoText}>
            <Text style={styles.relevoTitulo}>Encargo ya recogido. </Text>
            No vayas al punto de recojo: tendrás que buscarlo donde está el repartidor
            anterior{order.handoffIsApproximate ? ' (verás el punto exacto al aceptar)' : ''}.
          </Text>
        </View>
      )}

      <View style={styles.addressSection}>
        <View style={styles.addressRow}>
          <View style={[styles.addressDot, { backgroundColor: Colors.mapStore }]} />
          <Text
            style={[styles.addressText, order.isHandoff && styles.addressTachada]}
            numberOfLines={1}
          >
            {order.pickupAddress}
          </Text>
        </View>
        <View style={styles.tripRow}>
          <View style={styles.addressLine} />
          {tripDistance !== undefined && (
            <Text style={styles.tripText}>{formatDistance(tripDistance)} de recorrido</Text>
          )}
        </View>
        <View style={styles.addressRow}>
          <View style={[styles.addressDot, { backgroundColor: Colors.mapDelivery }]} />
          <Text style={styles.addressText} numberOfLines={1}>{order.deliveryAddress}</Text>
        </View>
      </View>

      {/* Ciclo 27: la oferta enviada reemplaza a los botones en la misma
          tarjeta, no aparece otra. El cronómetro es lo que le dice al
          repartidor que sigue vivo lo que puso. */}
      {myBid ? (
        <View style={styles.footer}>
          <View>
            <Text style={styles.payLabel}>Ofertaste</Text>
            <Text style={styles.payAmount}>{formatCurrency(myBid.amount)}</Text>
          </View>
          <View style={styles.bidWaiting}>
            <Countdown expiresAt={myBid.expiresAt} />
            {onWithdraw && (
              <TouchableOpacity accessibilityRole="button" style={styles.withdrawButton} onPress={() => onWithdraw(order.id)}>
                <Ionicons name="close" size={16} color={Colors.error} />
                <Text style={styles.withdrawText}>Retirar</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      ) : bidOutcome ? (
        <View style={styles.footer}>
          <View style={styles.outcomeRow}>
            <Ionicons name="information-circle-outline" size={18} color={Colors.textSecondary} />
            <Text style={styles.outcomeText}>{OUTCOME_TEXT[bidOutcome]}</Text>
          </View>
          {onDismissOutcome && (
            <TouchableOpacity accessibilityRole="button"
              style={styles.withdrawButton}
              onPress={() => onDismissOutcome(order.id)}
            >
              <Text style={styles.retryText}>Volver a ofertar</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <View style={styles.footer}>
          <View>
            <Text style={styles.payLabel}>Ganas</Text>
            <Text style={styles.payAmount}>{formatCurrency(order.deliveryFee)}</Text>
          </View>
          {showAccept && (
            <View style={styles.actionsRow}>
              {onBid && (
                <TouchableOpacity accessibilityRole="button" style={styles.bidButton} onPress={() => onBid(order)}>
                  <Ionicons name="pricetag-outline" size={18} color={Colors.primary} />
                  <Text style={styles.bidText}>Ofertar</Text>
                </TouchableOpacity>
              )}
              {onAccept && (
                <TouchableOpacity accessibilityRole="button" style={styles.acceptButton} onPress={() => onAccept(order.id)}>
                  <Ionicons name="checkmark-circle" size={20} color={Colors.white} />
                  <Text style={styles.acceptText}>Aceptar</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      )}
    </View>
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

// ⚠ `OrderCardBones` (components/skeleton/presets.tsx) copia estas medidas: si
// cambia la forma de la tarjeta, actualízalo en el mismo cambio.
const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    paddingLeft: spacing.md + 6,
    marginBottom: 12,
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
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  storeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  badgeText: {
    fontSize: 11,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
  },
  distanceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: Colors.warning + '20',
    borderRadius: radius.sm,
  },
  distanceText: {
    fontSize: 11,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
    color: Colors.warningText,
  },
  description: {
    fontSize: 16,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
    color: Colors.textPrimary,
    marginBottom: 12,
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 10,
  },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: Colors.background,
    borderRadius: radius.sm,
  },
  tagText: {
    fontSize: 11,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  noteRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    marginBottom: 10,
  },
  noteText: {
    flex: 1,
    fontFamily: 'NunitoSans_400Regular',
    fontSize: 12,
    color: Colors.textDisabled,
    fontStyle: 'italic',
  },
  relevoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: Colors.warningBg,
    borderWidth: 1,
    borderColor: Colors.warningBorder,
    borderRadius: radius.md,
    padding: 10,
    marginBottom: 10,
  },
  relevoText: {
    ...typography.small,
    color: Colors.textPrimary,
    flex: 1,
  },
  relevoTitulo: {
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
  },
  // La dirección de origen se tacha: sigue siendo un dato del mandado, pero ya
  // no es a donde hay que ir.
  addressTachada: {
    textDecorationLine: 'line-through',
    color: Colors.textDisabled,
  },
  addressSection: {
    marginBottom: 12,
    paddingLeft: 4,
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  addressDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  tripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  addressLine: {
    width: 2,
    height: 16,
    backgroundColor: Colors.border,
    marginLeft: 3,
  },
  tripText: {
    fontSize: 11,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
    color: Colors.textDisabled,
  },
  addressText: {
    fontFamily: 'NunitoSans_400Regular',
    fontSize: 13,
    color: Colors.textSecondary,
    flex: 1,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingTop: 12,
  },
  payLabel: {
    fontFamily: 'NunitoSans_400Regular',
    fontSize: 12,
    color: Colors.textDisabled,
  },
  payAmount: {
    fontSize: 18,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.successText,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  acceptButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: radius.md,
    ...clayPrimaryShadow,
  },
  acceptText: {
    fontSize: 15,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.white,
  },
  bidButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: Colors.primary + '18',
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  bidText: {
    fontSize: 15,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.primaryText,
  },
  bidWaiting: {
    alignItems: 'flex-end',
    gap: 6,
  },
  countdown: {
    fontSize: 16,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: Colors.warningText,
  },
  withdrawButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.sm,
    backgroundColor: Colors.background,
  },
  withdrawText: {
    fontSize: 13,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.errorText,
  },
  retryText: {
    fontSize: 13,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.primaryText,
  },
  outcomeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  outcomeText: {
    fontFamily: 'NunitoSans_400Regular',
    fontSize: 13,
    color: Colors.textSecondary,
    flex: 1,
  },
})
