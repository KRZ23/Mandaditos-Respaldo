import React, { useCallback } from 'react'
import { View, Text, FlatList, TouchableOpacity, RefreshControl, StyleSheet } from 'react-native'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { useOrderStore } from '../../store/orderStore'
import { OrderStatusBadge } from '../../components/OrderStatusBadge'
import { EmptyState } from '../../components/EmptyState'
import { Colors } from '../../theme/colors'
import { clay, typography, clayShadow, clayPrimaryShadow } from '../../theme/claymorphism'
import { formatCurrency } from '../../utils'
import type { Order } from '../../types'
import type { ClientTabParamList } from '../../types/navigation'
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs'

type HomeNavProp = BottomTabNavigationProp<ClientTabParamList, 'Home'>

export const HomeScreen = () => {
  const { orders, isLoading, fetchOrders } = useOrderStore()
  const navigation = useNavigation<HomeNavProp>()

  useFocusEffect(
    useCallback(() => {
      fetchOrders()
    }, [])
  )

  const renderOrder = useCallback(({ item }: { item: Order }) => (
    <TouchableOpacity
      style={styles.card}
      onPress={() => navigation.navigate('Tracking', { orderId: item.id })}
    >
      <View style={styles.cardHeader}>
        <View style={styles.badgeRow}>
          <OrderStatusBadge status={item.status} />
          {item.paymentStatus !== 'paid' && (
            <View style={styles.paymentBadge}>
              <Ionicons name="card-outline" size={12} color={Colors.error} />
              <Text style={styles.paymentBadgeText}>Pago pendiente</Text>
            </View>
          )}
        </View>
        <Text style={styles.amount}>{formatCurrency(item.estimatedBudget)}</Text>
      </View>
      <View style={styles.cardBody}>
        <Text style={styles.itemDescription} numberOfLines={1}>{item.itemDescription}</Text>
        <View style={styles.row}>
          <Ionicons name="location-outline" size={16} color={Colors.mapDelivery} />
          <Text style={styles.address}>{item.deliveryAddress}</Text>
        </View>
        <View style={styles.row}>
          <Ionicons name="card-outline" size={16} color={Colors.textSecondary} />
          <Text style={styles.costText}>Presupuesto: {formatCurrency(item.estimatedBudget)}</Text>
        </View>
      </View>
    </TouchableOpacity>
  ), [])

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Mis Mandados</Text>
      </View>

      {orders.length === 0 && !isLoading ? (
        <EmptyState
          icon="basket-outline"
          title="No tienes mandados activos"
          subtitle="Crea un nuevo mandado para empezar"
        />
      ) : (
        <FlatList
          data={orders}
          keyExtractor={(item) => item.id}
          renderItem={renderOrder}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={isLoading}
              onRefresh={fetchOrders}
              tintColor={Colors.primary}
            />
          }
        />
      )}

      <TouchableOpacity
        style={styles.fab}
        onPress={() => navigation.navigate('CreateErrand')}
      >
        <Ionicons name="add" size={28} color="#FFFFFF" />
      </TouchableOpacity>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    paddingTop: 60,
    paddingHorizontal: 20,
    paddingBottom: 20,
    backgroundColor: Colors.surface,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    ...clayShadow,
  },
  title: {
    ...typography.headline,
  },
  list: {
    padding: 16,
    paddingBottom: 100,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 20,
    padding: 16,
    marginBottom: 12,
    ...clayShadow,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  paymentBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.error + '20',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  paymentBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.error,
  },
  amount: {
    ...typography.bodyBold,
    color: Colors.primary,
  },
  cardBody: {
    gap: 8,
  },
  itemDescription: {
    ...typography.bodyBold,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  address: {
    fontSize: 14,
    color: Colors.textPrimary,
    flex: 1,
  },
  costText: {
    fontSize: 13,
    color: Colors.textSecondary,
  },
  fab: {
    ...clay.fab,
  },
})
