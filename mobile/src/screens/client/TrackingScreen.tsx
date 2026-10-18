import React, { useCallback, useEffect, useState } from 'react'
import { View, Text, TouchableOpacity, Modal, ScrollView, TextInput, StyleSheet, RefreshControl } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useNavigation, useRoute, useFocusEffect, type RouteProp } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import * as Clipboard from 'expo-clipboard'
import { DeliveryMap } from '../../components/DeliveryMap'
import { ContactCard } from '../../components/ContactCard'
import { useOrderStore, isTrackable } from '../../store/orderStore'
import { useClientTracking } from '../../hooks/useClientTracking'
import { EmptyState } from '../../components/EmptyState'
import { TermsModal } from '../../components/TermsModal'
import { orderService } from '../../services'
import { notify } from '../../store/feedbackStore'
import { notifyError } from '../../utils/errorMessage'
import { Colors } from '../../theme/colors'
import { typography, spacing, radius, clayShadow, clayPrimaryShadow } from '../../theme/claymorphism'
import { formatCurrency } from '../../utils'
import { categoryLabel, deliveryModeLabel } from '../../config/errandDetails'
import type { Order, OrderStatus, Coordinates } from '../../types'
import type { ClientTabParamList } from '../../types/navigation'

/**
 * Códigos de entrega generados en esta sesión de la app, por pedido.
 *
 * Vivían en el estado de la pantalla: salir a la portada o al chat y volver lo
 * borraba, y el cliente —que no puede volver a verlo, el servidor solo guarda
 * el hash— tenía que generar otro, que invalida el que ya había dictado. En
 * memoria del módulo sobrevive a la navegación y sigue sin tocar disco.
 */
const codigosDeEntrega = new Map<string, { code: string; expiresAt: number }>()

type TrackingRouteProp = RouteProp<ClientTabParamList, 'Tracking'>

const STEPS: OrderStatus[] = ['PENDING_ASSIGNMENT', 'ASSIGNED', 'IN_TRANSIT', 'DELIVERED']

const STATUS_ORDER: Record<OrderStatus, number> = {
  // Un pedido de comercio en cocina todavía no busca repartidor: se pinta antes
  // del primer paso, no dentro de él.
  PREPARING: 0,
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
  const { activeOrder, confirmDelivery, isLoading, orders, updateOrderStatus } = useOrderStore()
  const fetchOrders = useOrderStore((s) => s.fetchOrders)
  const navRoute = useRoute<TrackingRouteProp>()
  const navigation = useNavigation<any>()
  const requestedOrderId = navRoute.params?.orderId
  const [refreshing, setRefreshing] = useState(false)

  const refrescar = useCallback(async () => {
    setRefreshing(true)
    try {
      await fetchOrders()
    } finally {
      setRefreshing(false)
    }
  }, [fetchOrders])

  // El repartidor mueve el estado desde afuera: entrar tiene que traer lo
  // último, no lo que quedó en el store de la visita anterior.
  useFocusEffect(
    useCallback(() => {
      void fetchOrders()
    }, [fetchOrders]),
  )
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
  const [clausulaVisible, setClausulaVisible] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)

  // Ciclo 34: modal de calificación tras confirmar la entrega.
  const [reviewVisible, setReviewVisible] = useState(false)
  const [reviewRating, setReviewRating] = useState(5)
  const [reviewComment, setReviewComment] = useState('')
  const [reviewSubmitting, setReviewSubmitting] = useState(false)

  // Ciclo 35: código de confirmación. Se genera acá (el servidor lo devuelve
  // UNA vez y guarda solo su hash) y se dicta al repartidor EN PERSONA — por
  // chat o push no viaja. El estado local es el único lugar donde el código
  // vive en este teléfono; si la app se reinicia, se regenera.
  const guardado = order ? codigosDeEntrega.get(order.id) : undefined
  const [deliveryCode, setDeliveryCode] = useState<string | null>(guardado?.code ?? null)
  const [codeExpiresAt, setCodeExpiresAt] = useState<number | null>(guardado?.expiresAt ?? null)
  const [codeSecondsLeft, setCodeSecondsLeft] = useState<number | null>(null)

  // Si la pantalla se reusa con otro pedido, el código es el de ese pedido.
  useEffect(() => {
    const g = order ? codigosDeEntrega.get(order.id) : undefined
    setDeliveryCode(g?.code ?? null)
    setCodeExpiresAt(g?.expiresAt ?? null)
  }, [order?.id])

  // El código vence a los 15 minutos. Vencido ya no sirve, pero el servidor lo
  // sigue exigiendo (ciclo 81): el repartidor no puede entregar hasta que el
  // cliente genere otro. Por eso la tarjeta cuenta hacia atrás y, al vencer, lo
  // dice y ofrece generar uno nuevo.
  useEffect(() => {
    if (!codeExpiresAt) {
      setCodeSecondsLeft(null)
      return
    }
    const tick = () => setCodeSecondsLeft(Math.max(0, Math.round((codeExpiresAt - Date.now()) / 1000)))
    tick()
    const interval = setInterval(tick, 1000)
    return () => clearInterval(interval)
  }, [codeExpiresAt])
  const codeExpired = codeSecondsLeft === 0
  const [generatingCode, setGeneratingCode] = useState(false)
  const [copied, setCopied] = useState(false)

  const handleGenerateCode = async () => {
    if (!order) return
    setGeneratingCode(true)
    try {
      const res = await orderService.generateDeliveryCode(order.id)
      const expiresAt = new Date(res.expiresAt).getTime()
      codigosDeEntrega.set(order.id, { code: res.code, expiresAt })
      setDeliveryCode(res.code)
      setCodeExpiresAt(expiresAt)
      notify.success('Código generado. Dictáselo al repartidor en persona.')
    } catch (err) {
      notifyError(err, 'No se pudo generar el código')
    } finally {
      setGeneratingCode(false)
    }
  }

  const handleCopyCode = async () => {
    if (!deliveryCode) return
    await Clipboard.setStringAsync(deliveryCode)
    setCopied(true)
    notify.success('Código copiado al portapapeles')
    setTimeout(() => setCopied(false), 2000)
  }

  // Todos los hooks van ANTES del early return de "sin pedido activo": si
  // alguno queda debajo, al pasar de tener pedido a no tenerlo React ve menos
  // hooks que en el render anterior y revienta con "Rendered fewer hooks than
  // expected". `order` puede ser undefined acá — de ahí los `?.`.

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
  // Ciclo 38: cancelar sigue siendo posible después del recojo, pero deja de
  // ser gratis. `encargoYaRecogido` es lo que cambia el texto de la
  // confirmación, que es donde el cliente tiene que enterarse.
  const encargoYaRecogido = order.status === 'PICKED_UP' || order.status === 'IN_TRANSIT'
  const canCancel =
    order.status === 'PENDING_ASSIGNMENT' || order.status === 'ASSIGNED' || encargoYaRecogido
  const isCancelled = order.status === 'CANCELLED'

  const handleConfirm = () => {
    confirmDelivery(order.id)
  }

  const handleCancelOrder = async () => {
    setCancelError(null)
    // Ciclo 77: con el encargo recogido, el servidor exige la constancia de que
    // se aceptó este aviso. Solo se manda desde acá, que es donde se muestra.
    const ok = await updateOrderStatus(
      order.id,
      'CANCELLED',
      encargoYaRecogido ? { lateCancelAck: true } : undefined,
    )
    if (ok) {
      setConfirmCancelVisible(false)
      // La orden se borró en el servidor: fuera de la pantalla.
      navigation.navigate('MyErrands')
    } else {
      setCancelError('No se pudo cancelar. Verifica tu conexión y reintenta.')
    }
  }

  const handleSubmitReview = async () => {
    setReviewSubmitting(true)
    try {
      await orderService.submitReview(order.id, {
        rating: reviewRating,
        comment: reviewComment.trim() || undefined,
      })
      notify.success('¡Gracias por calificar!')
      setReviewVisible(false)
      setReviewComment('')
    } catch (err) {
      // 409 con `review_exists` lo traduce el servidor; los 4xx llegan intactos.
      notifyError(err, 'No se pudo guardar la calificación')
    } finally {
      setReviewSubmitting(false)
    }
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={refrescar} tintColor={Colors.primary} />
      }
    >
      {/* Barra de navegación */}
      <View style={[styles.navBar, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.navButton}>
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.navTitle}>Seguimiento</Text>
        <TouchableOpacity onPress={() => navigation.openDrawer()} style={styles.navButton}>
          <Ionicons name="menu" size={24} color={Colors.textPrimary} />
        </TouchableOpacity>
      </View>

      <View style={styles.header}>
        <Text style={styles.subtitle}>{order.itemDescription}</Text>
        {/* Ciclo 23: lo que se detalló al pedirlo, para poder comprobarlo sin
            volver a abrir el mandado. */}
        <Text style={styles.detailsLine}>
          {[deliveryModeLabel(order.deliveryMode), categoryLabel(order.itemCategory)]
            .filter(Boolean)
            .join(' · ')}
        </Text>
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

      {/*
        Ciclo 35: código de confirmación de la entrega. Solo con repartidor
        asignado, y se dicta EN PERSONA. El botón de copiar existe para que el
        cliente lo envíe por chat si ÉL quiere — el código nunca se manda solo.
      */}
      {hasDriver && !isDelivered && !isCompleted && (
        <View style={styles.codeCard}>
          {deliveryCode && !codeExpired ? (
            <>
              <View style={styles.codeHeaderRow}>
                <Ionicons name="keypad" size={18} color={Colors.primary} />
                <Text style={styles.codeTitle}>Código de confirmación</Text>
                {codeSecondsLeft != null && (
                  <Text style={styles.codeCountdown}>
                    vence en {Math.floor(codeSecondsLeft / 60)}:{String(codeSecondsLeft % 60).padStart(2, '0')}
                  </Text>
                )}
              </View>
              <View style={styles.codeValueRow}>
                <Text style={styles.codeValue}>{deliveryCode}</Text>
                <TouchableOpacity
                  style={styles.codeCopyButton}
                  onPress={handleCopyCode}
                  accessibilityLabel="Copiar código de confirmación"
                >
                  <Ionicons
                    name={copied ? 'checkmark' : 'copy-outline'}
                    size={16}
                    color="#FFFFFF"
                  />
                  <Text style={styles.codeCopyText}>{copied ? 'Copiado' : 'Copiar'}</Text>
                </TouchableOpacity>
              </View>
              <View style={styles.codeTooltip}>
                <Ionicons name="information-circle" size={16} color={Colors.warning} />
                <Text style={styles.codeTooltipText}>
                  Este código sirve para VALIDAR la entrega: el repartidor debe
                  pedírtelo en persona y tú dictárselo cara a cara. No lo envíes
                  por chat a menos que tú quieras.
                </Text>
              </View>
            </>
          ) : (
            <TouchableOpacity
              style={styles.codeGenerateButton}
              onPress={handleGenerateCode}
              disabled={generatingCode}
            >
              <Ionicons name="keypad-outline" size={22} color={Colors.textPrimary} />
              <Text style={styles.codeGenerateText}>
                {generatingCode
                  ? 'Generando...'
                  : codeExpired
                    ? 'El código venció — generar otro'
                    : 'Generar código de confirmación'}
              </Text>
            </TouchableOpacity>
          )}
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
        <View style={styles.completedSection}>
          <View style={styles.completedBanner}>
            <Ionicons name="checkmark-circle" size={24} color={Colors.success} />
            <Text style={styles.completedText}>Pedido completado</Text>
          </View>
          {/* Ciclo 34: calificar al repartidor y ver su perfil con los
              comentarios de otros clientes. */}
          {order.driverId && (
            <View style={styles.completedActions}>
              <TouchableOpacity
                style={styles.rateButton}
                onPress={() => {
                  setReviewRating(5)
                  setReviewComment('')
                  setReviewVisible(true)
                }}
              >
                <Ionicons name="star-outline" size={20} color="#FFFFFF" />
                <Text style={styles.rateButtonText}>Calificar repartidor</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.profileButton}
                onPress={() => navigation.navigate('DriverProfile', { driverId: order.driverId! })}
              >
                <Ionicons name="person-circle-outline" size={20} color={Colors.primary} />
                <Text style={styles.profileButtonText}>Ver perfil</Text>
              </TouchableOpacity>
            </View>
          )}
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
            <Text style={styles.modalTitle}>
              {encargoYaRecogido ? '¿Cancelar con tu encargo ya recogido?' : '¿Cancelar el pedido?'}
            </Text>
            {/*
              Cancelar después del recojo NO es lo mismo que antes, y hay que
              decirlo acá —en la pantalla que decide— y no después. El encargo
              está en la moto del repartidor: si cancela, lo pierde. Enterarse
              de eso al leer la notificación siguiente sería descubrir lo que
              perdió cuando ya no hay vuelta atrás.
            */}
            <Text style={styles.modalBody}>
              {encargoYaRecogido
                ? 'El repartidor ya recogió tu encargo y podrá quedarse con él. La tarifa se cobra igual porque el viaje ya está hecho. Esta acción no se puede deshacer.'
                : 'No se te cobrará nada. Esta acción no se puede deshacer.'}
            </Text>
            {encargoYaRecogido && (
              <TouchableOpacity
                // Un Modal encima de otro no se presenta en iOS: se cierra este,
                // se lee la cláusula y al cerrarla se vuelve a la confirmación.
                onPress={() => {
                  setConfirmCancelVisible(false)
                  setClausulaVisible(true)
                }}
                accessibilityRole="link"
              >
                <Text style={styles.modalLink}>Ver cláusula 5 de los términos</Text>
              </TouchableOpacity>
            )}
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
      {/* Ciclo 77: la cláusula completa, a un toque del botón que la dispara. */}
      <TermsModal
        visible={clausulaVisible}
        onClose={() => {
          setClausulaVisible(false)
          setConfirmCancelVisible(true)
        }}
        irACancelacion
      />

      <Modal
        visible={reviewVisible}
        animationType="fade"
        transparent
        onRequestClose={() => setReviewVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Calificar al repartidor</Text>
            <Text style={styles.modalBody}>
              ¿Cómo fue la entrega de {order.driverName ?? 'tu repartidor'}?
            </Text>

            <View style={styles.starsRow}>
              {[1, 2, 3, 4, 5].map((star) => (
                <TouchableOpacity
                  key={star}
                  onPress={() => setReviewRating(star)}
                  accessibilityLabel={`${star} estrellas`}
                >
                  <Ionicons
                    name={star <= reviewRating ? 'star' : 'star-outline'}
                    size={36}
                    color={Colors.warning}
                  />
                </TouchableOpacity>
              ))}
            </View>

            <TextInput
              style={styles.reviewInput}
              value={reviewComment}
              onChangeText={setReviewComment}
              placeholder="Cuéntale a otros cómo fue (opcional)"
              placeholderTextColor={Colors.textDisabled}
              maxLength={500}
              multiline
            />

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={styles.modalCancelButton}
                onPress={() => setReviewVisible(false)}
                disabled={reviewSubmitting}
              >
                <Text style={styles.modalCancelText}>Después</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.reviewSubmitButton}
                onPress={handleSubmitReview}
                disabled={reviewSubmitting}
              >
                <Text style={styles.reviewSubmitText}>
                  {reviewSubmitting ? 'Enviando...' : 'Calificar'}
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
    paddingBottom: 48,
  },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: Colors.surface,
  },
  navButton: {
    padding: 8,
  },
  navTitle: {
    ...typography.title,
    flex: 1,
    textAlign: 'center',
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
  detailsLine: {
    ...typography.small,
    color: Colors.textDisabled,
    marginTop: 2,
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
  completedSection: {
    gap: 10,
  },
  completedActions: {
    flexDirection: 'row',
    gap: 10,
    marginHorizontal: 16,
  },
  rateButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: radius.lg,
    backgroundColor: Colors.primary,
    ...clayPrimaryShadow,
  },
  rateButtonText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
  profileButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: radius.lg,
    backgroundColor: Colors.primary + '22',
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  profileButtonText: {
    ...typography.bodyBold,
    color: Colors.primary,
  },
  starsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    marginVertical: 8,
  },
  reviewInput: {
    ...typography.body,
    color: Colors.textPrimary,
    backgroundColor: Colors.background,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 12,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  reviewSubmitButton: {
    flex: 1,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.primary,
  },
  reviewSubmitText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
    textAlign: 'center',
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
    backgroundColor: Colors.errorBg,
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
  modalLink: {
    ...typography.small,
    color: Colors.primary,
    fontWeight: '700',
    textDecorationLine: 'underline',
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
  codeCard: {
    backgroundColor: Colors.surface,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 16,
    borderRadius: radius.lg,
    gap: 12,
    ...clayShadow,
  },
  codeHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  codeCountdown: {
    ...typography.small,
    color: Colors.textSecondary,
    marginLeft: 'auto',
  },
  codeTitle: {
    ...typography.bodyBold,
  },
  codeValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  codeValue: {
    fontFamily: typography.metric.fontFamily,
    fontSize: 34,
    fontWeight: '800',
    color: Colors.textPrimary,
    letterSpacing: 8,
  },
  codeCopyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.md,
    ...clayPrimaryShadow,
  },
  codeCopyText: {
    ...typography.caption,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  codeTooltip: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: Colors.warning + '1A',
  },
  codeTooltipText: {
    ...typography.small,
    flex: 1,
    color: Colors.textPrimary,
  },
  codeGenerateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: radius.lg,
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  codeGenerateText: {
    ...typography.bodyBold,
  },
})
