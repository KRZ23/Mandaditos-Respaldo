import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Pressable, StyleSheet, Text, TouchableOpacity, View, ActivityIndicator } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { HojaModal } from './HojaModal'
import { orderService } from '../services'
import { useAuthStore } from '../store/authStore'
import { useOrderStore } from '../store/orderStore'
import { notify } from '../store/feedbackStore'
import { notifyError } from '../utils/errorMessage'
import { formatCurrency, formatDistance } from '../utils'
import { formatCountdown, secondsLeft } from '../config/bids'
import { navegar } from '../navigation/navigationRef'
import { getTrackingSocket } from '../ws/trackingSocket'
import { Colors } from '../theme/colors'
import { typography, radius, spacing, clayShadow } from '../theme/claymorphism'
import type { OrderSuggestion } from '../types'
import type { OrderSuggestedEvent } from '../ws/types'

// ============================================================
// Mandado cerca de ti (plan 93, fase 3)
// ============================================================
// Cuando un repartidor suelta un mandado, el sistema se lo ofrece primero al
// más cercano que puede tomarlo, por una ventana corta y solo a él. Esta hoja
// salta sobre cualquier pantalla —como `OfertaEntranteSheet` para el cliente—
// porque la ventana es de un minuto y no se puede esperar a que vuelva a la
// lista. Aceptar lo asigna directo, a la tarifa publicada; "No puedo" lo pasa al
// siguiente en el acto, sin hacerle esperar la ventana.
//
// La fuente de verdad es el servidor: llega por socket (`order:suggested`) y,
// si la app estaba cerrada o el evento se perdió, se pregunta al abrirla.

export const SugerenciaSheet = () => {
  const insets = useSafeAreaInsets()
  const esRepartidor = useAuthStore((s) => s.user?.role === 'DRIVER')
  const [sugerencia, setSugerencia] = useState<OrderSuggestion | null>(null)
  const [respondiendo, setRespondiendo] = useState<'accept' | 'decline' | null>(null)
  const [restante, setRestante] = useState(0)
  // La última mostrada sigue en pantalla mientras la hoja sale.
  const ultima = useRef<OrderSuggestion | null>(null)
  if (sugerencia) ultima.current = sugerencia
  const visible = sugerencia ?? ultima.current

  const cerrar = useCallback(() => setSugerencia(null), [])

  const preguntar = useCallback(() => {
    if (!useAuthStore.getState().user || useAuthStore.getState().user?.role !== 'DRIVER') return
    orderService
      .getMySuggestion()
      .then((s) => setSugerencia(s && secondsLeft(s.expiresAt) > 0 ? s : null))
      .catch(() => {})
  }, [])

  // Socket: llega una sugerencia, o deja de valer.
  useEffect(() => {
    if (!esRepartidor) return
    const socket = getTrackingSocket()
    // El evento trae el pedido con la forma de la bolsa (`AvailableOrderEvent`),
    // que es la misma que devuelve `/orders/suggestion/mine` como `Order`.
    const llega = (s: OrderSuggestedEvent) => setSugerencia(s as unknown as OrderSuggestion)
    const seVa = (d: { orderId: string; reason: 'expired' | 'taken' }) => {
      setSugerencia((actual) => {
        if (actual?.order.id !== d.orderId) return actual
        notify.info(
          d.reason === 'taken' ? 'Lo tomó otro repartidor' : 'Se lo ofrecimos a otro',
          d.reason === 'taken' ? 'Ese mandado ya tiene repartidor.' : 'No alcanzaste a responder a tiempo.',
        )
        return null
      })
    }
    const borrado = (d: { orderId: string }) =>
      setSugerencia((actual) => (actual?.order.id === d.orderId ? null : actual))
    socket.on('order:suggested', llega)
    socket.on('order:suggestion-gone', seVa)
    socket.on('order:deleted', borrado)
    return () => {
      socket.off('order:suggested', llega)
      socket.off('order:suggestion-gone', seVa)
      socket.off('order:deleted', borrado)
    }
  }, [esRepartidor])

  // Al entrar y al volver del segundo plano (la push abre la app): se pregunta.
  useEffect(() => {
    if (!esRepartidor) {
      setSugerencia(null)
      return
    }
    preguntar()
    const sub = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') preguntar()
    })
    return () => sub.remove()
  }, [esRepartidor, preguntar])

  // La cuenta regresiva se lleva en el teléfono; quien decide es el servidor.
  useEffect(() => {
    if (!sugerencia) return
    setRestante(secondsLeft(sugerencia.expiresAt))
    const id = setInterval(() => {
      const s = secondsLeft(sugerencia.expiresAt)
      setRestante(s)
      if (s <= 0) setSugerencia(null)
    }, 1000)
    return () => clearInterval(id)
  }, [sugerencia])

  const aceptar = async () => {
    if (!sugerencia) return
    const orderId = sugerencia.order.id
    setRespondiendo('accept')
    try {
      await orderService.acceptSuggestion(orderId)
      setSugerencia(null)
      const resultado = await useOrderStore.getState().adoptWonOrder(orderId)
      if (resultado) {
        notify.success('Mandado asignado', 'Es tuyo. Te llevamos a la entrega.')
        navegar('DriverTabs', { screen: 'Main', params: { screen: 'ActiveDelivery' } })
      }
    } catch (err) {
      // `notifyError` ya muestra el aviso (con el texto del servidor en un 4xx).
      notifyError(err, 'Ese mandado ya no está disponible.')
      setSugerencia(null)
    } finally {
      setRespondiendo(null)
    }
  }

  const rechazar = async () => {
    if (!sugerencia) return
    const orderId = sugerencia.order.id
    setRespondiendo('decline')
    try {
      await orderService.declineSuggestion(orderId)
    } catch {
      // Si ya no estaba, da igual: se cierra igual.
    } finally {
      setRespondiendo(null)
      setSugerencia(null)
    }
  }

  if (!esRepartidor || !visible) return null
  const { order, distanceMeters } = visible
  const esCourier = order.orderKind === 'MERCHANT'
  const urgente = restante <= 15

  return (
    // El botón "atrás" de Android no responde por él: un toque sin querer
    // pasaría el mandado a otro. Se acepta, se dice que no, o vence solo.
    <HojaModal visible={sugerencia !== null} onRequestClose={() => {}} statusBarTranslucent>
      <Pressable accessible={false} style={styles.fondo}>
        <View style={[styles.hoja, { paddingBottom: insets.bottom + spacing.md }]}>
          <View style={styles.agarre} />

          <View style={styles.encabezado}>
            <View style={styles.icono}>
              <Ionicons name="navigate" size={18} color={Colors.primary} />
            </View>
            <View style={styles.encabezadoTexto}>
              <Text style={styles.titulo}>Mandado cerca de ti</Text>
              <Text style={styles.subtitulo}>
                {distanceMeters != null ? `A ${formatDistance(distanceMeters)} · ` : ''}Solo para ti
              </Text>
            </View>
            <View
              style={[styles.reloj, urgente && styles.relojUrgente]}
              accessibilityLabel={`Te quedan ${restante} segundos`}
            >
              <Ionicons name="time-outline" size={14} color={urgente ? Colors.errorText : Colors.warningText} />
              <Text style={[styles.relojTexto, urgente && styles.relojTextoUrgente]}>{formatCountdown(restante)}</Text>
            </View>
          </View>

          <View style={styles.tarjeta}>
            <View style={styles.filaTipo}>
              <View style={[styles.tipo, { backgroundColor: (esCourier ? Colors.primary : Colors.success) + '20' }]}>
                <Ionicons
                  name={esCourier ? 'storefront-outline' : 'bicycle-outline'}
                  size={13}
                  color={esCourier ? Colors.primaryText : Colors.successText}
                />
                <Text style={[styles.tipoTexto, { color: esCourier ? Colors.primaryText : Colors.successText }]}>
                  {esCourier ? 'Courier' : 'Mandado'}
                </Text>
              </View>
              {order.isHandoff && (
                <View style={[styles.tipo, { backgroundColor: Colors.warning + '20' }]}>
                  <Ionicons name="swap-horizontal" size={13} color={Colors.warningText} />
                  <Text style={[styles.tipoTexto, { color: Colors.warningText }]}>Encargo ya recogido</Text>
                </View>
              )}
              <Text style={styles.tarifa}>{formatCurrency(order.deliveryFee)}</Text>
            </View>

            <Text style={styles.descripcion} numberOfLines={2}>
              {esCourier && order.merchantName ? `${order.merchantName} · ${order.itemDescription ?? ''}` : order.itemDescription}
            </Text>

            <View style={styles.punto}>
              <View style={[styles.puntoMarca, { backgroundColor: Colors.mapStore }]} />
              <Text style={styles.puntoTexto} numberOfLines={1}>
                {order.isHandoff ? 'Donde quedó el encargo (te mostramos el punto exacto al aceptar)' : order.pickupAddress}
              </Text>
            </View>
            {!!order.deliveryAddress && (
              <View style={styles.punto}>
                <View style={[styles.puntoMarca, { backgroundColor: Colors.textPrimary }]} />
                <Text style={styles.puntoTexto} numberOfLines={1}>{order.deliveryAddress}</Text>
              </View>
            )}
          </View>

          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Aceptar el mandado por ${formatCurrency(order.deliveryFee)}`}
            style={[styles.aceptar, respondiendo !== null && styles.deshabilitado]}
            disabled={respondiendo !== null}
            onPress={aceptar}
          >
            {respondiendo === 'accept' ? (
              <ActivityIndicator color={Colors.white} />
            ) : (
              <Text style={styles.aceptarTexto}>Aceptar · {formatCurrency(order.deliveryFee)}</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            accessibilityRole="button"
            style={styles.rechazar}
            disabled={respondiendo !== null}
            onPress={rechazar}
          >
            {respondiendo === 'decline' ? (
              <ActivityIndicator color={Colors.textSecondary} />
            ) : (
              <Text style={styles.rechazarTexto}>No puedo</Text>
            )}
          </TouchableOpacity>
        </View>
      </Pressable>
    </HojaModal>
  )
}

const styles = StyleSheet.create({
  fondo: { flex: 1, justifyContent: 'flex-end' },
  hoja: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.margin,
    paddingTop: spacing.sm,
    gap: spacing.sm + 2,
    ...clayShadow,
  },
  agarre: {
    alignSelf: 'center',
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.border,
    marginBottom: spacing.xs,
  },
  encabezado: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icono: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.background,
  },
  encabezadoTexto: { flex: 1 },
  titulo: { ...typography.title },
  subtitulo: { ...typography.caption, color: Colors.textSecondary },
  reloj: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: Colors.warning + '20',
  },
  relojUrgente: { backgroundColor: Colors.error + '20' },
  relojTexto: {
    ...typography.small,
    fontFamily: 'NunitoSans_800ExtraBold',
    fontWeight: '800',
    color: Colors.warningText,
  },
  relojTextoUrgente: { color: Colors.errorText },
  tarjeta: {
    backgroundColor: Colors.background,
    borderRadius: radius.lg,
    padding: 14,
    gap: 8,
  },
  filaTipo: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tipo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radius.sm,
  },
  tipoTexto: { fontSize: 11, fontFamily: 'NunitoSans_700Bold' },
  tarifa: {
    marginLeft: 'auto',
    ...typography.metric,
    fontSize: 22,
    lineHeight: 28,
    color: Colors.successText,
  },
  descripcion: { ...typography.bodyBold },
  punto: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  puntoMarca: { width: 8, height: 8, borderRadius: 4 },
  puntoTexto: { ...typography.caption, color: Colors.textSecondary, flex: 1 },
  aceptar: {
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.lg,
    backgroundColor: Colors.primary,
    marginTop: spacing.xs,
  },
  aceptarTexto: {
    ...typography.body,
    fontFamily: 'NunitoSans_800ExtraBold',
    fontWeight: '800',
    color: Colors.white,
  },
  deshabilitado: { opacity: 0.6 },
  rechazar: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  rechazarTexto: {
    ...typography.body,
    fontFamily: 'NunitoSans_700Bold',
    fontWeight: '700',
    color: Colors.textSecondary,
  },
})
