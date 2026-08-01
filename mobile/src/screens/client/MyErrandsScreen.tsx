import React, { useCallback } from 'react'
import { View, Text, FlatList, TouchableOpacity, RefreshControl, StyleSheet } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { useShallow } from 'zustand/react/shallow'
import { useOrderStore, selectVisibleOrders } from '../../store/orderStore'
import { OrderStatusBadge } from '../../components/OrderStatusBadge'
import { EmptyState } from '../../components/EmptyState'
import { Colors } from '../../theme/colors'
import { typography, clayShadow } from '../../theme/claymorphism'
import { formatCurrency } from '../../utils'
import type { Order } from '../../types'
import type { ClientTabParamList } from '../../types/navigation'
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs'

type MyErrandsNavProp = BottomTabNavigationProp<ClientTabParamList, 'MyErrands'>

export const MyErrandsScreen = () => {
  const insets = useSafeAreaInsets()
  // `useShallow` es obligatorio: el selector filtra y devuelve un array nuevo
  // en cada llamada, y sin comparación shallow Zustand entra en bucle de renders.
  const orders = useOrderStore(useShallow(selectVisibleOrders))
  const isLoading = useOrderStore((s) => s.isLoading)
  const fetchOrders = useOrderStore((s) => s.fetchOrders)
  const navigation = useNavigation<MyErrandsNavProp>()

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
          {/* Las direcciones de Nominatim traen distrito, región, código postal
              y país: sin límite ocupan tres o cuatro líneas y descuadran la tarjeta. */}
          <Text style={styles.address} numberOfLines={2}>{item.deliveryAddress}</Text>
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
      <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
        <Text style={styles.title}>Mis Mandados</Text>
      </View>

      {orders.length === 0 && !isLoading ? (
        <EmptyState
          icon="basket-outline"
          title="No tienes mandados activos"
          subtitle="Elige un punto en el mapa desde Inicio para pedir uno"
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
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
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
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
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
  costText: {
    fontSize: 13,
    color: Colors.textSecondary,
  },
})
