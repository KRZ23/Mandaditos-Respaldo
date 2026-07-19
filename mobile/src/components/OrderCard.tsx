import React from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { clay, clayShadow, clayPrimaryShadow, radius, spacing } from '../theme/claymorphism'
import { formatCurrency, formatDistance } from '../utils'
import type { Order } from '../types'

interface OrderCardProps {
  order: Order
  onAccept?: (orderId: string) => void
  showAccept?: boolean
  distance?: number
}

export const OrderCard = ({ order, onAccept, showAccept, distance }: OrderCardProps) => {
  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.storeBadge}>
          <Ionicons name="storefront-outline" size={16} color={Colors.mapStore} />
          <Text style={styles.badgeText}>Compra en tienda</Text>
        </View>
        {distance !== undefined && (
          <View style={styles.distanceBadge}>
            <Ionicons name="navigate-outline" size={14} color={Colors.warning} />
            <Text style={styles.distanceText}>{formatDistance(distance)}</Text>
          </View>
        )}
      </View>

      <Text style={styles.description} numberOfLines={2}>
        {order.itemDescription}
      </Text>

      <View style={styles.addressSection}>
        <View style={styles.addressRow}>
          <View style={[styles.addressDot, { backgroundColor: Colors.mapStore }]} />
          <Text style={styles.addressText} numberOfLines={1}>{order.pickupAddress}</Text>
        </View>
        <View style={styles.addressLine} />
        <View style={styles.addressRow}>
          <View style={[styles.addressDot, { backgroundColor: Colors.mapDelivery }]} />
          <Text style={styles.addressText} numberOfLines={1}>{order.deliveryAddress}</Text>
        </View>
      </View>

      <View style={styles.footer}>
        <View>
          <Text style={styles.payLabel}>Pago estimado</Text>
          <Text style={styles.payAmount}>{formatCurrency(order.deliveryFee)}</Text>
        </View>
        {showAccept && onAccept && (
          <TouchableOpacity style={styles.acceptButton} onPress={() => onAccept(order.id)}>
            <Ionicons name="checkmark-circle" size={20} color={Colors.textPrimary} />
            <Text style={styles.acceptText}>Aceptar</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: 12,
    ...clayShadow,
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
    backgroundColor: Colors.mapStore + '20',
    borderRadius: radius.sm,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.mapStore,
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
    fontWeight: '600',
    color: Colors.warning,
  },
  description: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.textPrimary,
    marginBottom: 12,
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
  addressLine: {
    width: 2,
    height: 16,
    backgroundColor: Colors.border,
    marginLeft: 3,
  },
  addressText: {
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
    fontSize: 12,
    color: Colors.textDisabled,
  },
  payAmount: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.success,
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
    fontWeight: '700',
    color: '#FFFFFF',
  },
})
