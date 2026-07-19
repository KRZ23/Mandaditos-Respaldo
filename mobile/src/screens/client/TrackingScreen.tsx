import React from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps'
import { useOrderStore } from '../../store/orderStore'
import { useClientTracking } from '../../hooks/useClientTracking'
import { EmptyState } from '../../components/EmptyState'
import { Colors } from '../../theme/colors'
import { formatCurrency } from '../../utils'
import type { OrderStatus } from '../../types'

const PIURA_REGION = {
  latitude: -5.1941,
  longitude: -80.6327,
  latitudeDelta: 0.02,
  longitudeDelta: 0.02,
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
  const { activeOrder, updateOrderStatus, isLoading, orders } = useOrderStore()
  const order = activeOrder || orders[orders.length - 1]

  const { driverLocation, driverInfo, connectionStatus, lastUpdateAgo, route, currentStep } = useClientTracking(
    !!order && order.status !== 'COMPLETED_CONFIRMED' && order.status !== 'CANCELLED',
    order?.status ?? 'PENDING_ASSIGNMENT',
  )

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
    updateOrderStatus(order.id, 'COMPLETED_CONFIRMED')
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Seguimiento</Text>
        <Text style={styles.subtitle}>{order.itemDescription}</Text>
      </View>

      <View style={styles.mapContainer}>
        <MapView
          style={styles.map}
          provider={PROVIDER_GOOGLE}
          initialRegion={PIURA_REGION}
          region={driverLocation ? {
            latitude: driverLocation.latitude,
            longitude: driverLocation.longitude,
            latitudeDelta: 0.015,
            longitudeDelta: 0.015,
          } : PIURA_REGION}
        >
          <Marker
            coordinate={{
              latitude: order.pickupAddress.includes('Mercado') ? -5.1941 : -5.1945,
              longitude: order.pickupAddress.includes('Mercado') ? -80.6327 : -80.6330,
            }}
            title="Compra"
            pinColor={Colors.mapStore}
          />
          <Marker
            coordinate={{
              latitude: order.deliveryAddress.includes('Calle') ? -5.2015 : -5.2000,
              longitude: order.deliveryAddress.includes('Calle') ? -80.6420 : -80.6400,
            }}
            title="Entrega"
            pinColor={Colors.mapDelivery}
          />
          {driverLocation && (
            <Marker
              coordinate={driverLocation}
              title={`${driverInfo?.firstName ?? 'Repartidor'} ${driverInfo?.lastName ?? ''}`}
              description="En camino"
              pinColor={Colors.primary}
            />
          )}
          {route.length > 0 && currentStep > 0 && (
            <Polyline
              coordinates={route.slice(0, currentStep + 1)}
              strokeColor={Colors.primary}
              strokeWidth={3}
            />
          )}
        </MapView>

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
                  <Ionicons name="checkmark" size={14} color={Colors.textPrimary} />
                ) : (
                  <Text style={[styles.stepNumber, { color: Colors.textPrimary }]}>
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
          <Ionicons name="checkmark-circle-outline" size={24} color={Colors.textPrimary} />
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
    paddingBottom: 16,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  subtitle: {
    fontSize: 14,
    color: Colors.textSecondary,
    marginTop: 4,
  },
  mapContainer: {
    height: 240,
    margin: 16,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Colors.border,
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
    backgroundColor: Colors.surface + 'E6',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  connectionText: {
    fontSize: 12,
    fontWeight: '600',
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
    backgroundColor: Colors.surface + 'E6',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    gap: 8,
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
    borderWidth: 1.5,
    borderColor: Colors.background,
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
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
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
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  driverName: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  driverLabel: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginLeft: 'auto',
  },
  infoCard: {
    backgroundColor: Colors.surface,
    margin: 16,
    marginTop: 8,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 10,
  },
  infoTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.textPrimary,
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
    borderRadius: 12,
  },
  confirmButtonText: {
    color: Colors.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  completedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginHorizontal: 16,
    paddingVertical: 16,
    borderRadius: 12,
    backgroundColor: Colors.success + '20',
    borderWidth: 1,
    borderColor: Colors.success,
  },
  completedText: {
    color: Colors.success,
    fontSize: 16,
    fontWeight: '700',
  },
})
