import React, { useCallback } from 'react'
import { View, Text, FlatList, TouchableOpacity, RefreshControl, StyleSheet } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { useShallow } from 'zustand/react/shallow'
import { useOrderStore, selectErrandOrders, isTrackable } from '../../store/orderStore'
import { useErrandDraftStore } from '../../store/errandDraftStore'
import { useHiddenOrdersStore } from '../../store/hiddenOrdersStore'
import { useChatStore } from '../../store/chatStore'
import { OrderStatusBadge } from '../../components/OrderStatusBadge'
import { OrderActionsSheet } from '../../components/OrderActionsSheet'
import { EmptyState } from '../../components/EmptyState'
import { Colors } from '../../theme/colors'
import { typography, clayShadow } from '../../theme/claymorphism'
import { formatCurrency } from '../../utils'
import type { Order } from '../../types'
import type { ClientTabParamList } from '../../types/navigation'
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs'
import type { DrawerNavigationProp } from '@react-navigation/drawer'

type MyErrandsNavProp = BottomTabNavigationProp<ClientTabParamList, 'MyErrands'>

export const MyErrandsScreen = () => {
  const insets = useSafeAreaInsets()
  const drawerNav = useNavigation<DrawerNavigationProp<ClientTabParamList>>()
  // `useShallow` es obligatorio: el selector filtra y devuelve un array nuevo
  // en cada llamada, y sin comparación shallow Zustand entra en bucle de renders.
  const allOrders = useOrderStore(useShallow(selectErrandOrders))
  const hiddenIds = useHiddenOrdersStore(useShallow((s) => s.hiddenIds))
  const hide = useHiddenOrdersStore((s) => s.hide)
  const showAll = useHiddenOrdersStore((s) => s.showAll)

  // El conteo sale de los pedidos que existen, no del largo de `hiddenIds`: ahí
  // pueden quedar ids de mandados que el servidor ya no devuelve, y el botón
  // ofrecería mostrar cosas que no van a aparecer.
  const orders = React.useMemo(
    () => allOrders.filter((o) => !hiddenIds.includes(o.id)),
    [allOrders, hiddenIds],
  )
  const hiddenCount = allOrders.length - orders.length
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

  // Qué mandado tiene la hoja de acciones abierta.
  const [actionsOrder, setActionsOrder] = React.useState<Order | null>(null)
  // Un fallo al eliminar hay que decirlo, y la hoja ya se cerró. Va como aviso
  // en la propia lista en vez de un `Alert` del sistema, por lo mismo que la
  // hoja: que no aparezca una caja de Android en medio de la app.
  const [deleteError, setDeleteError] = React.useState<string | null>(null)

  const deleteOrder = useCallback(
    async (order: Order) => {
      setDeleteError(null)
      const ok = await updateOrderStatus(order.id, 'CANCELLED')
      if (!ok) {
        setDeleteError('No se pudo eliminar el mandado. Revisa tu conexión e inténtalo de nuevo.')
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
   * Mantener presionado un mandado abre lo que se puede hacer con él.
   *
   * Existe para los que quedan colgados: cerrar la app durante la espera deja
   * un mandado vivo en el servidor, y el único camino para darlo de baja era
   * volver a la pantalla de espera y cancelar desde ahí.
   */
  const handleLongPress = useCallback((order: Order) => setActionsOrder(order), [])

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
        <TouchableOpacity
          style={styles.menuButton}
          onPress={() => drawerNav.openDrawer()}
        >
          <Ionicons name="menu" size={24} color={Colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.title}>Mis Mandados</Text>
        {/* Un gesto que nadie anuncia es un gesto que nadie usa. Solo se
            muestra si hay algo sobre lo que mantener presionado. */}
        {orders.length > 0 && (
          <Text style={styles.headerHint}>
            Mantén presionado un mandado para eliminarlo u ocultarlo
          </Text>
        )}
        {/* Ocultar sin forma de deshacer sería una trampa. */}
        {hiddenCount > 0 && (
          <TouchableOpacity style={styles.showHiddenButton} onPress={showAll}>
            <Ionicons name="eye-outline" size={16} color={Colors.primary} />
            <Text style={styles.showHiddenText}>
              Mostrar {hiddenCount} {hiddenCount === 1 ? 'oculto' : 'ocultos'}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {deleteError && (
        <TouchableOpacity style={styles.errorBanner} onPress={() => setDeleteError(null)}>
          <Ionicons name="warning-outline" size={16} color={Colors.error} />
          <Text style={styles.errorText}>{deleteError}</Text>
          <Ionicons name="close" size={16} color={Colors.error} />
        </TouchableOpacity>
      )}

      {orders.length === 0 && !isLoading ? (
        <EmptyState
          icon="basket-outline"
          // Distinta cosa que no tener mandados: los hay, están ocultos, y el
          // botón de arriba los trae de vuelta.
          title={hiddenCount > 0 ? 'Nada a la vista' : 'No tienes mandados activos'}
          subtitle={
            hiddenCount > 0
              ? 'Todos tus mandados están ocultos en este teléfono'
              : 'Elige un punto en el mapa desde Inicio para pedir uno'
          }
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

      <OrderActionsSheet
        order={actionsOrder}
        onClose={() => setActionsOrder(null)}
        onDelete={(order) => void deleteOrder(order)}
        onHide={(order) => hide(order.id)}
      />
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
  menuButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  title: {
    ...typography.headline,
  },
  headerHint: {
    ...typography.small,
    color: Colors.textDisabled,
    marginTop: 4,
  },
  showHiddenButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: Colors.primary + '18',
  },
  showHiddenText: {
    ...typography.small,
    fontWeight: '700',
    color: Colors.primary,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: Colors.error + '18',
  },
  errorText: {
    ...typography.small,
    color: Colors.error,
    flex: 1,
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
