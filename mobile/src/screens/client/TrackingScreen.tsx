import React, { useState, useEffect } from 'react'
import { View, Text, TextInput, TouchableOpacity, Modal, ScrollView, StyleSheet } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { DeliveryMap } from '../../components/DeliveryMap'
import { ContactCard } from '../../components/ContactCard'
import { useOrderStore, isTrackable } from '../../store/orderStore'
import { MIN_FEE, FEE_BAR_MAX, FEE_STEP } from '../../store/errandDraftStore'
import { useClientTracking } from '../../hooks/useClientTracking'
import { EmptyState } from '../../components/EmptyState'
import { Colors } from '../../theme/colors'
import { typography, spacing, radius, clayShadow, clayPrimaryShadow } from '../../theme/claymorphism'
import { formatCurrency } from '../../utils'
import type { Order, OrderStatus, Coordinates } from '../../types'
import type { ClientTabParamList } from '../../types/navigation'
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs'

type TrackingRouteProp = RouteProp<ClientTabParamList, 'Tracking'>
type TrackingNavProp = BottomTabNavigationProp<ClientTabParamList, 'Tracking'>

const STEPS: OrderStatus[] = ['PENDING_ASSIGNMENT', 'ASSIGNED', 'IN_TRANSIT', 'DELIVERED']

const STATUS_ORDER: Record<OrderStatus, number> = {
  PENDING_ASSIGNMENT: 0,
  ASSIGNED: 1,
  PICKED_UP: 1,
  IN_TRANSIT: 2,
  DELIVERED: 3,
  COMPLETED_CONFIRMED: 3,
  CANCELLED: -1,
}

const STEP_LABELS = ['Pendiente', 'Asignado', 'En Camino', 'Entregado']

/**
 * Qué puede mostrar esta pantalla: lo que se sigue en vivo, más el pedido ya
 * confirmado —para que confirmar la entrega no vacíe la pantalla en el acto—.
 */
const isViewable = (order: Order | null | undefined): boolean =>
  isTrackable(order) || order?.status === 'COMPLETED_CONFIRMED'

const CONNECTION_MESSAGES: Record<string, { label: string; color: string; icon: keyof typeof Ionicons.glyphMap }> = {
  connected: { label: 'En vivo', color: Colors.success, icon: 'radio-outline' },
  disconnected: { label: 'Desconectado', color: Colors.textDisabled, icon: 'radio-outline' },
}

export const TrackingScreen = () => {
  const insets = useSafeAreaInsets()
  const { activeOrder, confirmDelivery, isLoading, orders, updateDeliveryFee, updateOrderStatus } = useOrderStore()
  const navRoute = useRoute<TrackingRouteProp>()
  const navigation = useNavigation<TrackingNavProp>()
  const requestedOrderId = navRoute.params?.orderId
  // Solo pedidos con repartidor asignado: seguir uno que nadie tomó no muestra
  // nada —no hay posición ni avance— y el mapa del inicio ya cubre la espera.
  // Sin este filtro, entrar acá durante la espera agarraba `orders[último]`, que
  // podía ser justo el mandado que todavía estaba buscando repartidor.
  //
  // El pedido ya confirmado sigue siendo visible: si no, confirmar la entrega
  // vaciaba la pantalla en el mismo gesto y el usuario no llegaba a ver el
  // cierre. Se muestra, pero no se elige por su cuenta.
  const order =
    (requestedOrderId && orders.find((o) => o.id === requestedOrderId)) ||
    (isViewable(activeOrder) ? activeOrder : null) ||
    [...orders].reverse().find(isTrackable)

  const { driverLocation, connectionStatus, lastUpdateAgo, route, currentStep } = useClientTracking(order)

  const [mapExpanded, setMapExpanded] = useState(false)
  const [confirmCancelVisible, setConfirmCancelVisible] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)

  // Todos los hooks van ANTES del early return de "sin pedido activo": estos
  // tres estaban debajo, así que al pasar de tener pedido a no tenerlo React
  // veía menos hooks que en el render anterior y reventaba con "Rendered fewer
  // hooks than expected". `order` puede ser undefined acá — de ahí el `?.`.
  const [feeInput, setFeeInput] = useState(() => (order?.deliveryFee ?? 0).toFixed(2))
  const [feeInputFocused, setFeeInputFocused] = useState(false)

  // Sincroniza el input cuando la tarifa cambia (stepper, socket, optimista).
  useEffect(() => {
    if (order && !feeInputFocused) setFeeInput(order.deliveryFee.toFixed(2))
  }, [order?.deliveryFee, feeInputFocused])

  const pickupCoords: Coordinates | null =
    order?.pickupLat != null && order?.pickupLng != null
      ? { latitude: order.pickupLat, longitude: order.pickupLng }
      : null
  const deliveryCoords: Coordinates | null =
    order?.deliveryLat != null && order?.deliveryLng != null
      ? { latitude: order.deliveryLat, longitude: order.deliveryLng }
      : null

  const mapProps = {
    storeCoords: pickupCoords,
    deliveryCoords,
    currentLocation: driverLocation,
    trail: currentStep > 0 ? route.slice(0, currentStep + 1) : [],
  }

  // Sin pedido, o el pedido pedido ya no existe (cancelado y borrado), o
  // todavía nadie lo tomó.
  const waitingForDriver = !!order && order.status === 'PENDING_ASSIGNMENT'
  if (!order || (requestedOrderId && order.id !== requestedOrderId) || !isViewable(order)) {
    return (
      <View style={styles.container}>
        <EmptyState
          icon={waitingForDriver ? 'search-outline' : 'locate-outline'}
          title={waitingForDriver ? 'Todavía nadie lo tomó' : 'Sin pedido activo'}
          subtitle={
            waitingForDriver
              ? 'Cuando un repartidor acepte tu mandado vas a poder seguirlo acá'
              : 'Crea un mandado para ver su seguimiento aquí'
          }
        />
      </View>
    )
  }

  const currentStepIndex = STATUS_ORDER[order.status]
  const isDelivered = order.status === 'DELIVERED'
  const isCompleted = order.status === 'COMPLETED_CONFIRMED'
  const connInfo = CONNECTION_MESSAGES[connectionStatus]
  const hasDriver = currentStepIndex >= 1 && !isCompleted
  const canCancel = order.status === 'PENDING_ASSIGNMENT' || order.status === 'ASSIGNED'
  const canEditFee = order.status === 'PENDING_ASSIGNMENT'
  const isCancelled = order.status === 'CANCELLED'

  const handleConfirm = () => {
    confirmDelivery(order.id)
  }

  const handleCancelOrder = async () => {
    setCancelError(null)
    const ok = await updateOrderStatus(order.id, 'CANCELLED')
    if (ok) {
      setConfirmCancelVisible(false)
      // La orden se borró en el servidor: fuera de la pantalla.
      navigation.navigate('MyErrands')
    } else {
      setCancelError('No se pudo cancelar. Verifica tu conexión y reintenta.')
    }
  }

  const handleFeeStep = (delta: number) => {
    const next = Math.max(MIN_FEE, Math.round((order.deliveryFee + delta) * 2) / 2)
    if (next === order.deliveryFee) return
    void updateDeliveryFee(order.id, next)
  }

  const commitFee = () => {
    const parsed = Number.parseFloat(feeInput.replace(',', '.'))
    if (!Number.isFinite(parsed)) {
      setFeeInput(order.deliveryFee.toFixed(2))
      return
    }
    const clamped = Math.max(MIN_FEE, parsed)
    const fee = Math.round(clamped * 2) / 2
    setFeeInput(fee.toFixed(2))
    if (fee !== order.deliveryFee) void updateDeliveryFee(order.id, fee)
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
        <Text style={styles.title}>Seguimiento</Text>
        <Text style={styles.subtitle}>{order.itemDescription}</Text>
      </View>

      <View style={styles.mapContainer}>
        <DeliveryMap {...mapProps} />

        <TouchableOpacity
          style={styles.expandButton}
          onPress={() => setMapExpanded(true)}
          accessibilityLabel="Ver mapa en pantalla completa"
        >
          <Ionicons name="expand-outline" size={18} color={Colors.textPrimary} />
        </TouchableOpacity>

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
            <Text style={styles.pinLabel}>Recojo</Text>
          </View>
          <View style={styles.pinDivider} />
          <View style={styles.pinItem}>
            <View style={[styles.pin, { backgroundColor: Colors.mapDelivery }]} />
            <Text style={styles.pinLabel}>Entrega</Text>
          </View>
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
        <ContactCard orderId={order.id} status={order.status} />
      )}

      <View style={styles.infoCard}>
        <Text style={styles.infoTitle}>Detalle del Pedido</Text>
        <View style={styles.infoRow}>
          <Ionicons name="card-outline" size={16} color={Colors.textSecondary} />
          <Text style={styles.infoLabel}>Tarifa del repartidor</Text>
          <Text style={styles.infoValue}>{formatCurrency(order.deliveryFee)}</Text>
        </View>
      </View>

      {canEditFee && (
        <View style={styles.feeCard}>
          <View style={styles.feeCardRow}>
            <Text style={styles.feeCardTitle}>Precio del mandado</Text>
            <Text style={styles.feeValueBig}>{formatCurrency(order.deliveryFee)}</Text>
          </View>
          <Text style={styles.feeHint}>Aumenta la tarifa para que un repartidor la acepte más rápido</Text>
          <View style={styles.feeStepperRow}>
            <TouchableOpacity
              style={[styles.feeStepperButton, order.deliveryFee <= MIN_FEE && styles.feeStepperButtonDisabled]}
              onPress={() => handleFeeStep(-FEE_STEP)}
              disabled={order.deliveryFee <= MIN_FEE}
              accessibilityLabel={`Reducir tarifa en ${FEE_STEP.toFixed(2)} soles`}
            >
              <Ionicons
                name="remove"
                size={14}
                color={order.deliveryFee <= MIN_FEE ? Colors.textDisabled : Colors.textPrimary}
              />
              <Text
                style={[styles.feeStepperLabel, order.deliveryFee <= MIN_FEE && { color: Colors.textDisabled }]}
              >
                -{FEE_STEP.toFixed(2)}
              </Text>
            </TouchableOpacity>
            <TextInput
              style={styles.feeInput}
              value={feeInput}
              onChangeText={setFeeInput}
              onFocus={() => setFeeInputFocused(true)}
              onBlur={() => {
                setFeeInputFocused(false)
                commitFee()
              }}
              onSubmitEditing={commitFee}
              returnKeyType="done"
              keyboardType="decimal-pad"
              selectTextOnFocus
              accessibilityLabel="Precio del mandado, editable"
            />
            {/* Sin tope (D2): subir siempre está habilitado. */}
            <TouchableOpacity
              style={styles.feeStepperButton}
              onPress={() => handleFeeStep(FEE_STEP)}
              accessibilityLabel={`Aumentar tarifa en ${FEE_STEP.toFixed(2)} soles`}
            >
              <Ionicons name="add" size={14} color={Colors.textPrimary} />
              <Text style={styles.feeStepperLabel}>+{FEE_STEP.toFixed(2)}</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.feeTrack}>
            <View
              style={[
                styles.feeFill,
                // La barra satura en FEE_BAR_MAX; la tarifa en sí no tiene tope.
                { width: `${Math.min(100, ((order.deliveryFee - MIN_FEE) / (FEE_BAR_MAX - MIN_FEE)) * 100)}%` },
              ]}
            />
          </View>
        </View>
      )}

      {canCancel && (
        <TouchableOpacity
          style={styles.cancelledButton}
          onPress={() => {
            setCancelError(null)
            setConfirmCancelVisible(true)
          }}
          disabled={isLoading}
        >
          <Ionicons name="close-circle-outline" size={24} color={Colors.error} />
          <Text style={styles.cancelledButtonText}>
            {isLoading ? 'Cancelando...' : 'Cancelar pedido'}
          </Text>
        </TouchableOpacity>
      )}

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

      {isCancelled && (
        <View style={styles.cancelledBanner}>
          <Ionicons name="close-circle" size={24} color={Colors.error} />
          <Text style={styles.cancelledBannerText}>Pedido cancelado</Text>
        </View>
      )}

      <Modal
        visible={confirmCancelVisible}
        animationType="fade"
        transparent
        onRequestClose={() => setConfirmCancelVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>¿Cancelar el pedido?</Text>
            <Text style={styles.modalBody}>No se te cobrará nada. Esta acción no se puede deshacer.</Text>
            {cancelError && <Text style={styles.modalError}>{cancelError}</Text>}
            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={styles.modalCancelButton}
                onPress={() => setConfirmCancelVisible(false)}
                disabled={isLoading}
              >
                <Text style={styles.modalCancelText}>No, seguir</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalConfirmButton}
                onPress={handleCancelOrder}
                disabled={isLoading}
              >
                <Text style={styles.modalConfirmText}>{isLoading ? 'Cancelando...' : 'Sí, cancelar'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    paddingBottom: 48,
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
    margin: 16,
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
  feeCard: {
    backgroundColor: Colors.surface,
    margin: 16,
    marginTop: 8,
    padding: 16,
    borderRadius: radius.lg,
    ...clayShadow,
    gap: 10,
  },
  feeCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  feeCardTitle: {
    ...typography.bodyBold,
  },
  feeValueBig: {
    ...typography.title,
    color: Colors.primary,
  },
  feeHint: {
    ...typography.small,
    color: Colors.textDisabled,
  },
  feeStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  feeStepperButton: {
    width: 56,
    height: 50,
    borderRadius: 16,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
    ...clayShadow,
  },
  feeStepperLabel: {
    ...typography.small,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  feeInput: {
    ...typography.title,
    color: Colors.primary,
    minWidth: 110,
    textAlign: 'center',
    paddingVertical: 4,
    borderBottomWidth: 1.5,
    borderBottomColor: Colors.border,
  },
  feeStepperButtonDisabled: {
    opacity: 0.4,
  },
  feeTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.border,
    overflow: 'hidden',
  },
  feeFill: {
    height: '100%',
    borderRadius: 4,
    backgroundColor: Colors.primary,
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
    backgroundColor: '#D9F6F2',
    ...clayShadow,
  },
  completedText: {
    ...typography.bodyBold,
    color: Colors.success,
  },
  cancelledButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginHorizontal: 16,
    paddingVertical: 16,
    borderRadius: radius.lg,
    backgroundColor: '#FF475710',
    borderWidth: 1,
    borderColor: Colors.error,
  },
  cancelledButtonText: {
    ...typography.bodyBold,
    color: Colors.error,
  },
  cancelledBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginHorizontal: 16,
    paddingVertical: 16,
    borderRadius: radius.lg,
    backgroundColor: '#FFE1E4',
    ...clayShadow,
  },
  cancelledBannerText: {
    ...typography.bodyBold,
    color: Colors.error,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(45,27,78,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  modalCard: {
    width: '100%',
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 20,
    gap: 12,
    ...clayShadow,
  },
  modalTitle: {
    ...typography.title,
  },
  modalBody: {
    ...typography.body,
    color: Colors.textSecondary,
  },
  modalError: {
    ...typography.small,
    color: Colors.error,
    textAlign: 'center',
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  modalCancelButton: {
    flex: 1,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.border,
  },
  modalCancelText: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  modalConfirmButton: {
    flex: 1,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.error,
  },
  modalConfirmText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
    textAlign: 'center',
  },
})
