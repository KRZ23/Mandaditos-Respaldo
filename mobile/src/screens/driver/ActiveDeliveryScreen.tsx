import React, { useCallback, useEffect, useState } from 'react'
import { View, Text, TouchableOpacity, ScrollView, Modal, StyleSheet, Linking, TextInput } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useNavigation } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { DeliveryMap } from '../../components/DeliveryMap'
import { useOrderStore } from '../../store/orderStore'
import { notify } from '../../store/feedbackStore'
import { orderService } from '../../services'
import { useDriverGps } from '../../hooks/useDriverGps'
import { useOfflineSync } from '../../hooks/useOfflineSync'
import { useTrackingSocket } from '../../hooks/useTrackingSocket'
import { useNavigationRoute } from '../../hooks/useNavigationRoute'
import { DeliveryStepIndicator } from '../../components/DeliveryStepIndicator'
import { ContactCard } from '../../components/ContactCard'
import { OfflineBanner } from '../../components/OfflineBanner'
import { EmptyState } from '../../components/EmptyState'
import { Colors } from '../../theme/colors'
import { clay, typography, spacing, radius, clayShadow, clayPrimaryShadow } from '../../theme/claymorphism'
import { formatCurrency, toE164Peru } from '../../utils'
import { openExternalNavigation } from '../../utils/externalNavigation'
import {
  categoryLabel,
  deliveryModeLabel,
  DELIVERY_MODE_LABELS,
  type DeliveryMode,
} from '../../config/errandDetails'
import type { DeliveryStatus, Coordinates, PaymentMethod, OrderStatus } from '../../types'
import type { DriverTabParamList } from '../../types/navigation'
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs'

/** Mientras el mandado está en curso los teléfonos se muestran; después no. */
const PHONE_VISIBLE_STATUSES: OrderStatus[] = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT']

/**
 * Cada botón reporta el estado al que se PASA, no en el que se está.
 *
 * Estaba corrido una posición: "Llegué al punto de recojo" mandaba `ASSIGNED`,
 * que es donde el pedido ya estaba. El resultado es que ningún botón hacía
 * avanzar nada — en la base, todas las entregas quedaron en `ASSIGNED`, con
 * `picked_up_at` y `delivered_at` en NULL, y ningún pedido llegó nunca a
 * `DELIVERED`. Las etiquetas siempre describieron bien la acción; el estado
 * que viajaba era el equivocado.
 */
const NEXT_ACTIONS: { status: DeliveryStatus; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { status: 'ARRIVED_TO_PICKUP', label: 'Llegué al punto de recojo', icon: 'cube-outline' },
  { status: 'IN_TRANSIT', label: 'Encargo recogido, en camino', icon: 'car-outline' },
  { status: 'DELIVERED', label: 'Encargo entregado', icon: 'checkmark-circle-outline' },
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
  const { activeOrder, isLoading, updateDeliveryStatus } = useOrderStore()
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

  // Ciclo 35: el cliente genera un código de confirmación y lo dicta EN
  // PERSONA. El repartidor lo ingresa acá antes de marcar la entrega como
  // hecha; sin verificación el servidor rechaza el DELIVERED con 409.
  const [codeModalVisible, setCodeModalVisible] = useState(false)
  const [codeInput, setCodeInput] = useState('')
  const [codeError, setCodeError] = useState<string | null>(null)
  const [verifyingCode, setVerifyingCode] = useState(false)

  const storeCoords: Coordinates | null =
    order?.pickupLat != null && order?.pickupLng != null
      ? { latitude: order.pickupLat, longitude: order.pickupLng }
      : null
  const deliveryCoords: Coordinates | null =
    order?.deliveryLat != null && order?.deliveryLng != null
      ? { latitude: order.deliveryLat, longitude: order.deliveryLng }
      : null

  // Antes del recojo el repartidor va hacia el encargo; después, a entregarlo.
  const headingToPickup = order?.status === 'ASSIGNED' || order?.status === 'PENDING_ASSIGNMENT'

  // Tramo hacia el recojo (ámbar): solo mientras no haya recogido el encargo.
  const routeToStore = useNavigationRoute(
    headingToPickup ? currentLocation : null,
    headingToPickup ? storeCoords : null,
  )
  // Tramo hacia la entrega (teal): parte del punto de recojo mientras va hacia
  // él, y de la posición del repartidor una vez que ya salió con el encargo.
  const routeToDelivery = useNavigationRoute(
    headingToPickup ? storeCoords : currentLocation,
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
    if (order.status === 'PICKED_UP') return 'ARRIVED_TO_PICKUP'
    return 'ASSIGNED'
  })()

  const currentStepIndex = (() => {
    if (order.status === 'DELIVERED' || order.status === 'COMPLETED_CONFIRMED') return 3
    if (order.status === 'IN_TRANSIT') return 2
    if (order.status === 'PICKED_UP') return 1
    return 0
  })()

  const currentAction = NEXT_ACTIONS[currentStepIndex]
  const isComplete = order.status === 'DELIVERED' || order.status === 'COMPLETED_CONFIRMED'

  // Solo `paid` cuenta como prepagado, y lo escribe el webhook de la pasarela.
  // La condición es estricta a propósito: dar por pagado algo que no lo está
  // hace que el repartidor entregue gratis, que es peor que el doble cobro.
  const isPrepaid = order.paymentStatus === 'paid'
  const isUnconfirmedCard = order.paymentMethod === 'TARJETA' && !isPrepaid

  // Mismo ciclo de vida que `ContactCard`: los teléfonos están a mano mientras
  // el mandado se está haciendo, no después.
  const showContactPhones = PHONE_VISIBLE_STATUSES.includes(order.status)

  // A dónde tiene que ir ahora: al encargo si todavía no lo recogió, y al
  // destino una vez que salió con él.
  const navTarget = headingToPickup ? storeCoords : deliveryCoords

  const handleOpenMaps = async () => {
    if (!navTarget) return
    const opened = await openExternalNavigation(navTarget)
    if (!opened) {
      notify.error('No se pudo abrir el navegador', 'Instala Google Maps o abre la dirección a mano')
    }
  }

  const callPhone = async (phone: string) => {
    try {
      await Linking.openURL(`tel:${toE164Peru(phone)}`)
    } catch {
      notify.error('No se pudo llamar', 'Abre el marcador e ingresa el número a mano')
    }
  }

  // Marca la entrega como hecha y refresca el pedido del store. Se llama por
  // el botón "Encargo entregado" o tras confirmar el código en el modal. El
  // servidor responde 409 `delivery_code_required` si el cliente generó un
  // código y todavía no se verificó — ahí se abre el modal en vez de fallar.
  const deliverOrder = useCallback(async () => {
    const orderId = order?.id
    if (!orderId) return
    const coords = currentLocation ?? undefined
    try {
      await orderService.updateDeliveryStatus(orderId, {
        deliveryStatus: 'DELIVERED',
        latitude: coords?.latitude,
        longitude: coords?.longitude,
      })
      const fresh = await orderService.getById(orderId)
      useOrderStore.getState().setActiveOrder(fresh)
      reportStatus('DELIVERED')
    } catch (err) {
      const code = (err as { code?: string })?.code
      if (code === 'delivery_code_required') {
        setCodeModalVisible(true)
        return
      }
      notify.error(
        'No se pudo marcar la entrega',
        (err as { message?: string })?.message ?? 'Revisa tu conexión e inténtalo de nuevo',
      )
    }
  }, [order?.id, currentLocation, reportStatus])

  const handleConfirmCode = async () => {
    const orderId = order?.id
    if (!orderId) return
    const clean = codeInput.trim()
    if (!/^\d{6}$/.test(clean)) {
      setCodeError('El código tiene 6 dígitos')
      return
    }
    setVerifyingCode(true)
    setCodeError(null)
    try {
      await orderService.verifyDeliveryCode(orderId, clean)
      setCodeModalVisible(false)
      setCodeInput('')
      deliverOrder()
    } catch (err) {
      const code = (err as { code?: string })?.code
      if (code === 'no_active_code') {
        // Expiró o ya se verificó en otro lado: refrescar el pedido para que
        // el flag `deliveryCodeRequired` baje solo.
        orderService
          .getById(orderId)
          .then((fresh) => useOrderStore.getState().setActiveOrder(fresh))
          .catch(() => {})
      }
      setCodeError(
        (err as { message?: string })?.message ??
          'No se pudo validar el código. Revisa tu conexión.',
      )
    } finally {
      setVerifyingCode(false)
    }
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

    if (currentAction.status === 'DELIVERED') {
      // El cliente generó un código sin confirmar: primero pedirlo en persona.
      if (order.deliveryCodeRequired) {
        setCodeModalVisible(true)
        return
      }
      deliverOrder()
      return
    }

    updateDeliveryStatus(order.id, currentAction.status, currentLocation ?? undefined)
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

      <ContactCard
        orderId={order.id}
        status={order.status}
        // El chat y la llamada de esta tarjeta son con quien pidió el mandado.
        // Cuando el encargo es para un tercero son dos personas distintas, y el
        // destinatario ni siquiera tiene la app.
        hint={
          order.recipientType === 'OTHER'
            ? 'Pidió el mandado, pero no es quien lo recibe'
            : undefined
        }
      />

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

      {/* El mapa de arriba dibuja el recorrido, pero no dice "gira a la derecha
          en 200 m". Sin esto el repartidor copiaba la dirección a mano en otra
          app. El destino cambia solo según dónde esté del mandado. */}
      {navTarget && !isComplete && (
        <TouchableOpacity style={styles.navButton} onPress={handleOpenMaps}>
          <Ionicons name="navigate-circle" size={22} color={Colors.textPrimary} />
          <View style={styles.navTexts}>
            <Text style={styles.navTitle}>
              {headingToPickup ? 'Navegar al recojo' : 'Navegar a la entrega'}
            </Text>
            <Text style={styles.navHint} numberOfLines={1}>
              {headingToPickup ? order.pickupAddress : order.deliveryAddress}
            </Text>
          </View>
          <Ionicons name="open-outline" size={18} color={Colors.textSecondary} />
        </TouchableOpacity>
      )}

      <View style={styles.addressCard}>
        <View style={styles.addressRow}>
          <View style={[styles.dot, { backgroundColor: Colors.mapStore }]} />
          <View style={styles.addressContent}>
            <Text style={styles.addressLabel}>Recojo</Text>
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

      {/*
        Ciclo 23: lo que el cliente detalló al pedirlo. El teléfono del
        destinatario puede ser el de otra persona —quien recibe no siempre es
        quien pidió— y por eso va aparte del `ContactCard`, que llama al cliente.
      */}
      <View style={styles.deliveryDetailsCard}>
        <View style={styles.detailRow}>
          <Ionicons
            name={order.deliveryMode === 'AL_INMUEBLE' ? 'business-outline' : 'walk-outline'}
            size={18}
            color={Colors.textSecondary}
          />
          <View style={styles.detailTexts}>
            <Text style={styles.detailTitle}>{deliveryModeLabel(order.deliveryMode)}</Text>
            <Text style={styles.detailHint}>
              {DELIVERY_MODE_LABELS[(order.deliveryMode ?? 'A_LA_PUERTA') as DeliveryMode]?.hint ?? ''}
            </Text>
          </View>
        </View>

        {/* El último metro: a quién hay que buscar al llegar. Sin esto el
            repartidor tocaba una puerta sin saber por quién preguntar. */}
        {order.recipientType === 'OTHER' && (
          <View style={styles.detailRow}>
            <Ionicons name="person-circle-outline" size={18} color={Colors.primary} />
            <View style={styles.detailTexts}>
              <Text style={styles.detailTitle}>
                Entregar a {order.recipientName ?? 'otra persona'}
              </Text>
              <Text style={styles.detailHint}>
                No es quien pidió el mandado: pregunta por esta persona
              </Text>
            </View>
          </View>
        )}

        {categoryLabel(order.itemCategory) && (
          <View style={styles.detailRow}>
            <Ionicons name="pricetag-outline" size={18} color={Colors.textSecondary} />
            <View style={styles.detailTexts}>
              <Text style={styles.detailTitle}>{categoryLabel(order.itemCategory)}</Text>
              <Text style={styles.detailHint}>Qué estás llevando</Text>
            </View>
          </View>
        )}

        {order.driverNotes ? (
          <View style={styles.detailRow}>
            <Ionicons name="chatbubble-ellipses-outline" size={18} color={Colors.textSecondary} />
            <View style={styles.detailTexts}>
              <Text style={styles.detailTitle}>Nota del cliente</Text>
              <Text style={styles.detailHint}>{order.driverNotes}</Text>
            </View>
          </View>
        ) : null}

        {/* Los números se ocultan al cerrar el mandado, igual que en
            `ContactCard`: terminado el trabajo, dejan de estar a mano. */}
        {showContactPhones && (order.senderPhone || order.recipientPhone) ? (
          <View style={styles.phoneRow}>
            {order.senderPhone ? (
              <TouchableOpacity
                style={styles.phoneButton}
                onPress={() => callPhone(order.senderPhone!)}
              >
                <Ionicons name="call-outline" size={16} color={Colors.textPrimary} />
                <Text style={styles.phoneText}>Quien entrega</Text>
              </TouchableOpacity>
            ) : null}
            {order.recipientPhone ? (
              <TouchableOpacity
                style={styles.phoneButton}
                onPress={() => callPhone(order.recipientPhone!)}
              >
                <Ionicons name="call-outline" size={16} color={Colors.textPrimary} />
                {/* Con nombre cuando lo hay: "Llamar a María" es más útil en la
                    puerta que un genérico "Quien recibe". */}
                <Text style={styles.phoneText} numberOfLines={1}>
                  {order.recipientName ? `Llamar a ${order.recipientName}` : 'Quien recibe'}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
      </View>

      {/*
        Qué tiene que hacer el repartidor con el dinero. Antes decía siempre "A
        cobrar al entregar", también en los pedidos que el cliente ya había
        pagado con tarjeta: el repartidor le pedía la plata otra vez.
      */}
      {isPrepaid ? (
        <View style={[styles.receiptCard, styles.receiptCardPaid]}>
          <View style={styles.receiptTextBlock}>
            <Text style={styles.receiptTitlePaid}>Ya pagado por la app</Text>
            <Text style={styles.receiptSubtitle}>No le cobres nada al entregar</Text>
          </View>
          <Ionicons name="checkmark-circle" size={26} color={Colors.success} />
        </View>
      ) : (
        <View style={styles.receiptCard}>
          <Text style={styles.receiptTitle}>A cobrar al entregar</Text>
          <Text style={styles.receiptAmount}>{formatCurrency(order.deliveryFee)}</Text>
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
        </View>
      )}

      {/*
        Eligió tarjeta pero el pago no está confirmado. No es lo mismo que un
        pedido en efectivo: cobrarlo a mano sería cobrar por fuera de lo que el
        cliente aceptó, y entregarlo sin más puede terminar en encargo sin pagar.
      */}
      {isUnconfirmedCard && (
        <View style={styles.paymentWarning}>
          <Ionicons name="alert-circle" size={18} color={Colors.warning} />
          <Text style={styles.paymentWarningText}>
            Pago con tarjeta sin confirmar. Verifica antes de entregar.
          </Text>
        </View>
      )}

      {/*
        Ciclo 35: el cliente generó un código de confirmación que todavía no se
        verifica. Se recuerda antes del botón para que el repartidor lo pida EN
        PERSONA — el código nunca viaja por chat ni por push.
      */}
      {order.deliveryCodeRequired && !isComplete && (
        <View style={styles.codeRequiredBanner}>
          <Ionicons name="keypad-outline" size={20} color={Colors.warning} />
          <Text style={styles.codeRequiredText}>
            El cliente tiene un código de confirmación. Pídelo en persona para
            poder marcar la entrega como hecha.
          </Text>
        </View>
      )}

      {currentAction && !isComplete && (
        <TouchableOpacity
          style={styles.actionButton}
          onPress={handleNext}
          disabled={isLoading}
        >
          <Ionicons name={currentAction.icon} size={24} color={Colors.textPrimary} />
          <Text style={styles.actionText}>
            {isLoading
              ? 'Actualizando...'
              : currentAction.status === 'DELIVERED' && order.deliveryCodeRequired
                ? 'Pedir código de confirmación'
                : currentAction.label}
          </Text>
        </TouchableOpacity>
      )}

      {isComplete && (
        <View style={styles.completedBanner}>
          <Ionicons name="checkmark-circle" size={28} color={Colors.success} />
          <Text style={styles.completedText}>Entrega completada</Text>
        </View>
      )}

      <Modal
        visible={codeModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (verifyingCode) return
          setCodeModalVisible(false)
          setCodeInput('')
          setCodeError(null)
        }}
      >
        <View style={styles.codeModalBackdrop}>
          <View style={styles.codeModalCard}>
            <Text style={styles.codeModalTitle}>Código de confirmación</Text>
            <Text style={styles.codeModalHint}>
              Pídelo al cliente EN PERSONA y escríbelo. Sin ese código no se
              puede marcar la entrega como hecha.
            </Text>
            <TextInput
              style={styles.codeInput}
              value={codeInput}
              onChangeText={(text) => {
                setCodeInput(text.replace(/[^0-9]/g, '').slice(0, 6))
                setCodeError(null)
              }}
              keyboardType="number-pad"
              placeholder="000000"
              placeholderTextColor={Colors.textDisabled}
              maxLength={6}
              autoFocus
              editable={!verifyingCode}
            />
            {codeError ? <Text style={styles.codeError}>{codeError}</Text> : null}
            <View style={styles.codeModalActions}>
              <TouchableOpacity
                style={styles.codeModalCancel}
                onPress={() => {
                  setCodeModalVisible(false)
                  setCodeInput('')
                  setCodeError(null)
                }}
                disabled={verifyingCode}
              >
                <Text style={styles.codeModalCancelText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.codeModalConfirm,
                  codeInput.length !== 6 && styles.codeModalConfirmDisabled,
                ]}
                onPress={handleConfirmCode}
                disabled={verifyingCode || codeInput.length !== 6}
              >
                <Text style={styles.codeModalConfirmText}>
                  {verifyingCode ? 'Validando...' : 'Confirmar código'}
                </Text>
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
  navButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginTop: 12,
    ...clayShadow,
  },
  navTexts: {
    flex: 1,
  },
  navTitle: {
    ...typography.bodyBold,
  },
  navHint: {
    ...typography.small,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  deliveryDetailsCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginTop: 12,
    gap: 12,
    ...clayShadow,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  detailTexts: {
    flex: 1,
  },
  detailTitle: {
    ...typography.caption,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  detailHint: {
    ...typography.small,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  phoneRow: {
    flexDirection: 'row',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingTop: 12,
  },
  phoneButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: Colors.background,
    borderRadius: radius.md,
    paddingVertical: 10,
  },
  phoneText: {
    ...typography.caption,
    fontWeight: '600',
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
  receiptCardPaid: {
    backgroundColor: Colors.success + '18',
  },
  receiptTextBlock: {
    flex: 1,
    gap: 2,
  },
  receiptTitlePaid: {
    ...typography.bodyBold,
    color: Colors.success,
  },
  receiptSubtitle: {
    ...typography.caption,
  },
  paymentWarning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.warning + '1A',
  },
  paymentWarningText: {
    ...typography.caption,
    flex: 1,
    color: Colors.textPrimary,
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
  codeRequiredBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.warning + '1A',
  },
  codeRequiredText: {
    ...typography.caption,
    flex: 1,
    color: Colors.textPrimary,
  },
  codeModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(45,27,78,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  codeModalCard: {
    alignSelf: 'stretch',
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: 20,
    gap: 12,
    ...clayShadow,
  },
  codeModalTitle: {
    ...typography.title,
    textAlign: 'center',
  },
  codeModalHint: {
    ...typography.caption,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  codeInput: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: radius.md,
    paddingVertical: 14,
    textAlign: 'center',
    fontSize: 28,
    fontWeight: '800',
    fontFamily: typography.metric.fontFamily,
    color: Colors.textPrimary,
    letterSpacing: 8,
    backgroundColor: Colors.background,
  },
  codeError: {
    ...typography.caption,
    color: Colors.error,
    textAlign: 'center',
  },
  codeModalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  codeModalCancel: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
  },
  codeModalCancelText: {
    ...typography.bodyBold,
    color: Colors.textSecondary,
  },
  codeModalConfirm: {
    flex: 1.4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: radius.md,
    backgroundColor: Colors.primary,
    ...clayPrimaryShadow,
  },
  codeModalConfirmDisabled: {
    opacity: 0.5,
  },
  codeModalConfirmText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
})
