import React, { useRef, useEffect } from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { useRoute, type RouteProp } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import {
  MAPS_ENABLED,
  MapFallback,
  MapView,
  Camera,
  Marker,
  MapPin,
  RoutePolyline,
  MAP_STYLE_URL,
  toLngLat,
  fitCameraToPoints,
  type CameraRef,
} from '../../components/MapViewSafe'
import { useOrderStore } from '../../store/orderStore'
import { useClientTracking } from '../../hooks/useClientTracking'
import { EmptyState } from '../../components/EmptyState'
import { Colors } from '../../theme/colors'
import { typography, spacing, radius, clayShadow, clayPrimaryShadow } from '../../theme/claymorphism'
import { formatCurrency } from '../../utils'
import type { OrderStatus, Coordinates } from '../../types'
import type { ClientTabParamList } from '../../types/navigation'

type TrackingRouteProp = RouteProp<ClientTabParamList, 'Tracking'>

const PIURA_REGION: Coordinates = {
  latitude: -5.1941,
  longitude: -80.6327,
}

const STEPS: OrderStatus[] = ['PENDING_ASSIGNMENT', 'ASSIGNED', 'IN_TRANSIT', 'DELIVERED']

const STATUS_ORDER: Record<OrderStatus, number> = {
  PENDING_ASSIGNMENT: 0,
  ASSIGNED: 1,
  PURCHASING: 1,
  IN_TRANSIT: 2,
  DELIVERED: 3,
  COMPLETED_CONFIRMED: 3,
  CANCELLED: -1,
}

const STEP_LABELS = ['Pendiente', 'Asignado', 'En Camino', 'Entregado']

const CONNECTION_MESSAGES: Record<string, { label: string; color: string; icon: keyof typeof Ionicons.glyphMap }> = {
  connected: { label: 'En vivo', color: Colors.success, icon: 'radio-outline' },
  disconnected: { label: 'Desconectado', color: Colors.textDisabled, icon: 'radio-outline' },
}

export const TrackingScreen = () => {
  const { activeOrder, confirmDelivery, isLoading, orders } = useOrderStore()
  const navRoute = useRoute<TrackingRouteProp>()
  const requestedOrderId = navRoute.params?.orderId
  const order = (requestedOrderId && orders.find((o) => o.id === requestedOrderId)) || activeOrder || orders[orders.length - 1]

  const { driverLocation, driverInfo, connectionStatus, lastUpdateAgo, route, currentStep } = useClientTracking(order)

  const cameraRef = useRef<CameraRef>(null)

  const pickupCoords: Coordinates | null =
    order?.pickupLat != null && order?.pickupLng != null
      ? { latitude: order.pickupLat, longitude: order.pickupLng }
      : null
  const deliveryCoords: Coordinates | null =
    order?.deliveryLat != null && order?.deliveryLng != null
      ? { latitude: order.deliveryLat, longitude: order.deliveryLng }
      : null

  // Con repartidor en vivo seguimos su posición; si no, encuadramos el
  // trayecto completo (compra → entrega) en vez de quedarnos en un punto fijo.
  useEffect(() => {
    if (driverLocation) {
      cameraRef.current?.easeTo({ center: toLngLat(driverLocation), duration: 500 })
      return
    }

    const points = [pickupCoords, deliveryCoords].filter((p): p is Coordinates => p !== null)
    fitCameraToPoints(cameraRef.current, points)
  }, [
    driverLocation,
    pickupCoords?.latitude,
    pickupCoords?.longitude,
    deliveryCoords?.latitude,
    deliveryCoords?.longitude,
  ])

  if (!order) {
    return (
      <View style={styles.container}>
        <EmptyState
          icon="locate-outline"
          title="Sin pedido activo"
          subtitle="Crea un mandado para ver su seguimiento aquí"
        />
      </View>
    )
  }

  const currentStepIndex = STATUS_ORDER[order.status]
  const isDelivered = order.status === 'DELIVERED'
  const isCompleted = order.status === 'COMPLETED_CONFIRMED'
  const connInfo = CONNECTION_MESSAGES[connectionStatus]
  const hasDriver = currentStepIndex >= 1 && !isCompleted

  const handleConfirm = () => {
    confirmDelivery(order.id)
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Seguimiento</Text>
        <Text style={styles.subtitle}>{order.itemDescription}</Text>
      </View>

      <View style={styles.mapContainer}>
        {MAPS_ENABLED ? (
          <MapView style={styles.map} mapStyle={MAP_STYLE_URL}>
            <Camera
              ref={cameraRef}
              initialViewState={{ center: toLngLat(pickupCoords ?? PIURA_REGION), zoom: 14 }}
            />
            {pickupCoords && (
              <Marker lngLat={toLngLat(pickupCoords)}>
                <MapPin color={Colors.mapStore} />
              </Marker>
            )}
            {deliveryCoords && (
              <Marker lngLat={toLngLat(deliveryCoords)}>
                <MapPin color={Colors.mapDelivery} />
              </Marker>
            )}
            {driverLocation && (
              <Marker lngLat={toLngLat(driverLocation)}>
                <MapPin color={Colors.primary} />
              </Marker>
            )}
            {route.length > 0 && currentStep > 0 && (
              <RoutePolyline coordinates={route.slice(0, currentStep + 1)} color={Colors.mapRoute} />
            )}
          </MapView>
        ) : (
          <MapFallback style={styles.map} />
        )}

        <View style={styles.connectionBadge}>
          <Ionicons name={connInfo.icon} size={14} color={connInfo.color} />
          <Text style={[styles.connectionText, { color: connInfo.color }]}>{connInfo.label}</Text>
          {lastUpdateAgo !== null && connectionStatus === 'connected' && (
            <Text style={styles.connectionAgo}>{lastUpdateAgo}s</Text>
          )}
        </View>

        <View style={styles.mapPinOverlay}>
          <View style={styles.pinItem}>
            <View style={[styles.pin, { backgroundColor: Colors.mapStore }]} />
            <Text style={styles.pinLabel}>Compra</Text>
          </View>
          <View style={styles.pinDivider} />
          <View style={styles.pinItem}>
            <View style={[styles.pin, { backgroundColor: Colors.mapDelivery }]} />
            <Text style={styles.pinLabel}>Entrega</Text>
          </View>
        </View>
      </View>

      <View style={styles.statusBar}>
        {STEPS.map((step, index) => (
          <React.Fragment key={step}>
            <View style={styles.stepContainer}>
              <View
                style={[
                  styles.stepCircle,
                  index <= currentStepIndex
                    ? { backgroundColor: Colors.primary }
                    : { backgroundColor: Colors.border },
                ]}
              >
                {index < currentStepIndex ? (
                  <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                ) : (
                  <Text style={[styles.stepNumber, { color: index <= currentStepIndex ? '#FFFFFF' : Colors.textPrimary }]}>
                    {index + 1}
                  </Text>
                )}
              </View>
              <Text
                style={[
                  styles.stepLabel,
                  index <= currentStepIndex
                    ? { color: Colors.textPrimary }
                    : { color: Colors.textDisabled },
                ]}
              >
                {STEP_LABELS[index]}
              </Text>
            </View>
            {index < STEPS.length - 1 && (
              <View
                style={[
                  styles.stepLine,
                  index < currentStepIndex
                    ? { backgroundColor: Colors.primary }
                    : { backgroundColor: Colors.border },
                ]}
              />
            )}
          </React.Fragment>
        ))}
      </View>

      {hasDriver && (
        <View style={styles.driverCard}>
          <Ionicons name="bicycle" size={20} color={Colors.primary} />
          <Text style={styles.driverName}>
            {driverInfo?.firstName} {driverInfo?.lastName}
          </Text>
          <Text style={styles.driverLabel}>Tu repartidor</Text>
        </View>
      )}

      <View style={styles.infoCard}>
        <Text style={styles.infoTitle}>Detalle del Pedido</Text>
        <View style={styles.infoRow}>
          <Ionicons name="card-outline" size={16} color={Colors.textSecondary} />
          <Text style={styles.infoLabel}>Presupuesto</Text>
          <Text style={styles.infoValue}>{formatCurrency(order.estimatedBudget)}</Text>
        </View>
        {order.actualProductCost !== undefined && (
          <View style={styles.infoRow}>
            <Ionicons name="receipt-outline" size={16} color={Colors.textSecondary} />
            <Text style={styles.infoLabel}>Costo real</Text>
            <Text style={styles.infoValue}>{formatCurrency(order.actualProductCost)}</Text>
          </View>
        )}
      </View>

      {isDelivered && !isCompleted && (
        <TouchableOpacity
          style={styles.confirmButton}
          onPress={handleConfirm}
          disabled={isLoading}
        >
          <Ionicons name="checkmark-circle-outline" size={24} color="#FFFFFF" />
          <Text style={styles.confirmButtonText}>
            {isLoading ? 'Confirmando...' : 'Confirmar Recibido'}
          </Text>
        </TouchableOpacity>
      )}

      {isCompleted && (
        <View style={styles.completedBanner}>
          <Ionicons name="checkmark-circle" size={24} color={Colors.success} />
          <Text style={styles.completedText}>Pedido completado</Text>
        </View>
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
  subtitle: {
    ...typography.caption,
    marginTop: 4,
  },
  mapContainer: {
    height: 240,
    margin: 16,
    borderRadius: 20,
    overflow: 'hidden',
    ...clayShadow,
  },
  map: {
    flex: 1,
  },
  connectionBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFFE6',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.full,
    ...clayShadow,
  },
  connectionText: {
    ...typography.small,
  },
  connectionAgo: {
    fontSize: 11,
    color: Colors.textDisabled,
  },
  mapPinOverlay: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFFE6',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.sm,
    gap: 8,
    ...clayShadow,
  },
  pinItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pin: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  pinLabel: {
    fontSize: 11,
    color: Colors.textPrimary,
    fontWeight: '500',
  },
  pinDivider: {
    width: 1,
    height: 12,
    backgroundColor: Colors.border,
  },
  statusBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    marginHorizontal: 16,
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    ...clayShadow,
  },
  stepContainer: {
    alignItems: 'center',
    gap: 6,
  },
  stepCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumber: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  stepLabel: {
    fontSize: 10,
    fontWeight: '500',
  },
  stepLine: {
    width: 32,
    height: 2,
    marginBottom: 22,
  },
  driverCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.surface,
    marginHorizontal: 16,
    marginTop: 8,
    padding: 14,
    borderRadius: radius.lg,
    ...clayShadow,
  },
  driverName: {
    ...typography.bodyBold,
  },
  driverLabel: {
    ...typography.small,
    marginLeft: 'auto',
  },
  infoCard: {
    backgroundColor: Colors.surface,
    margin: 16,
    marginTop: 8,
    padding: 16,
    borderRadius: radius.lg,
    ...clayShadow,
    gap: 10,
  },
  infoTitle: {
    ...typography.bodyBold,
    marginBottom: 4,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  infoLabel: {
    fontSize: 14,
    color: Colors.textSecondary,
    flex: 1,
  },
  infoValue: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  confirmButton: {
    backgroundColor: Colors.success,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginHorizontal: 16,
    paddingVertical: 16,
    borderRadius: radius.lg,
    ...clayPrimaryShadow,
  },
  confirmButtonText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
  completedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginHorizontal: 16,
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
