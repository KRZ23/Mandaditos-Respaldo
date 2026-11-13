import React, { useCallback, useEffect, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation, type RouteProp } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'
import { apiService, orderService } from '../../services'
import { MercadoPagoPayment } from '../../components/MercadoPagoPayment'
import { PagoQrManual } from '../../components/PagoQrManual'
import type { MetodoDePago } from '../../hooks/useMercadoPago'
import { notify } from '../../store/feedbackStore'
import { notifyError } from '../../utils/errorMessage'
import { useCourierStore } from '../../store/courierStore'
import { useBottomSpace } from '../../hooks/useBottomSpace'
import { pilaDesdeInicio } from '../../navigation/courierNav'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList, 'CourierPayment'>
type Props = { route: RouteProp<CourierStackParamList, 'CourierPayment'> }

/** Mismo plazo que el servidor (`SIN_PAGO_TTL_MINUTES`): después se cancela solo. */
const MINUTOS_PARA_PAGAR = 35

/**
 * Pagar un pedido de comercio que quedó sin pagar ("Pagar después" en el
 * checkout, o la app se cerró a mitad del pago). También deja cancelarlo: sin
 * pagar, la cocina y la flota no lo vieron, y no hay nada que devolver.
 */
export const CourierPaymentScreen = ({ route }: Props) => {
  const bottomSpace = useBottomSpace()
  const navigation = useNavigation<NavigationProp>()
  const { orderId } = route.params
  const [monto, setMonto] = useState<number | null>(null)
  const [cargando, setCargando] = useState(true)
  const [metodo, setMetodo] = useState<MetodoDePago>('TARJETA')
  /** Ciclo 81: el local cobra con su QR de Yape; no hay elección de medio. */
  const [qrManual, setQrManual] = useState(false)
  const [puedeCancelar, setPuedeCancelar] = useState(true)
  const [confirmandoCancelar, setConfirmandoCancelar] = useState(false)
  const [cancelando, setCancelando] = useState(false)
  const refreshOrders = useCourierStore((s) => s.refreshOrders)

  useEffect(() => {
    apiService
      .get<{
        paymentStatus?: string | null
        payment?: { amount?: number; provider?: string | null } | null
      }>(`/payments/${orderId}/status`)
      .then((r) => {
        // Se pagó entre medio (otra pestaña, el aviso que llegó tarde).
        if (r.paymentStatus === 'paid') {
          pilaDesdeInicio(navigation, { name: 'OrderSuccess', params: { orderId, pagado: true } })
          return
        }
        setMonto(r.payment?.amount ?? null)
        setQrManual(r.payment?.provider === 'QR_MANUAL')
        setPuedeCancelar(r.paymentStatus !== 'awaiting_confirmation')
      })
      .catch((err) => notifyError(err, 'No se pudo cargar el pedido'))
      .finally(() => setCargando(false))
  }, [orderId, navigation])

  const pagado = useCallback(
    (id: string) => {
      refreshOrders().catch(() => {})
      pilaDesdeInicio(navigation, { name: 'OrderSuccess', params: { orderId: id, pagado: true } })
    },
    [navigation, refreshOrders],
  )

  const noPagado = useCallback((_id: string, mensaje: string) => {
    notify.error('El pago no se completó', mensaje)
  }, [])

  const cancelar = useCallback(async () => {
    setCancelando(true)
    try {
      await orderService.updateStatus(orderId, { status: 'CANCELLED' })
      notify.info('Pedido cancelado', 'No se te cobró nada.')
      refreshOrders().catch(() => {})
      navigation.goBack()
    } catch (err) {
      notifyError(err, 'No se pudo cancelar el pedido')
    } finally {
      setCancelando(false)
      setConfirmandoCancelar(false)
    }
  }, [orderId, navigation, refreshOrders])

  if (cargando) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    )
  }

  if (qrManual) {
    return (
      <ScrollView style={styles.container} contentContainerStyle={[styles.content, { paddingBottom: bottomSpace.scroll }]}>
        <PagoQrManual
          orderId={orderId}
          onSuccess={pagado}
          onCancel={() => navigation.goBack()}
          onPuedeCancelar={setPuedeCancelar}
        />
        {/* Solo antes de mandar la captura: después la está revisando el local, o ya se resolvió. */}
        {puedeCancelar &&
          (confirmandoCancelar ? (
            <View style={[styles.confirmar, clayShadow]}>
              <Text style={styles.confirmarTitulo}>¿Cancelar el pedido?</Text>
              <Text style={styles.confirmarTexto}>Si todavía no le pagaste al local, no se te cobra nada.</Text>
              <View style={styles.confirmarFila}>
                <TouchableOpacity accessibilityRole="button"
                  style={styles.botonSecundario}
                  onPress={() => setConfirmandoCancelar(false)}
                  disabled={cancelando}
                >
                  <Text style={styles.botonSecundarioTexto}>Volver</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" style={styles.botonPeligro} onPress={cancelar} disabled={cancelando}>
                  <Text style={styles.botonPeligroTexto}>{cancelando ? 'Cancelando…' : 'Sí, cancelar'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <TouchableOpacity accessibilityRole="button" style={styles.cancelar} onPress={() => setConfirmandoCancelar(true)}>
              <Text style={styles.cancelarTexto}>Ya no lo quiero, cancelar pedido</Text>
            </TouchableOpacity>
          ))}
      </ScrollView>
    )
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={[styles.content, { paddingBottom: bottomSpace.scroll }]}>
      <View style={[styles.aviso, clayShadow]}>
        <Ionicons name="time-outline" size={20} color={Colors.warning} />
        <Text style={styles.avisoTexto}>
          El local empieza a preparar tu pedido cuando lo pagas. Si no lo pagas en {MINUTOS_PARA_PAGAR}{' '}
          minutos desde que lo hiciste, se cancela solo y no se te cobra nada.
        </Text>
      </View>

      <Text style={styles.label}>¿Cómo quieres pagar?</Text>
      <View style={styles.metodos}>
        {(['TARJETA', 'YAPE'] as MetodoDePago[]).map((m) => (
          <TouchableOpacity accessibilityRole="button"
            key={m}
            style={[styles.metodo, metodo === m && styles.metodoActivo]}
            onPress={() => setMetodo(m)}
          >
            <Ionicons
              name={m === 'TARJETA' ? 'card-outline' : 'phone-portrait-outline'}
              size={18}
              color={metodo === m ? Colors.primary : Colors.textSecondary}
            />
            <Text style={[styles.metodoTexto, metodo === m && styles.metodoTextoActivo]}>
              {m === 'TARJETA' ? 'Tarjeta' : 'Yape'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* `key`: cambiar de medio reinicia el componente y su estado. */}
      <MercadoPagoPayment
        key={metodo}
        orderId={orderId}
        method={metodo}
        amount={monto ?? undefined}
        onSuccess={pagado}
        onError={noPagado}
      />

      {confirmandoCancelar ? (
        <View style={[styles.confirmar, clayShadow]}>
          <Text style={styles.confirmarTitulo}>¿Cancelar el pedido?</Text>
          <Text style={styles.confirmarTexto}>No se te cobra nada y el local no lo prepara.</Text>
          <View style={styles.confirmarFila}>
            <TouchableOpacity accessibilityRole="button"
              style={styles.botonSecundario}
              onPress={() => setConfirmandoCancelar(false)}
              disabled={cancelando}
            >
              <Text style={styles.botonSecundarioTexto}>Volver</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" style={styles.botonPeligro} onPress={cancelar} disabled={cancelando}>
              <Text style={styles.botonPeligroTexto}>{cancelando ? 'Cancelando…' : 'Sí, cancelar'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <TouchableOpacity accessibilityRole="button" style={styles.cancelar} onPress={() => setConfirmandoCancelar(true)}>
          <Text style={styles.cancelarTexto}>Ya no lo quiero, cancelar pedido</Text>
        </TouchableOpacity>
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { padding: spacing.margin, gap: spacing.md },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.background },
  aviso: {
    flexDirection: 'row',
    gap: spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
  },
  avisoTexto: { ...typography.caption, color: Colors.textSecondary, flex: 1 },
  label: { ...typography.bodyBold, color: Colors.textPrimary },
  metodos: { flexDirection: 'row', gap: spacing.sm },
  metodo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  metodoActivo: { borderColor: Colors.primary },
  metodoTexto: { ...typography.bodyBold, color: Colors.textSecondary },
  metodoTextoActivo: { color: Colors.primaryText },
  cancelar: { alignItems: 'center', paddingVertical: spacing.sm },
  cancelarTexto: { ...typography.caption, color: Colors.errorText },
  confirmar: { backgroundColor: Colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  confirmarTitulo: { ...typography.bodyBold, color: Colors.textPrimary },
  confirmarTexto: { ...typography.caption, color: Colors.textSecondary },
  confirmarFila: { flexDirection: 'row', gap: spacing.sm },
  botonSecundario: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  botonSecundarioTexto: { ...typography.bodyBold, color: Colors.textSecondary },
  botonPeligro: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.md,
    backgroundColor: Colors.error,
  },
  botonPeligroTexto: { ...typography.bodyBold, color: Colors.white },
})
