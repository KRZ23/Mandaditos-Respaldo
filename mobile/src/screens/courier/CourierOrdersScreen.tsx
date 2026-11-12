import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { ScreenState } from '../../components/ScreenState'
import { CourierOrderListSkeleton } from '../../components/skeleton'
import { MerchantPhoto } from '../../components/MerchantPhoto'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'
import { useCourierStore } from '../../store/courierStore'
import { confirmar, avisar } from '../../store/dialogoStore'
import { notify } from '../../store/feedbackStore'
import { getTrackingSocket } from '../../ws/trackingSocket'
import type { Order, OrderStatus } from '../../types'
import { courierStages, posicionDe, PASOS_COCINA } from '../../utils/courierStages'
import { DeliveryStepIndicator, PasosHorizontales } from '../../components/DeliveryStepIndicator'
import { DELIVERY_STEPS } from '../../config/deliveryProgress'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { orderService } from '../../services'
import { errorMessage } from '../../utils/errorMessage'
import { formatCurrency } from '../../utils'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList>
type Tab = 'activos' | 'historial'
type Icono = keyof typeof Ionicons.glyphMap

// `PREPARING` faltaba, y es donde vive un pedido de comercio desde que se paga
// hasta que la cocina marca LISTO: sin él, el pedido recién hecho aparecía en
// "historial" justo mientras el cliente espera su comida.
const ACTIVE_STATUSES: OrderStatus[] = [
  'PREPARING',
  'PENDING_ASSIGNMENT',
  'ASSIGNED',
  'PICKED_UP',
  'IN_TRANSIT',
  'DELIVERED',
]

/** Pedido de comercio creado y todavía sin pagar: la cocina no lo ve (ciclo 81). */
function faltaPagar(order: Order): boolean {
  return (
    order.orderKind === 'MERCHANT' &&
    order.paymentStatus !== 'paid' &&
    (order.status === 'PREPARING' || order.status === 'PENDING_ASSIGNMENT')
  )
}

const TONOS = {
  naranja: { fondo: Colors.chipBg, texto: Colors.primaryText, color: Colors.primary },
  verde: { fondo: Colors.successBg, texto: Colors.successText, color: Colors.success },
  ambar: { fondo: Colors.warningBg, texto: Colors.warningText, color: Colors.warning },
  rojo: { fondo: Colors.errorSurface, texto: Colors.errorText, color: Colors.error },
}

/** En qué va el pedido, dicho corto y con su color: lo que se lee primero en la tarjeta. */
function estadoDe(order: Order): { texto: string; icono: Icono; tono: keyof typeof TONOS } {
  if (order.status === 'CANCELLED') return { texto: 'Cancelado', icono: 'close-circle', tono: 'rojo' }
  if (order.status === 'COMPLETED_CONFIRMED') return { texto: 'Completado', icono: 'checkmark-circle', tono: 'verde' }
  if (faltaPagar(order)) {
    return order.paymentStatus === 'awaiting_confirmation'
      ? { texto: 'Revisando tu pago', icono: 'hourglass', tono: 'ambar' }
      : { texto: 'Falta pagar', icono: 'card', tono: 'ambar' }
  }
  if (courierStages(order).canConfirmDestination) return { texto: 'Listo para enviar', icono: 'bag-check', tono: 'verde' }
  switch (order.status) {
    case 'PREPARING':
      return { texto: 'En preparación', icono: 'restaurant', tono: 'naranja' }
    case 'PENDING_ASSIGNMENT':
      return { texto: 'Buscando repartidor', icono: 'search', tono: 'naranja' }
    case 'ASSIGNED':
      return { texto: 'Repartidor en camino al local', icono: 'bicycle', tono: 'naranja' }
    case 'PICKED_UP':
      return { texto: 'Ya tiene tu pedido', icono: 'bag-handle', tono: 'naranja' }
    case 'IN_TRANSIT':
      return order.driverAtDropoff
        ? { texto: 'Llegó a tu puerta', icono: 'location', tono: 'verde' }
        : { texto: 'En camino', icono: 'navigate', tono: 'naranja' }
    case 'DELIVERED':
      return { texto: 'Confirma que lo recibiste', icono: 'checkmark-done', tono: 'verde' }
    default:
      return { texto: order.status, icono: 'ellipse', tono: 'naranja' }
  }
}

/** Lo único que hay que hacer con el pedido ahora, si hay algo. */
function accionDe(order: Order): { texto: string; icono: Icono; destino: 'pago' | 'destino' | 'seguimiento' } {
  if (faltaPagar(order)) {
    return order.paymentStatus === 'awaiting_confirmation'
      ? { texto: 'Ver estado del pago', icono: 'hourglass-outline', destino: 'pago' }
      : { texto: 'Pagar pedido', icono: 'card-outline', destino: 'pago' }
  }
  if (courierStages(order).canConfirmDestination) {
    return { texto: 'Confirmar destino y ofrecer precio', icono: 'map-outline', destino: 'destino' }
  }
  if (order.status === 'PENDING_ASSIGNMENT') return { texto: 'Elegir repartidor', icono: 'bicycle-outline', destino: 'destino' }
  if (order.status === 'DELIVERED') return { texto: 'Confirmar recibido', icono: 'checkmark-done-outline', destino: 'seguimiento' }
  return { texto: 'Ver seguimiento', icono: 'location-outline', destino: 'seguimiento' }
}

/**
 * La fase en curso, con sus pasos nombrados (2026-11-12): mientras cocinan,
 * los de la cocina; terminada la cocina, solo los del repartidor. Antes eran
 * siete rayas sin nombre, cocina y reparto mezclados.
 */
const Progreso = ({ order }: { order: Order }) => {
  if (faltaPagar(order)) return null
  const stages = courierStages(order)
  if (order.status === 'PREPARING' && !stages.canConfirmDestination) {
    return <PasosHorizontales plano compacto pasos={PASOS_COCINA} activo={posicionDe(stages.kitchen)} style={styles.progreso} />
  }
  if (stages.deliveryStatus) {
    return <DeliveryStepIndicator plano compacto currentStatus={stages.deliveryStatus} style={styles.progreso} />
  }
  // Lista, buscando repartidor: los pasos del reparto, todavía sin empezar.
  return <PasosHorizontales plano compacto pasos={DELIVERY_STEPS} activo={-1} style={styles.progreso} />
}

function dia(dateStr: string): string {
  const d = new Date(dateStr)
  const hoy = new Date()
  const ayer = new Date()
  ayer.setDate(hoy.getDate() - 1)
  if (d.toDateString() === hoy.toDateString()) return 'Hoy'
  if (d.toDateString() === ayer.toDateString()) return 'Ayer'
  return d.toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' })
}

const hora = (dateStr: string) => new Date(dateStr).toLocaleTimeString('es-PE', { hour: 'numeric', minute: '2-digit' })

const codigo = (order: Order) => `#${order.id.slice(0, 8).toUpperCase()}`

export const CourierOrdersScreen = () => {
  const bottomSpace = useBottomSpace()
  const navigation = useNavigation<NavigationProp>()
  const [tab, setTab] = useState<Tab>('activos')
  const [orders, setOrders] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const refreshOrdersStore = useCourierStore((s) => s.refreshOrders)
  const [refreshing, setRefreshing] = useState(false)
  const [cancelandoId, setCancelandoId] = useState<string | null>(null)

  /**
   * Única vía de carga. `conIndicador` distingue el gesto de arrastre —que
   * pinta su propio spinner— de la lectura al enfocar.
   *
   * `loading` se apaga siempre en el `finally`: es el estado con el que nace
   * la pantalla, y si una rama no lo apagaba el spinner quedaba girando para
   * siempre y la lista no aparecía nunca.
   */
  const cargar = useCallback(
    async (conIndicador = false) => {
      if (conIndicador) setRefreshing(true)
      setError(null)
      try {
        setOrders(await refreshOrdersStore())
      } catch (err: any) {
        setError(err?.message || 'No se pudieron cargar los pedidos')
      } finally {
        setRefreshing(false)
        setLoading(false)
      }
    },
    [refreshOrdersStore],
  )

  const refrescar = useCallback(() => cargar(true), [cargar])

  // Diálogos propios, no `Alert.alert` (ciclo 81): una caja del sistema en
  // medio de la interfaz es justo lo que se pidió quitar.
  const cancelarPedido = useCallback(
    async (order: Order) => {
      if (order.paymentStatus === 'awaiting_confirmation') {
        await avisar(
          'Pago en revisión',
          'El comercio está revisando tu comprobante. Espera su respuesta para cancelar o confirmar el pago.',
        )
        return
      }
      const ok = await confirmar({
        titulo: '¿Cancelar este pedido?',
        mensaje: 'Todavía no lo pagaste, así que no se te cobra nada.',
        aceptar: 'Cancelar pedido',
        cancelar: 'Volver',
        destructivo: true,
      })
      if (!ok) return
      setCancelandoId(order.id)
      try {
        await orderService.updateStatus(order.id, { status: 'CANCELLED' })
        notify.info('Pedido cancelado', 'No se te cobró nada.')
        await cargar()
      } catch (err) {
        notify.error('No se pudo cancelar', errorMessage(err, 'Inténtalo nuevamente.'))
      } finally {
        setCancelandoId(null)
      }
    },
    [cargar],
  )

  // Al volver a la pantalla se relee de verdad. El estado lo cambia el
  // comercio desde afuera: la caché de 5 minutos del store dejaba el pedido
  // en "En preparación" aunque ya estuviera listo, y con él escondido el
  // botón para elegir repartidor —justo lo único que había que hacer—.
  // El socket solo cubre el caso de tener la pantalla abierta.
  useFocusEffect(
    useCallback(() => {
      cargar()
    }, [cargar]),
  )

  useEffect(() => {
    const socket = getTrackingSocket()
    const handler = () => { void cargar() }
    socket.on('order:status', handler)
    return () => { socket.off('order:status', handler) }
  }, [cargar])

  const activeOrders = useMemo(() => orders.filter((o) => ACTIVE_STATUSES.includes(o.status)), [orders])
  const historyOrders = useMemo(
    () =>
      orders
        .filter((o) => !ACTIVE_STATUSES.includes(o.status))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [orders],
  )

  // El historial por día: "Hoy", "Ayer", "martes 4 de noviembre".
  const historialPorDia = useMemo(() => {
    const grupos: { dia: string; pedidos: Order[] }[] = []
    for (const o of historyOrders) {
      const d = dia(o.createdAt)
      const ultimo = grupos[grupos.length - 1]
      if (ultimo?.dia === d) ultimo.pedidos.push(o)
      else grupos.push({ dia: d, pedidos: [o] })
    }
    return grupos
  }, [historyOrders])

  // Sin pedidos en curso, abrir directo en el historial: una pestaña vacía
  // como primera vista no dice nada.
  const [eligioPestana, setEligioPestana] = useState(false)
  useEffect(() => {
    if (!loading && !eligioPestana && activeOrders.length === 0 && historyOrders.length > 0) setTab('historial')
  }, [loading, eligioPestana, activeOrders.length, historyOrders.length])

  const abrir = (order: Order, destino: 'pago' | 'destino' | 'seguimiento') => {
    if (destino === 'pago') navigation.navigate('CourierPayment', { orderId: order.id })
    else if (destino === 'destino') navigation.navigate('CourierDelivery', { orderId: order.id })
    else navigation.navigate('CourierTracking', { orderId: order.id })
  }

  const tarjetaActiva = (order: Order) => {
    const estado = estadoDe(order)
    const tono = TONOS[estado.tono]
    const accion = accionDe(order)
    return (
      <TouchableOpacity
        key={order.id}
        accessibilityRole="button"
        accessibilityLabel={`${order.merchantName || 'Comercio'}, ${estado.texto}`}
        activeOpacity={0.85}
        style={[styles.card, clayShadow]}
        onPress={() => abrir(order, accion.destino)}
      >
        <View style={styles.cabecera}>
          <MerchantPhoto uri={order.merchantLogo} style={styles.foto} iconName="storefront-outline" iconSize={24} />
          <View style={styles.flex}>
            <Text numberOfLines={1} style={styles.comercio}>{order.merchantName || 'Comercio'}</Text>
            <Text style={styles.meta}>
              {codigo(order)} · {dia(order.createdAt)}, {hora(order.createdAt)}
            </Text>
          </View>
        </View>

        <View style={[styles.estado, { backgroundColor: tono.fondo }]}>
          <Ionicons name={estado.icono} size={16} color={tono.color} />
          <Text style={[styles.estadoTexto, { color: tono.texto }]} numberOfLines={1}>{estado.texto}</Text>
        </View>

        <Progreso order={order} />

        <View style={styles.items}>
          <Ionicons name="bag-handle-outline" size={15} color={Colors.textSecondary} />
          <Text numberOfLines={2} style={styles.itemsTexto}>{order.itemDescription || 'Pedido'}</Text>
        </View>

        <TouchableOpacity
          accessibilityRole="button"
          style={[styles.boton, clayShadow]}
          onPress={() => abrir(order, accion.destino)}
        >
          <Ionicons name={accion.icono} size={18} color={Colors.white} />
          <Text style={styles.botonTexto}>{accion.texto}</Text>
        </TouchableOpacity>

        {/* Solo se ofrece lo que se puede hacer: un pedido pagado lo cancela el
            comercio (con reembolso), no el cliente. */}
        {faltaPagar(order) ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Cancelar pedido de ${order.merchantName || 'comercio'}`}
            disabled={cancelandoId === order.id}
            hitSlop={8}
            style={styles.cancelar}
            onPress={() => { void cancelarPedido(order) }}
          >
            <Text style={styles.cancelarTexto}>{cancelandoId === order.id ? 'Cancelando…' : 'Cancelar pedido'}</Text>
          </TouchableOpacity>
        ) : null}
      </TouchableOpacity>
    )
  }

  const tarjetaHistorial = (order: Order) => {
    const estado = estadoDe(order)
    const tono = TONOS[estado.tono]
    const completado = order.status === 'COMPLETED_CONFIRMED'
    const total = (order.foodAmount ?? 0) + (completado ? Number(order.deliveryFee) || 0 : 0)
    return (
      <TouchableOpacity
        key={order.id}
        accessibilityRole="button"
        accessibilityLabel={`${order.merchantName || 'Comercio'}, ${estado.texto}`}
        activeOpacity={0.85}
        style={[styles.card, clayShadow]}
        onPress={() => navigation.navigate('CourierTracking', { orderId: order.id })}
      >
        <View style={styles.cabecera}>
          <MerchantPhoto uri={order.merchantLogo} style={styles.foto} iconName="storefront-outline" iconSize={24} />
          <View style={styles.flex}>
            <Text numberOfLines={1} style={styles.comercio}>{order.merchantName || 'Comercio'}</Text>
            <Text style={styles.meta}>{hora(order.createdAt)} · {codigo(order)}</Text>
          </View>
          <View style={[styles.chip, { backgroundColor: tono.fondo }]}>
            <Ionicons name={estado.icono} size={13} color={tono.color} />
            <Text style={[styles.chipTexto, { color: tono.texto }]}>{estado.texto}</Text>
          </View>
        </View>

        <Text numberOfLines={2} style={[styles.itemsTexto, styles.itemsHistorial]}>{order.itemDescription || 'Pedido'}</Text>

        <View style={styles.pie}>
          <View style={styles.flex}>
            {completado ? (
              <>
                <Text style={styles.totalTexto}>{formatCurrency(total)}</Text>
                <Text style={styles.totalDetalle}>
                  {order.foodAmount != null ? `Comida ${formatCurrency(order.foodAmount)} · ` : ''}Reparto {formatCurrency(Number(order.deliveryFee) || 0)}
                </Text>
              </>
            ) : (
              <Text style={styles.totalDetalle}>No se completó</Text>
            )}
          </View>
          {completado && order.merchantId ? (
            <TouchableOpacity
              accessibilityRole="button"
              style={styles.repetir}
              onPress={() => navigation.navigate('Merchant', { id: order.merchantId! })}
            >
              <Ionicons name="refresh" size={15} color={Colors.primaryText} />
              <Text style={styles.repetirTexto}>Volver a pedir</Text>
            </TouchableOpacity>
          ) : (
            <Ionicons name="chevron-forward" size={18} color={Colors.textDisabled} />
          )}
        </View>
      </TouchableOpacity>
    )
  }

  const vacio = (icono: Icono, titulo: string, texto: string, conAccion: boolean) => (
    <View style={styles.vacio}>
      <View style={styles.vacioIcono}>
        <Ionicons name={icono} size={34} color={Colors.primary} />
      </View>
      <Text style={styles.vacioTitulo}>{titulo}</Text>
      <Text style={styles.vacioTexto}>{texto}</Text>
      {conAccion ? (
        <TouchableOpacity accessibilityRole="button" style={[styles.boton, styles.vacioBoton, clayShadow]} onPress={() => navigation.navigate('CourierHome')}>
          <Ionicons name="storefront-outline" size={18} color={Colors.white} />
          <Text style={styles.botonTexto}>Explorar comercios</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  )

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={{ paddingBottom: bottomSpace.scroll }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refrescar} tintColor={Colors.primary} />}
      >
        <View style={styles.pestanas} accessibilityRole="tablist">
          {(['activos', 'historial'] as Tab[]).map((t) => {
            const activa = tab === t
            const cuenta = t === 'activos' ? activeOrders.length : historyOrders.length
            return (
              <TouchableOpacity
                key={t}
                accessibilityRole="tab"
                accessibilityState={{ selected: activa }}
                style={[styles.pestana, activa && [styles.pestanaActiva, clayShadow]]}
                onPress={() => {
                  setEligioPestana(true)
                  setTab(t)
                }}
              >
                <Text style={[styles.pestanaTexto, activa && styles.pestanaTextoActiva]}>
                  {t === 'activos' ? 'En curso' : 'Historial'}
                </Text>
                {!loading && cuenta > 0 ? (
                  <View style={[styles.cuenta, activa && styles.cuentaActiva]}>
                    <Text style={[styles.cuentaTexto, activa && styles.cuentaTextoActiva]}>{cuenta}</Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            )
          })}
        </View>

        <View style={styles.lista}>
          {loading || error ? (
            <ScreenState
              variant="inline"
              loading={loading}
              error={error}
              onRetry={() => cargar()}
              skeleton={<CourierOrderListSkeleton label="Cargando pedidos" />}
            />
          ) : tab === 'activos' ? (
            activeOrders.length === 0 ? (
              vacio('bag-handle-outline', 'Nada en curso', 'Cuando pidas en un comercio, acá ves cómo va tu pedido.', true)
            ) : (
              activeOrders.map(tarjetaActiva)
            )
          ) : historialPorDia.length === 0 ? (
            vacio('receipt-outline', 'Todavía no hay historial', 'Tus pedidos terminados y cancelados quedan acá.', false)
          ) : (
            historialPorDia.map((g) => (
              <View key={g.dia}>
                <Text style={styles.dia}>{g.dia}</Text>
                {g.pedidos.map(tarjetaHistorial)}
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  flex: { flex: 1 },
  pestanas: {
    flexDirection: 'row',
    marginHorizontal: spacing.margin,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
    padding: 4,
    borderRadius: radius.lg,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  pestana: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: radius.md,
  },
  pestanaActiva: { backgroundColor: Colors.primary },
  pestanaTexto: { ...typography.bodyBold, fontSize: 15, color: Colors.textSecondary },
  pestanaTextoActiva: { color: Colors.white },
  cuenta: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.chipBg,
  },
  cuentaActiva: { backgroundColor: Colors.onPrimarySubtle },
  cuentaTexto: { ...typography.small, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.primaryText },
  cuentaTextoActiva: { color: Colors.white },
  lista: { paddingHorizontal: spacing.margin, paddingTop: spacing.sm },
  dia: {
    ...typography.small,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: 12,
  },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  foto: {
    width: 52,
    height: 52,
    borderRadius: radius.md,
    backgroundColor: Colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  comercio: { ...typography.bodyBold, fontSize: 17, color: Colors.textPrimary },
  meta: { ...typography.small, color: Colors.textSecondary, marginTop: 2 },
  estado: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  estadoTexto: { ...typography.bodyBold, fontSize: 15, flex: 1 },
  progreso: { marginTop: 12 },
  items: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 12 },
  itemsTexto: { ...typography.caption, color: Colors.textSecondary, flex: 1 },
  itemsHistorial: { marginTop: 10 },
  boton: {
    minHeight: 48,
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    borderRadius: radius.lg,
    backgroundColor: Colors.primary,
  },
  botonTexto: { ...typography.bodyBold, color: Colors.white },
  cancelar: { alignSelf: 'center', marginTop: 12, minHeight: 32, justifyContent: 'center' },
  cancelarTexto: { ...typography.caption, fontFamily: 'NunitoSans_700Bold', color: Colors.errorText },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
    alignSelf: 'flex-start',
  },
  chipTexto: { ...typography.small, fontFamily: 'NunitoSans_700Bold' },
  pie: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  totalTexto: { ...typography.bodyBold, fontFamily: 'NunitoSans_800ExtraBold', fontSize: 17, color: Colors.textPrimary },
  totalDetalle: { ...typography.small, color: Colors.textSecondary, marginTop: 1 },
  repetir: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: radius.full,
    backgroundColor: Colors.chipBg,
  },
  repetirTexto: { ...typography.caption, fontFamily: 'NunitoSans_700Bold', color: Colors.primaryText },
  vacio: { alignItems: 'center', paddingVertical: spacing.xl, paddingHorizontal: spacing.md },
  vacioIcono: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.chipBg,
    marginBottom: spacing.md,
  },
  vacioTitulo: { ...typography.title, color: Colors.textPrimary, textAlign: 'center' },
  vacioTexto: { ...typography.caption, color: Colors.textSecondary, textAlign: 'center', marginTop: 6 },
  vacioBoton: { alignSelf: 'stretch', marginTop: spacing.lg },
})
