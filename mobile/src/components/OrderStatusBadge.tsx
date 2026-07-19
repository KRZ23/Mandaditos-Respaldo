import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Colors } from '../theme/colors'
import type { OrderStatus } from '../types'

const STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING_ASSIGNMENT: 'Pendiente',
  ASSIGNED: 'Asignado',
  PURCHASING: 'Comprando',
  IN_TRANSIT: 'En Camino',
  DELIVERED: 'Entregado',
  COMPLETED_CONFIRMED: 'Completado',
  CANCELLED: 'Cancelado',
}

const STATUS_COLORS: Record<OrderStatus, string> = {
  PENDING_ASSIGNMENT: Colors.textSecondary,
  ASSIGNED: Colors.info,
  PURCHASING: Colors.info,
  IN_TRANSIT: Colors.warning,
  DELIVERED: Colors.success,
  COMPLETED_CONFIRMED: Colors.success,
  CANCELLED: Colors.error,
}

interface OrderStatusBadgeProps {
  status: OrderStatus
}

export const OrderStatusBadge = ({ status }: OrderStatusBadgeProps) => {
  const color = STATUS_COLORS[status]
  return (
    <View style={[styles.badge, { backgroundColor: color + '20', borderColor: color }]}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={[styles.label, { color }]}>{STATUS_LABELS[status]}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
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
    fontWeight: '600',
  },
})
