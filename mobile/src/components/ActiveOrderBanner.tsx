import React from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { typography, radius, clayShadow } from '../theme/claymorphism'
import type { Order, OrderStatus } from '../types'

interface ActiveOrderBannerProps {
  order: Order
  /** Mensajes sin leer de ese mandado, para no perder el aviso del chat. */
  unreadCount?: number
  onPress: () => void
}

const STATUS_COPY: Partial<Record<OrderStatus, string>> = {
  ASSIGNED: 'Un repartidor va al punto de recojo',
  PICKED_UP: 'Tu encargo ya fue recogido',
  IN_TRANSIT: 'Tu encargo va en camino',
  DELIVERED: 'Entregado, falta que lo confirmes',
}

/**
 * Vuelta al seguimiento del mandado en curso.
 *
 * El seguimiento no tiene pestaña propia —aparecía y desaparecía del menú según
 * el estado del pedido, moviendo los demás botones bajo el dedo—, así que la
 * app entra sola cuando un repartidor acepta. Al salir de ahí hace falta un
 * camino de vuelta que se vea: este aviso y la tarjeta de "Mis Mandados".
 */
export const ActiveOrderBanner = ({ order, unreadCount = 0, onPress }: ActiveOrderBannerProps) => (
  <TouchableOpacity accessibilityRole="button" style={styles.container} onPress={onPress} activeOpacity={0.85}>
    <View style={styles.icon}>
      <Ionicons name="bicycle" size={18} color={Colors.primary} />
      {unreadCount > 0 && (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
        </View>
      )}
    </View>
    <View style={styles.text}>
      <Text style={styles.title} numberOfLines={1}>
        {STATUS_COPY[order.status] ?? 'Mandado en curso'}
      </Text>
      <Text style={styles.subtitle} numberOfLines={1}>
        Toca para ver el seguimiento
      </Text>
    </View>
    <Ionicons name="chevron-forward" size={20} color={Colors.textSecondary} />
  </TouchableOpacity>
)

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.surface,
    ...clayShadow,
  },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.background,
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.error,
  },
  badgeText: {
    ...typography.small,
    fontSize: 10,
    lineHeight: 12,
    color: Colors.surface,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
  },
  text: {
    flex: 1,
  },
  title: {
    ...typography.bodyBold,
  },
  subtitle: {
    ...typography.caption,
  },
})
