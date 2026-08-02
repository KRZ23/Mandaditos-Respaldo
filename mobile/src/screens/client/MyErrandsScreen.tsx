import React, { useCallback } from 'react'
import { View, Text, FlatList, TouchableOpacity, RefreshControl, StyleSheet, Alert } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { useShallow } from 'zustand/react/shallow'
import { useOrderStore, selectVisibleOrders, isTrackable } from '../../store/orderStore'
import { useErrandDraftStore } from '../../store/errandDraftStore'
import { useChatStore } from '../../store/chatStore'
import { OrderStatusBadge } from '../../components/OrderStatusBadge'
import { EmptyState } from '../../components/EmptyState'
import { Colors } from '../../theme/colors'
import { typography, clayShadow } from '../../theme/claymorphism'
import { formatCurrency } from '../../utils'
import type { Order, OrderStatus } from '../../types'
import type { ClientTabParamList } from '../../types/navigation'
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs'

type MyErrandsNavProp = BottomTabNavigationProp<ClientTabParamList, 'MyErrands'>

/**
 * Por qué no se puede eliminar un mandado, según dónde esté.
 *
 * El backend solo acepta cancelar desde `PENDING_ASSIGNMENT` y `ASSIGNED`: a
 * partir de `PICKED_UP` el repartidor ya tiene el encargo encima, y anularlo
 * ahí no es un cambio de estado, es una disputa. La app dice lo mismo en vez de
 * ofrecer un botón que el servidor va a rechazar.
 */
const BLOQUEO_POR_ESTADO: Partial<Record<OrderStatus, string>> = {
  PICKED_UP: 'El repartidor ya tiene tu encargo. Escríbele por el chat para resolverlo.',
  IN_TRANSIT: 'Tu encargo va en camino. Escríbele al repartidor por el chat.',
  DELIVERED: 'Ya fue entregado. Confírmalo desde el seguimiento.',
  COMPLETED_CONFIRMED: 'Los mandados completados quedan en tu historial.',
}

export const MyErrandsScreen = () => {
  const insets = useSafeAreaInsets()
  // `useShallow` es obligatorio: el selector filtra y devuelve un array nuevo
  // en cada llamada, y sin comparación shallow Zustand entra en bucle de renders.
  const orders = useOrderStore(useShallow(selectVisibleOrders))
  const isLoading = useOrderStore((s) => s.isLoading)
  const fetchOrders = useOrderStore((s) => s.fetchOrders)
  const updateOrderStatus = useOrderStore((s) => s.updateOrderStatus)
  const navigation = useNavigation<MyErrandsNavProp>()
  // El objeto del store, no un derivado: `useShallow` compara sus claves y solo
  // re-renderiza cuando cambia algún contador.
  const unreadByOrder = useChatStore(useShallow((s) => s.unreadByOrder))

  useFocusEffect(
    useCallback(() => {
      fetchOrders()
    }, [])
  )

  const deleteOrder = useCallback(
    async (order: Order) => {
      const ok = await updateOrderStatus(order.id, 'CANCELLED')
      if (!ok) {
        Alert.alert('No se pudo eliminar', 'Revisa tu conexión e inténtalo de nuevo.')
        return
      }
      // Si el que se eliminó era el que estaba esperando repartidor, el borrador
      // tiene que soltarlo: si no, volver a Inicio revive la pantalla de espera
      // de un mandado que el servidor ya borró.
      const draft = useErrandDraftStore.getState()
      if (draft.searchingOrderId === order.id) draft.reset()
    },
    [updateOrderStatus],
  )

  /**
   * Mantener presionado un mandado ofrece eliminarlo.
   *
   * Existe para los que quedan colgados: cerrar la app durante la espera deja
   * un mandado vivo en el servidor, y el único camino para darlo de baja era
   * volver a la pantalla de espera y cancelar desde ahí.
   */
  const handleLongPress = useCallback(
    (order: Order) => {
      const bloqueo = BLOQUEO_POR_ESTADO[order.status]
      if (bloqueo) {
        Alert.alert('No se puede eliminar', bloqueo)
        return
      }

      Alert.alert(
        'Eliminar mandado',
        order.status === 'ASSIGNED'
          ? 'Ya hay un repartidor asignado: se le avisará que lo cancelaste. Esta acción no se puede deshacer.'
          : 'Todavía no lo tomó nadie. Se eliminará y no se te cobrará nada.',
        [
          { text: 'Volver', style: 'cancel' },
          { text: 'Eliminar', style: 'destructive', onPress: () => void deleteOrder(order) },
        ],
      )
    },
    [deleteOrder],
  )

  const renderOrder = useCallback(({ item }: { item: Order }) => (
    <TouchableOpacity
      style={styles.card}
      onPress={() => navigation.navigate('Tracking', { orderId: item.id })}
      onLongPress={() => handleLongPress(item)}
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
        <Text style={styles.amount}>{formatCurrency(item.deliveryFee)}</Text>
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
          <Text style={styles.costText}>Tarifa: {formatCurrency(item.deliveryFee)}</Text>
        </View>
      </View>
      {/* Tocar la tarjeta siempre abrió el seguimiento, pero nada lo decía.
          Ahora que el seguimiento no tiene pestaña, esta es una de las dos
          formas de volver a él: tiene que verse. */}
      {isTrackable(item) && (
        <View style={styles.trackRow}>
          <Ionicons name="locate-outline" size={16} color={Colors.primary} />
          <Text style={styles.trackText}>Seguir en vivo</Text>
          {/* El contador de mensajes vivía en la pestaña de Seguimiento, que ya
              no existe. Sin esto, un mensaje del repartidor no se anunciaba en
              ningún lado hasta abrir el chat. */}
          {(unreadByOrder[item.id] ?? 0) > 0 && (
            <View style={styles.unreadBadge}>
              <Text style={styles.unreadText}>
                {unreadByOrder[item.id] > 9 ? '9+' : unreadByOrder[item.id]}
              </Text>
            </View>
          )}
          <Ionicons name="chevron-forward" size={16} color={Colors.primary} />
        </View>
      )}
    </TouchableOpacity>
  ), [unreadByOrder, handleLongPress, navigation])

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
        <Text style={styles.title}>Mis Mandados</Text>
        {/* Un gesto que nadie anuncia es un gesto que nadie usa. Solo se
            muestra si hay algo que eliminar. */}
        {orders.length > 0 && (
          <Text style={styles.headerHint}>Mantén presionado un mandado para eliminarlo</Text>
        )}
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
  headerHint: {
    ...typography.small,
    color: Colors.textDisabled,
    marginTop: 4,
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
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  trackText: {
    ...typography.bodyBold,
    flex: 1,
    color: Colors.primary,
  },
  unreadBadge: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.error,
  },
  unreadText: {
    fontSize: 10,
    lineHeight: 12,
    fontWeight: '700',
    color: Colors.surface,
  },
})
