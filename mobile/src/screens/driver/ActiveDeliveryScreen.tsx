import React, { useCallback, useEffect, useState } from 'react'
import { View, Text, TouchableOpacity, ScrollView, Modal, StyleSheet } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useNavigation } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { DeliveryMap } from '../../components/DeliveryMap'
import { useOrderStore } from '../../store/orderStore'
import { orderService } from '../../services'
import { useDriverGps } from '../../hooks/useDriverGps'
import { useOfflineSync } from '../../hooks/useOfflineSync'
import { useTrackingSocket } from '../../hooks/useTrackingSocket'
import { useNavigationRoute } from '../../hooks/useNavigationRoute'
import { DeliveryStepIndicator } from '../../components/DeliveryStepIndicator'
import { ContactCard } from '../../components/ContactCard'
import { OfflineBanner } from '../../components/OfflineBanner'
import { EmptyState } from '../../components/EmptyState'
import { ReceiptCapture } from '../../components/ReceiptCapture'
import { Colors } from '../../theme/colors'
import { clay, typography, spacing, radius, clayShadow, clayPrimaryShadow } from '../../theme/claymorphism'
import { formatCurrency } from '../../utils'
import type { DeliveryStatus, Coordinates, PaymentMethod } from '../../types'
import type { DriverTabParamList } from '../../types/navigation'
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs'

const NEXT_ACTIONS: { status: DeliveryStatus; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { status: 'ASSIGNED', label: 'Llegué a la tienda', icon: 'storefront-outline' },
  { status: 'ARRIVED_TO_STORE', label: 'Producto comprado, en camino', icon: 'car-outline' },
  { status: 'IN_TRANSIT', label: 'Producto entregado', icon: 'checkmark-circle-outline' },
]

const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  YAPE: 'Yape',
  PLIN: 'Plin',
  TARJETA: 'Tarjeta',
  EFECTIVO: 'Efectivo',
}

const PAYMENT_METHOD_ICONS: Record<PaymentMethod, keyof typeof Ionicons.glyphMap> = {
  YAPE: 'wallet',
  PLIN: 'phone-portrait',
  TARJETA: 'card',
  EFECTIVO: 'cash',
}

export const ActiveDeliveryScreen = () => {
  const insets = useSafeAreaInsets()
  const { activeOrder, isLoading, updateDeliveryStatus, uploadReceipt } = useOrderStore()
  const { isConnected, enqueue } = useOfflineSync()
  const navigation = useNavigation<BottomTabNavigationProp<DriverTabParamList, 'ActiveDelivery'>>()
  const order = activeOrder

  const gpsActive = !!order && order.status !== 'DELIVERED' && order.status !== 'COMPLETED_CONFIRMED' && order.status !== 'CANCELLED'

  // Fase 8 (R1): tras reiniciar la app el activeOrder del store está vacío —
  // recuperar la entrega en curso del backend para que el chat/teléfono sigan
  // disponibles. Sin esto el repartidor se quedaba sin acceso a la conversación.
  useEffect(() => {
    const state = useOrderStore.getState()
    if (state.activeOrder || state.isLoading) return
    orderService.getDriverActive()
      .then((active) => {
        if (active) useOrderStore.getState().setActiveOrder(active)
      })
      .catch(() => {})
  }, [])

  const { reportLocation, reportStatus } = useTrackingSocket({
    orderId: order?.id,
    enabled: gpsActive,
    // El cliente canceló y el servidor borró la orden: fuera de la entrega.
    onOrderDeleted: useCallback(() => {
      useOrderStore.getState().setActiveOrder(null)
      navigation.navigate('Home')
    }, [navigation]),
  })

  const handleLocationChange = useCallback((coords: { latitude: number; longitude: number }) => {
    if (isConnected) return
    enqueue('GPS_COORDINATE', {
      latitude: coords.latitude,
      longitude: coords.longitude,
      timestamp: new Date().toISOString(),
    })
  }, [enqueue, isConnected])

  const handleSendLocation = useCallback((coords: { latitude: number; longitude: number }) => {
    reportLocation(coords.latitude, coords.longitude)
  }, [reportLocation])

  const { currentLocation, status: gpsStatus, route } = useDriverGps({
    isActive: gpsActive,
    orderId: order?.id,
    onLocationChange: handleLocationChange,
    sendLocation: handleSendLocation,
  })

  const [mapExpanded, setMapExpanded] = useState(false)

  const storeCoords: Coordinates | null =
    order?.pickupLat != null && order?.pickupLng != null
      ? { latitude: order.pickupLat, longitude: order.pickupLng }
      : null
  const deliveryCoords: Coordinates | null =
    order?.deliveryLat != null && order?.deliveryLng != null
      ? { latitude: order.deliveryLat, longitude: order.deliveryLng }
      : null

  // Antes de pasar por la tienda el repartidor va a comprar; después, a entregar.
  const headingToStore = order?.status === 'ASSIGNED' || order?.status === 'PENDING_ASSIGNMENT'

  // Tramo hacia la compra (ámbar): solo mientras no haya llegado a la tienda.
  const routeToStore = useNavigationRoute(
    headingToStore ? currentLocation : null,
    headingToStore ? storeCoords : null,
  )
  // Tramo hacia la entrega (teal): parte de la tienda mientras va a comprar, y
  // de la posición del repartidor una vez que ya salió con el producto.
  const routeToDelivery = useNavigationRoute(
    headingToStore ? storeCoords : currentLocation,
    deliveryCoords,
  )

  const mapProps = {
    storeCoords,
    deliveryCoords,
    currentLocation,
    trail: route,
    // Atenuado: acá lo importante son los tramos que faltan por recorrer.
    trailStyle: { color: Colors.textDisabled, width: 2, dashed: true },
    routeToStore,
    routeToDelivery,
  }

  if (!order) {
    return (
      <View style={styles.container}>
        <EmptyState
          icon="bicycle-outline"
          title="Sin entrega activa"
          subtitle="Acepta un pedido desde el inicio para verlo aquí"
        />
      </View>
    )
  }

  const deliveryStatus = ((): DeliveryStatus => {
    if (order.status === 'DELIVERED' || order.status === 'COMPLETED_CONFIRMED') return 'DELIVERED'
    if (order.status === 'IN_TRANSIT') return 'IN_TRANSIT'
    if (order.status === 'PURCHASING') return 'ARRIVED_TO_STORE'
    return 'ASSIGNED'
  })()

  const currentStepIndex = (() => {
    if (order.status === 'DELIVERED' || order.status === 'COMPLETED_CONFIRMED') return 3
    if (order.status === 'IN_TRANSIT') return 2
    if (order.status === 'PURCHASING') return 1
    return 0
  })()

  const currentAction = NEXT_ACTIONS[currentStepIndex]
  const needsPhoto = deliveryStatus === 'ARRIVED_TO_STORE'
  const isComplete = order.status === 'DELIVERED' || order.status === 'COMPLETED_CONFIRMED'

  const handleReceiptCaptured = (uri: string) => {
    uploadReceipt(order.id, uri)
  }

  const handleNext = () => {
    if (!currentAction) return

    if (!isConnected) {
      enqueue('STATUS_CHANGE', {
        orderId: order.id,
        status: currentAction.status,
        timestamp: new Date().toISOString(),
      })
      return
    }

    updateDeliveryStatus(order.id, currentAction.status)
    reportStatus(currentAction.status)
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
        <Text style={styles.title}>Entrega Activa</Text>
        <Text style={styles.subtitle}>{order.itemDescription}</Text>
      </View>

      <OfflineBanner isConnected={isConnected} />

      <DeliveryStepIndicator currentStatus={deliveryStatus} />

      <ContactCard orderId={order.id} status={order.status} />

      <View style={styles.mapContainer}>
        <DeliveryMap {...mapProps} />

        <TouchableOpacity
          style={styles.expandButton}
          onPress={() => setMapExpanded(true)}
          accessibilityLabel="Ver mapa en pantalla completa"
        >
          <Ionicons name="expand-outline" size={18} color={Colors.textPrimary} />
        </TouchableOpacity>

        <View style={[styles.gpsBadge, { backgroundColor: gpsStatus === 'connected' ? Colors.success + '20' : Colors.surface + 'E6', borderColor: gpsStatus === 'connected' ? Colors.success : Colors.border }]}>
          <Ionicons
            name={gpsStatus === 'connected' ? 'radio-outline' : 'radio-outline'}
            size={14}
            color={gpsStatus === 'connected' ? Colors.success : Colors.textDisabled}
          />
          <Text style={[styles.gpsText, { color: gpsStatus === 'connected' ? Colors.success : Colors.textDisabled }]}>
            {gpsStatus === 'connected' ? 'GPS activo' : 'GPS inactivo'}
          </Text>
        </View>
      </View>

      <Modal
        visible={mapExpanded}
        animationType="slide"
        onRequestClose={() => setMapExpanded(false)}
      >
        <View style={styles.fullscreenMap}>
          <DeliveryMap {...mapProps} />
          <TouchableOpacity
            style={styles.collapseButton}
            onPress={() => setMapExpanded(false)}
            accessibilityLabel="Cerrar mapa"
          >
            <Ionicons name="close" size={24} color={Colors.textPrimary} />
          </TouchableOpacity>
        </View>
      </Modal>

      <View style={styles.addressCard}>
        <View style={styles.addressRow}>
          <View style={[styles.dot, { backgroundColor: Colors.mapStore }]} />
          <View style={styles.addressContent}>
            <Text style={styles.addressLabel}>Compra</Text>
            <Text style={styles.addressText}>{order.pickupAddress}</Text>
          </View>
        </View>
        <View style={styles.addressDivider} />
        <View style={styles.addressRow}>
          <View style={[styles.dot, { backgroundColor: Colors.mapDelivery }]} />
          <View style={styles.addressContent}>
            <Text style={styles.addressLabel}>Entrega</Text>
            <Text style={styles.addressText}>{order.deliveryAddress}</Text>
          </View>
        </View>
      </View>

      <View style={styles.receiptCard}>
        <Text style={styles.receiptTitle}>Ticket de compra</Text>
        <Text style={styles.receiptAmount}>{formatCurrency(order.actualProductCost || order.estimatedBudget)}</Text>
        <View style={styles.paymentMethodRow}>
          <Ionicons
            name={PAYMENT_METHOD_ICONS[order.paymentMethod ?? 'EFECTIVO']}
            size={16}
            color={Colors.textSecondary}
          />
          <Text style={styles.paymentMethodText}>
            Pago: {PAYMENT_METHOD_LABELS[order.paymentMethod ?? 'EFECTIVO']}
          </Text>
        </View>
        {needsPhoto && (
          <ReceiptCapture
            onImageSelected={handleReceiptCaptured}
            hasImage={!!order.receiptImageUrl}
            imageUri={order.receiptImageUrl ?? undefined}
          />
        )}
      </View>

      {currentAction && !isComplete && (
        <TouchableOpacity
          style={styles.actionButton}
          onPress={handleNext}
          disabled={isLoading}
        >
          <Ionicons name={currentAction.icon} size={24} color={Colors.textPrimary} />
          <Text style={styles.actionText}>
            {isLoading ? 'Actualizando...' : currentAction.label}
          </Text>
        </TouchableOpacity>
      )}

      {isComplete && (
        <View style={styles.completedBanner}>
          <Ionicons name="checkmark-circle" size={28} color={Colors.success} />
          <Text style={styles.completedText}>Entrega completada</Text>
        </View>
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    paddingBottom: 40,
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
  subtitle: {
    ...typography.caption,
    marginTop: 4,
  },
  mapContainer: {
    height: 240,
    marginHorizontal: 16,
    marginTop: 8,
    borderRadius: 20,
    overflow: 'hidden',
    ...clayShadow,
  },
  expandButton: {
    position: 'absolute',
    top: 10,
    left: 10,
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: '#FFFFFFE6',
    alignItems: 'center',
    justifyContent: 'center',
    ...clayShadow,
  },
  fullscreenMap: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  collapseButton: {
    position: 'absolute',
    top: 50,
    left: 20,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFFF2',
    alignItems: 'center',
    justifyContent: 'center',
    ...clayShadow,
  },
  gpsBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  gpsText: {
    ...typography.small,
  },
  addressCard: {
    backgroundColor: Colors.surface,
    marginHorizontal: 16,
    marginTop: 16,
    padding: 16,
    borderRadius: radius.lg,
    ...clayShadow,
  },
  addressRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginTop: 4,
  },
  addressContent: {
    flex: 1,
    gap: 2,
  },
  addressLabel: {
    ...typography.small,
    fontWeight: '600',
  },
  addressText: {
    fontSize: 14,
    color: Colors.textPrimary,
  },
  addressDivider: {
    width: 2,
    height: 20,
    backgroundColor: Colors.border,
    marginLeft: 4,
    marginVertical: 6,
  },
  receiptCard: {
    backgroundColor: Colors.surface,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 16,
    borderRadius: radius.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    ...clayShadow,
  },
  receiptTitle: {
    ...typography.caption,
    flex: 1,
  },
  receiptAmount: {
    ...typography.bodyBold,
  },
  paymentMethodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  paymentMethodText: {
    ...typography.caption,
    color: Colors.textSecondary,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.primary,
    marginHorizontal: 16,
    marginTop: 16,
    paddingVertical: 16,
    borderRadius: radius.lg,
    ...clayPrimaryShadow,
  },
  actionText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
  completedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 16,
    paddingVertical: 16,
    borderRadius: radius.lg,
    backgroundColor: '#00BFA618',
    ...clayShadow,
  },
  completedText: {
    ...typography.bodyBold,
    color: Colors.success,
  },
})
