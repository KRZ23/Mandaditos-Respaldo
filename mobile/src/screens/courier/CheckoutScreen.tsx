import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'
import { useCartStore } from '../../store/cartStore'
import { merchantService } from '../../services'
import { seguirPedido } from '../../ws/trackingSocket'
import { useOfertasStore } from '../../store/ofertasStore'
import type { MerchantPaymentMethod } from '../../services'
import type { ApiError } from '../../services/api'
import { notify } from '../../store/feedbackStore'
import { useDeviceLocation } from '../../hooks/useDeviceLocation'
import { useReverseGeocode } from '../../hooks/useReverseGeocode'
import { MercadoPagoPayment } from '../../components/MercadoPagoPayment'
import { PagoQrManual } from '../../components/PagoQrManual'
import { useBottomSpace } from '../../hooks/useBottomSpace'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList, 'Checkout'>

const MIN_ADDRESS_LENGTH = 5
/** Tope del backend para `note` de cada línea. */
const MAX_NOTE_LENGTH = 300

const PAYMENT_METHODS: Array<{
  id: MerchantPaymentMethod
  label: string
  icon: keyof typeof Ionicons.glyphMap
  color: string
  tint: string
  hint?: string
}> = [
  {
    id: 'TARJETA',
    label: 'Tarjeta',
    icon: 'card-outline',
    color: Colors.primary,
    tint: Colors.chipBg,
    hint: 'En la página segura de Mercado Pago',
  },
  {
    id: 'YAPE',
    label: 'Yape',
    icon: 'phone-portrait-outline',
    color: Colors.success,
    tint: Colors.successBg,
    hint: 'Con tu celular y el código de aprobación de Yape',
  },
]

/** Rechazos de negocio del checkout: el `code` del 409 decide el texto. */
function tituloDelRechazo(code: string | undefined): string {
  switch (code) {
    case 'menu_changed':
      return 'La carta cambió'
    case 'no_disponible':
      return 'El comercio ya no acepta pedidos'
    case 'fuera_de_radio':
      return 'Fuera del radio de reparto'
    case 'linea_no_vendible':
      return 'Un producto ya no está disponible'
    case 'opcion_invalida':
      return 'Revisa las opciones elegidas'
    case 'promo_agotada':
      return 'La promoción se agotó'
    default:
      return 'No pudimos registrar el pedido'
  }
}

export const CheckoutScreen = () => {
  // El botón de pagar queda por encima de la barra del sistema.
  const bottomSpace = useBottomSpace()
  const navigation = useNavigation<NavigationProp>()

  const items = useCartStore((s) => s.items)
  const merchantId = useCartStore((s) => s.merchantId)
  const menuVersion = useCartStore((s) => s.menuVersion)
  const subtotal = useCartStore((s) => s.getSubtotal())

  // Tarifa de referencia: la estima el servidor con lo que la zona pagó en los
  // últimos 14 días, y es la que se publica cuando el pedido sale a la bolsa.
  // No es la final —la fija la oferta que el cliente acepte, que sobrescribe
  // `delivery_fee`—, pero es el número honesto para anticipar acá.
  //
  // Antes se pintaba `ESTIMATED_DELIVERY_FEE`, una constante fija de 5 copiada
  // del `DEFAULT_FEE` del backend: era el respaldo para cuando no hay muestra,
  // no la tarifa del comercio.
  const [deliveryFee, setDeliveryFee] = useState<number | null>(null)
  /** `null` mientras no se sabe: no se promete nada hasta tener el dato. */
  const [despachoInmediato, setDespachoInmediato] = useState<boolean | null>(null)
  /** Ciclo 81: con QR_MANUAL solo hay Yape/Plin al QR del local, sin tarjeta. */
  const [cobroManual, setCobroManual] = useState(false)

  useEffect(() => {
    if (!merchantId) return
    let vivo = true
    merchantService
      .getMerchant(merchantId)
      .then((m) => {
        if (!vivo) return
        setDespachoInmediato(m.immediateDispatch ?? false)
        setCobroManual(m.paymentMode === 'QR_MANUAL')
      })
      .catch(() => { if (vivo) setDespachoInmediato(null) })
    return () => { vivo = false }
  }, [merchantId])

  useEffect(() => {
    if (!merchantId) return
    let vivo = true
    merchantService
      .getFeeSuggestion(merchantId)
      .then((fee) => { if (vivo) setDeliveryFee(fee) })
      .catch(() => { if (vivo) setDeliveryFee(null) })
    return () => { vivo = false }
  }, [merchantId])
  const clearCart = useCartStore((s) => s.clearCart)

  const { location, isReal, refresh } = useDeviceLocation()
  const { address: resolvedAddress, isResolving } = useReverseGeocode(location)

  const [address, setAddress] = useState('')
  const [addressTouched, setAddressTouched] = useState(false)
  const [note, setNote] = useState('')
  const [method, setMethod] = useState<MerchantPaymentMethod>('TARJETA')
  // El local que cobra con su QR no acepta tarjeta: se fija Yape.
  useEffect(() => {
    if (cobroManual) setMethod('YAPE')
  }, [cobroManual])
  const metodos = cobroManual
    ? [
        {
          ...PAYMENT_METHODS.find((m) => m.id === 'YAPE')!,
          label: 'Yape o Plin al QR del local',
          hint: 'Pagas directo al local y subes la captura; el local confirma tu pago',
        },
      ]
    : PAYMENT_METHODS
  const [placing, setPlacing] = useState(false)
  const [locating, setLocating] = useState(false)

  // Pedido ya creado que espera el cobro. Mientras exista, la pantalla muestra
  // la pasarela (tarjeta o QR) en vez del checkout.
  const [pendingCharge, setPendingCharge] = useState<{
    orderId: string
    amount: number
    method: MerchantPaymentMethod
  } | null>(null)

  // El pago va partido en dos (ciclo 44): acá se paga LA COMIDA y nada más. La
  // tarifa del repartidor se paga en la puerta, y ni siquiera está decidida
  // todavía — sale de la oferta que el cliente acepte cuando el pedido esté
  // listo. Lo que se muestra es una estimación.

  useEffect(() => {
    if (!addressTouched && resolvedAddress) setAddress(resolvedAddress)
  }, [resolvedAddress, addressTouched])

  const handleUseMyLocation = useCallback(async () => {
    setLocating(true)
    try {
      await refresh()
      setAddressTouched(false)
    } finally {
      setLocating(false)
    }
  }, [refresh])

  const checkoutLines = useMemo(() => {
    const orderNote = note.trim()
    return items.map((item, index) => ({
      itemId: item.id,
      quantity: item.quantity,
      // Cada línea lleva su propia nota (la que se escribió en el producto). El
      // backend no tiene nota de pedido, así que la de esta pantalla se cuelga
      // de la primera línea: la cocina la ve una vez, no repetida en cada plato.
      note:
        [item.note?.trim(), index === 0 ? orderNote : '']
          .filter(Boolean)
          .join(' — ')
          .slice(0, MAX_NOTE_LENGTH) || undefined,
      options: item.options.map((o) => ({ groupId: o.groupId, optionId: o.optionId })),
    }))
  }, [items, note])

  // Ciclo 75: `pagado` viaja a la pantalla de confirmación, que es la que
  // reproduce el sonido del cobro. Se decide acá porque es acá donde se sabe si
  // el dinero entró o si el usuario cerró la pasarela.
  const goToSuccess = useCallback(
    (orderId: string, pagado = true) => {
      navigation.replace('OrderSuccess', { orderId, pagado })
    },
    [navigation],
  )

  // Memoizados: `MercadoPagoPayment` los usa dentro de sus propios callbacks.
  const handleChargeError = useCallback((_orderId: string, message: string) => {
    notify.error('El pago no se completó', message)
  }, [])

  const handleChargeCancel = useCallback(() => {
    if (!pendingCharge) return
    notify.warning('Pedido sin pagar', 'Puedes completar el pago desde tus pedidos.')
    goToSuccess(pendingCharge.orderId, false)
  }, [pendingCharge, goToSuccess])

  const handlePlaceOrder = useCallback(async () => {
    if (!merchantId || items.length === 0) {
      notify.warning('Tu carrito está vacío', 'Agrega productos antes de pagar.')
      return
    }
    const deliveryAddress = address.trim()
    if (deliveryAddress.length < MIN_ADDRESS_LENGTH) {
      notify.warning('Falta la dirección', 'Escribe dónde entregamos el pedido.')
      return
    }
    if (!location) {
      notify.warning('Sin ubicación', 'Activa el GPS para calcular el reparto.')
      return
    }

    setPlacing(true)
    try {
      // Si el carrito no guardó la versión de carta que vio, se lee la actual:
      // sin ella el servidor rechaza el checkout por `menuVersion` inválido.
      const version = menuVersion ?? (await merchantService.getMerchant(merchantId)).menuVersion

      const result = await merchantService.checkout(merchantId, {
        deliveryAddress,
        deliveryLat: location.latitude,
        deliveryLng: location.longitude,
        paymentMethod: method,
        menuVersion: version,
        items: checkoutLines,
      })

      const orderId = result.order.id
      // Ciclo 68: a su room desde ya. Si el comercio despacha de inmediato, la
      // primera oferta puede llegar antes de que esta pantalla se cierre.
      seguirPedido(orderId)
      useOfertasStore.getState().registrarRubro(orderId, 'MERCHANT')
      // El pedido ya existe: el carrito no puede volver a enviarse.
      clearCart()

      // La comida se cobra acá mismo, siempre: el comercio no recibe pedidos
      // sin pagar. Un pedido que el servidor ya dio por pagado no se recobra.
      if (result.order.payment_status !== 'paid') {
        setPendingCharge({ orderId, amount: result.foodTotal, method })
        return
      }

      goToSuccess(orderId)
    } catch (err) {
      const apiError = err as ApiError | null
      const title = tituloDelRechazo(apiError?.code)
      const detail = apiError?.message ?? 'Intenta de nuevo en un momento.'
      if (apiError?.status === 409) {
        notify.warning(title, detail)
      } else {
        notify.error(title, detail)
      }
    } finally {
      setPlacing(false)
    }
  }, [
    merchantId,
    items.length,
    address,
    location,
    menuVersion,
    method,
    checkoutLines,
    clearCart,
    goToSuccess,
  ])

  // ── Cobro de un pedido ya creado ──
  if (pendingCharge) {
    return (
      <View style={styles.container}>
        {/* Con scroll: el QR más la captura no caben en un teléfono chico y el
            botón de enviar quedaba fuera de la pantalla. */}
        <ScrollView
          contentContainerStyle={styles.gateway}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {cobroManual ? (
            <PagoQrManual
              orderId={pendingCharge.orderId}
              onSuccess={goToSuccess}
              // Con QR no hay "pagar después" que mostrar: si ya subió la captura
              // está esperando al local, y eso se sigue desde "Mis pedidos".
              onCancel={() => navigation.replace('CourierOrders')}
            />
          ) : (
            <MercadoPagoPayment
              orderId={pendingCharge.orderId}
              method={pendingCharge.method}
              amount={pendingCharge.amount}
              onSuccess={goToSuccess}
              onError={handleChargeError}
              onCancel={handleChargeCancel}
            />
          )}
        </ScrollView>
      </View>
    )
  }

  // ── Carrito vacío: no hay nada que pagar ──
  if (items.length === 0 || !merchantId) {
    return (
      <View style={styles.emptyContainer}>
        <Ionicons name="cart-outline" size={64} color={Colors.textDisabled} />
        <Text style={styles.emptyTitle}>Tu carrito está vacío</Text>
        <Text style={styles.emptySubtitle}>Agrega productos para poder pagar</Text>
        <TouchableOpacity accessibilityRole="button" style={[styles.payButton, clayShadow]} onPress={() => navigation.popToTop()}>
          <Text style={styles.payButtonText}>Ir a comprar</Text>
        </TouchableOpacity>
      </View>
    )
  }

  return (
    <View style={styles.container}>
      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        <View style={[styles.section, clayShadow]}>
          <Text style={styles.sectionTitle}>Dirección de entrega</Text>
          <TextInput
            style={styles.input}
            placeholder="Ingresa tu dirección"
            placeholderTextColor={Colors.textDisabled}
            value={address}
            onChangeText={(text) => {
              setAddressTouched(true)
              setAddress(text)
            }}
          />
          <TouchableOpacity accessibilityRole="button" style={styles.locationRow} onPress={handleUseMyLocation} disabled={locating}>
            {locating || isResolving ? (
              <ActivityIndicator size="small" color={Colors.primary} />
            ) : (
              <Ionicons name="locate-outline" size={16} color={Colors.primary} />
            )}
            <Text style={styles.locationText}>Usar mi ubicación actual</Text>
          </TouchableOpacity>
          {location && !isReal && (
            <Text style={styles.locationWarning}>
              Sin GPS: usamos un punto aproximado. Verifica la dirección antes de pagar.
            </Text>
          )}
          <TextInput
            style={[styles.input, styles.notesInput]}
            placeholder="Nota para el comercio (opcional)"
            placeholderTextColor={Colors.textDisabled}
            value={note}
            onChangeText={setNote}
            multiline
            maxLength={MAX_NOTE_LENGTH}
          />
        </View>

        <View style={[styles.section, clayShadow]}>
          <Text style={styles.sectionTitle}>Método de pago</Text>

          {metodos.map((option) => (
            <TouchableOpacity accessibilityRole="button"
              key={option.id}
              style={[styles.paymentOption, method === option.id && styles.paymentSelected]}
              onPress={() => setMethod(option.id)}
            >
              <View style={[styles.paymentIcon, { backgroundColor: option.tint }]}>
                <Ionicons name={option.icon} size={24} color={option.color} />
              </View>
              <View style={styles.paymentLabels}>
                <Text style={styles.paymentName}>{option.label}</Text>
                {option.hint && <Text style={styles.paymentHint}>{option.hint}</Text>}
              </View>
              <View style={styles.paymentRadio}>
                {method === option.id && <View style={styles.paymentRadioSelected} />}
              </View>
            </TouchableOpacity>
          ))}
        </View>

        <View style={[styles.section, clayShadow]}>
          <Text style={styles.sectionTitle}>Resumen del pedido</Text>

          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Comida</Text>
            <Text style={styles.summaryValue}>S/ {subtotal.toFixed(2)}</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.summaryRow}>
            <Text style={styles.totalLabel}>Pagas ahora</Text>
            <Text style={styles.totalValue}>S/ {subtotal.toFixed(2)}</Text>
          </View>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Reparto, al recibir</Text>
            <Text style={styles.summaryValue}>
              {deliveryFee === null ? 'Se calcula' : `~ S/ ${deliveryFee.toFixed(2)}`}
            </Text>
          </View>
          <Text style={styles.summaryFootnote}>
            {despachoInmediato
              ? 'Pagas ahora y buscamos repartidor de inmediato: el comercio prepara tu pedido mientras tanto. '
              : 'La comida se paga ahora: el comercio empieza a prepararla en cuanto se confirma el pago, y al estar lista buscamos repartidor. '}
            El reparto se paga aparte, en la puerta y al repartidor. La cifra de arriba es
            la referencia con la que se publica el pedido; eliges entre las ofertas que
            lleguen, y la que aceptes es el precio final.
          </Text>
        </View>

        <View style={styles.bottomSpacer} />
      </ScrollView>

      <View style={[styles.bottomBar, clayShadow, { paddingBottom: bottomSpace.footer }]}>
        <TouchableOpacity accessibilityRole="button"
          style={[styles.payButton, clayShadow, placing && styles.payButtonDisabled]}
          onPress={handlePlaceOrder}
          disabled={placing}
        >
          {placing ? (
            <ActivityIndicator size="small" color={Colors.white} />
          ) : (
            <Ionicons name="lock-closed" size={20} color={Colors.white} />
          )}
          <Text style={styles.payButtonText}>
            {placing ? 'Registrando pedido...' : `Pagar la comida · S/ ${subtotal.toFixed(2)}`}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  gateway: {
    flexGrow: 1,
    padding: spacing.margin,
    paddingBottom: spacing.xl,
  },
  content: {
    flex: 1,
    padding: spacing.margin,
  },
  section: {
    backgroundColor: Colors.surface,
    borderRadius: radius.xl,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  sectionTitle: {
    ...typography.title,
    marginBottom: spacing.md,
  },
  input: {
    ...typography.body,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: radius.md,
    padding: spacing.sm + 4,
    marginBottom: spacing.sm,
    color: Colors.textPrimary,
  },
  notesInput: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  locationText: {
    ...typography.small,
    color: Colors.primaryText,
  },
  locationWarning: {
    ...typography.small,
    color: Colors.warningText,
    marginBottom: spacing.sm,
  },
  paymentOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    borderRadius: radius.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  paymentSelected: {
    borderColor: Colors.primary,
    backgroundColor: Colors.chipBg,
  },
  paymentIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  paymentLabels: {
    flex: 1,
  },
  paymentName: {
    ...typography.bodyBold,
  },
  paymentHint: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  paymentRadio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paymentRadioSelected: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: Colors.primary,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  summaryLabel: {
    ...typography.body,
    color: Colors.textSecondary,
  },
  summaryValue: {
    ...typography.body,
    color: Colors.textPrimary,
  },
  summaryFootnote: {
    ...typography.small,
    color: Colors.textSecondary,
    marginTop: spacing.xs,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: spacing.sm,
  },
  totalLabel: {
    ...typography.bodyBold,
  },
  totalValue: {
    ...typography.title,
    color: Colors.primaryText,
  },
  bottomBar: {
    backgroundColor: Colors.surface,
    padding: spacing.margin,
  },
  payButton: {
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  payButtonDisabled: {
    opacity: 0.6,
  },
  payButtonText: {
    ...typography.bodyBold,
    color: Colors.white,
  },
  emptyContainer: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  emptyTitle: {
    ...typography.title,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  emptySubtitle: {
    ...typography.body,
    color: Colors.textSecondary,
    marginBottom: spacing.lg,
  },
  bottomSpacer: {
    height: spacing.xxl,
  },
})
