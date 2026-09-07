import React, { useCallback, useEffect, useRef, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, ActivityIndicator } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useRoute, type RouteProp } from '@react-navigation/native'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import { orderService } from '../../services'
import { getTrackingSocket } from '../../ws/trackingSocket'
import { DeliveryMap } from '../../components/DeliveryMap'
import { ContactCard } from '../../components/ContactCard'
import type { Order, OrderStatus, Coordinates } from '../../types'
import type { CourierStackParamList } from '../../types/navigation'

type CourierTrackingRouteProp = RouteProp<CourierStackParamList, 'CourierTracking'>

const TIMELINE: Array<{ label: string; statuses: OrderStatus[] }> = [
  { label: 'Pedido confirmado', statuses: [] },
  { label: 'En preparación', statuses: ['PREPARING'] },
  { label: 'Buscando repartidor', statuses: ['PENDING_ASSIGNMENT'] },
  { label: 'Repartidor va al comercio', statuses: ['ASSIGNED'] },
  { label: 'En camino a tu dirección', statuses: ['PICKED_UP', 'IN_TRANSIT'] },
  { label: 'Entregado', statuses: ['DELIVERED', 'COMPLETED_CONFIRMED'] },
]

function buildSteps(order: Order): Array<{ label: string; state: 'done' | 'current' | 'pending' }> {
  const actual = TIMELINE.findIndex((paso) => paso.statuses.includes(order.status))
  const posicion = actual === -1 ? 0 : actual
  return TIMELINE.map((paso, index) => ({
    label: paso.label,
    state: index < posicion ? 'done' : index === posicion ? 'current' : 'pending',
  }))
}

const MAP_STATUSES: OrderStatus[] = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT']
const CONTACT_STATUSES: OrderStatus[] = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT']

export const CourierTrackingScreen = () => {
  const route = useRoute<CourierTrackingRouteProp>()
  const { orderId } = route.params
  const [order, setOrder] = useState<Order | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [driverLocation, setDriverLocation] = useState<Coordinates | null>(null)

  const fetchOrder = useCallback(async () => {
    try {
      const data = await orderService.getById(orderId)
      setOrder(data)
      setError(null)
    } catch (err: any) {
      setError(err?.message || 'No se pudo cargar el pedido')
    } finally {
      setLoading(false)
    }
  }, [orderId])

  useEffect(() => {
    fetchOrder()
  }, [fetchOrder])

  // Socket: listen for status changes and driver location
  useEffect(() => {
    const socket = getTrackingSocket()
    if (!socket.connected) socket.connect()

    const onOrderStatus = (data: { orderId: string; status: string }) => {
      if (data.orderId === orderId) {
        fetchOrder()
      }
    }

    const onDriverLocation = (data: {
      driverId: string
      latitude: number
      longitude: number
      orderId: string | null
    }) => {
      if (data.orderId === orderId) {
        setDriverLocation({ latitude: data.latitude, longitude: data.longitude })
      }
    }

    socket.on('order:status', onOrderStatus)
    socket.on('driver:location', onDriverLocation)
    socket.emit('client:subscribe', { orderId })

    return () => {
      socket.off('order:status', onOrderStatus)
      socket.off('driver:location', onDriverLocation)
    }
  }, [orderId, fetchOrder])

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={Colors.primary} />
        <Text style={styles.loadingText}>Cargando seguimiento...</Text>
      </View>
    )
  }

  if (error || !order) {
    return (
      <View style={styles.centered}>
        <Ionicons name="cloud-offline-outline" size={48} color={Colors.textDisabled} />
        <Text style={styles.errorText}>{error || 'Pedido no encontrado'}</Text>
      </View>
    )
  }

  const steps = buildSteps(order)
  const showMap = MAP_STATUSES.includes(order.status)
  const showContact = CONTACT_STATUSES.includes(order.status)

  return (
    <View style={styles.container}>
      <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Map */}
        {showMap && (
          <View style={[styles.mapCard, clayShadow]}>
            <DeliveryMap
              storeCoords={
                order.pickupLat && order.pickupLng
                  ? { latitude: order.pickupLat, longitude: order.pickupLng }
                  : null
              }
              deliveryCoords={
                order.deliveryLat && order.deliveryLng
                  ? { latitude: order.deliveryLat, longitude: order.deliveryLng }
                  : null
              }
              currentLocation={driverLocation}
              style={styles.map}
            />
          </View>
        )}

        {/* Order header */}
        <View style={[styles.card, clayShadow]}>
          <View style={styles.headerRow}>
            <View style={styles.headerInfo}>
              <Text style={styles.merchantName}>{order.merchantName || 'Comercio'}</Text>
              <Text style={styles.orderId}>Pedido #{order.id.slice(0, 8)}</Text>
            </View>
            <View style={styles.statusBadge}>
              <Ionicons name="bicycle-outline" size={12} color={Colors.primary} />
              <Text style={styles.statusText}>{order.status.replace(/_/g, ' ')}</Text>
            </View>
          </View>
        </View>

        {/* Timeline */}
        <View style={[styles.card, clayShadow]}>
          <Text style={styles.sectionTitle}>Estado del pedido</Text>
          <View style={styles.timeline}>
            {steps.map((step, index) => (
              <View key={step.label} style={styles.stepContainer}>
                <View
                  style={[
                    styles.stepDot,
                    step.state === 'done' && styles.stepDotDone,
                    step.state === 'current' && styles.stepDotCurrent,
                    step.state === 'pending' && styles.stepDotPending,
                  ]}
                />
                {index < steps.length - 1 && (
                  <View
                    style={[
                      styles.stepLine,
                      step.state === 'done' && styles.stepLineDone,
                    ]}
                  />
                )}
                <Text
                  style={[
                    styles.stepLabel,
                    step.state === 'current' && styles.stepLabelCurrent,
                    step.state === 'pending' && styles.stepLabelPending,
                  ]}
                >
                  {step.label}
                </Text>
              </View>
            ))}
          </View>
        </View>

        {/* Delivery info */}
        <View style={[styles.card, clayShadow]}>
          <Text style={styles.sectionTitle}>Detalles</Text>
          <View style={styles.detailRow}>
            <Ionicons name="location-outline" size={16} color={Colors.textSecondary} />
            <Text style={styles.detailText}>{order.deliveryAddress}</Text>
          </View>
          <View style={styles.detailRow}>
            <Ionicons name="cash-outline" size={16} color={Colors.textSecondary} />
            <Text style={styles.detailText}>S/ {order.deliveryFee.toFixed(2)}</Text>
          </View>
          {order.itemDescription ? (
            <View style={styles.detailRow}>
              <Ionicons name="bag-outline" size={16} color={Colors.textSecondary} />
              <Text style={styles.detailText}>{order.itemDescription}</Text>
            </View>
          ) : null}
        </View>

        {/* Contact */}
        {showContact && (
          <View style={[styles.card, clayShadow]}>
            <ContactCard orderId={orderId} status={order.status} />
          </View>
        )}

        <View style={{ height: spacing.xxl }} />
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scroll: {
    flex: 1,
  },
  centered: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  loadingText: {
    ...typography.body,
    color: Colors.textSecondary,
  },
  errorText: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    paddingHorizontal: spacing.xxl,
  },
  mapCard: {
    margin: spacing.margin,
    marginBottom: spacing.md,
    borderRadius: radius.xl,
    overflow: 'hidden',
    backgroundColor: Colors.surface,
  },
  map: {
    height: 220,
  },
  card: {
    marginHorizontal: spacing.margin,
    marginBottom: spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: spacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  headerInfo: {
    flex: 1,
  },
  merchantName: {
    ...typography.bodyBold,
    marginBottom: 2,
  },
  orderId: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.chipBg,
    borderRadius: radius.full,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  statusText: {
    ...typography.small,
    color: Colors.primary,
    fontWeight: '700',
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  sectionTitle: {
    ...typography.title,
    marginBottom: spacing.md,
  },
  timeline: {
    marginLeft: spacing.sm,
    gap: spacing.md,
  },
  stepContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  stepDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: Colors.textDisabled,
    marginRight: spacing.md,
  },
  stepDotDone: {
    backgroundColor: Colors.success,
  },
  stepDotCurrent: {
    backgroundColor: Colors.primary,
  },
  stepDotPending: {
    backgroundColor: Colors.border,
  },
  stepLine: {
    position: 'absolute',
    left: 7,
    top: 20,
    width: 2,
    height: 24,
    backgroundColor: Colors.border,
  },
  stepLineDone: {
    backgroundColor: Colors.success,
  },
  stepLabel: {
    ...typography.body,
    color: Colors.textSecondary,
  },
  stepLabelCurrent: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
  },
  stepLabelPending: {
    opacity: 0.5,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  detailText: {
    ...typography.body,
    color: Colors.textSecondary,
    flex: 1,
  },
})
