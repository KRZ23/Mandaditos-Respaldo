import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Colors, legible } from '../theme/colors'
import { radius } from '../theme/claymorphism'
import type { OrderStatus } from '../types'

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PREPARING: 'En preparación',
  PENDING_ASSIGNMENT: 'Pendiente',
  ASSIGNED: 'Asignado',
  PICKED_UP: 'Recogido',
  IN_TRANSIT: 'En Camino',
  DELIVERED: 'Entregado',
  COMPLETED_CONFIRMED: 'Completado',
  CANCELLED: 'Cancelado',
}

const STATUS_COLORS: Record<OrderStatus, string> = {
  PREPARING: Colors.warning,
  PENDING_ASSIGNMENT: Colors.warning,
  ASSIGNED: Colors.info,
  PICKED_UP: Colors.info,
  IN_TRANSIT: Colors.primary,
  DELIVERED: Colors.success,
  COMPLETED_CONFIRMED: Colors.success,
  CANCELLED: Colors.error,
}

interface OrderStatusBadgeProps {
  status: OrderStatus
  label?: string
}

export const OrderStatusBadge = ({ status, label }: OrderStatusBadgeProps) => {
  const color = STATUS_COLORS[status]
  return (
    <View style={[styles.badge, { backgroundColor: color + '20' }]}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={[styles.label, { color: legible(color) }]}>{label ?? ORDER_STATUS_LABELS[status]}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
    alignSelf: 'flex-start',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 6,
  },
  label: {
    fontSize: 12,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '600',
  },
})
