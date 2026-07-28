import React, { useCallback } from 'react'
import { View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { MAPS_ENABLED, MapFallback } from '../../components/MapViewSafe'
import { useOrderStore } from '../../store/orderStore'
import { useDriverGps } from '../../hooks/useDriverGps'
import { useOfflineSync } from '../../hooks/useOfflineSync'
import { useTrackingSocket } from '../../hooks/useTrackingSocket'
import { DeliveryStepIndicator } from '../../components/DeliveryStepIndicator'
import { OfflineBanner } from '../../components/OfflineBanner'
import { EmptyState } from '../../components/EmptyState'
import { ReceiptCapture } from '../../components/ReceiptCapture'
import { Colors } from '../../theme/colors'
import { clay, typography, spacing, radius, clayShadow, clayPrimaryShadow } from '../../theme/claymorphism'
import { formatCurrency } from '../../utils'
import type { DeliveryStatus } from '../../types'

const MapView = MAPS_ENABLED
  ? require('react-native-maps').default
  : null
const Marker = MAPS_ENABLED ? require('react-native-maps').Marker : null
const Polyline = MAPS_ENABLED ? require('react-native-maps').Polyline : null
const PROVIDER_GOOGLE = MAPS_ENABLED ? require('react-native-maps').PROVIDER_GOOGLE : null

const PIURA_REGION = {
  latitude: -5.1941,
  longitude: -80.6327,
  latitudeDelta: 0.02,
  longitudeDelta: 0.02,
}

const NEXT_ACTIONS: { status: DeliveryStatus; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { status: 'ASSIGNED', label: 'Llegué a la tienda', icon: 'storefront-outline' },
  { status: 'ARRIVED_TO_STORE', label: 'Producto comprado, en camino', icon: 'car-outline' },
  { status: 'IN_TRANSIT', label: 'Producto entregado', icon: 'checkmark-circle-outline' },
]

export const ActiveDeliveryScreen = () => {
  const { activeOrder, isLoading, updateDeliveryStatus, uploadReceipt } = useOrderStore()
  const { isConnected, enqueue } = useOfflineSync()
  const order = activeOrder

  const gpsActive = !!order && order.status !== 'DELIVERED' && order.status !== 'COMPLETED_CONFIRMED' && order.status !== 'CANCELLED'

  const { reportLocation, reportStatus } = useTrackingSocket({ orderId: order?.id, enabled: gpsActive })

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

  const storeCoords = {
    latitude: order.pickupLat ?? PIURA_REGION.latitude,
    longitude: order.pickupLng ?? PIURA_REGION.longitude,
  }
  const deliveryCoords = {
    latitude: order.deliveryLat ?? PIURA_REGION.latitude,
    longitude: order.deliveryLng ?? PIURA_REGION.longitude,
  }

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
      <View style={styles.header}>
        <Text style={styles.title}>Entrega Activa</Text>
        <Text style={styles.subtitle}>{order.itemDescription}</Text>
      </View>

      <OfflineBanner isConnected={isConnected} />

      <DeliveryStepIndicator currentStatus={deliveryStatus} />

      <View style={styles.mapContainer}>
        {MapView && Marker ? (
          <MapView
            style={styles.map}
            provider={PROVIDER_GOOGLE}
            initialRegion={PIURA_REGION}
            region={currentLocation ? {
              latitude: currentLocation.latitude,
              longitude: currentLocation.longitude,
              latitudeDelta: 0.015,
              longitudeDelta: 0.015,
            } : PIURA_REGION}
          >
            <Marker
              coordinate={storeCoords}
              title="Compra"
              pinColor={Colors.mapStore}
            />
            <Marker
              coordinate={deliveryCoords}
              title="Entrega"
              pinColor={Colors.mapDelivery}
            />
            {currentLocation && (
              <Marker
                coordinate={currentLocation}
                title="Mi ubicación"
                pinColor={Colors.primary}
              />
            )}
            {route.length > 0 && Polyline && (
              <Polyline
                coordinates={route}
                strokeColor={Colors.primary}
                strokeWidth={3}
              />
            )}
          </MapView>
        ) : (
          <MapFallback style={styles.map} />
        )}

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
    marginHorizontal: 16,
    marginTop: 8,
    borderRadius: 20,
    overflow: 'hidden',
    ...clayShadow,
  },
  map: {
    flex: 1,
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
