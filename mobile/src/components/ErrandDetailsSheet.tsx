import React, { useState, useEffect } from 'react'
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator, type TextInputProps } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { useOrderStore } from '../store/orderStore'
import { notify } from '../store/feedbackStore'
import { usePayment, gatewayForMethod, CARD_PAYMENTS_ENABLED } from '../context/PaymentContext'
import { useErrandDraftStore, MIN_FEE, FEE_BAR_MAX, FEE_STEP } from '../store/errandDraftStore'
import { categoryLabel, deliveryModeLabel, isValidPeruPhone } from '../config/errandDetails'
import { Colors } from '../theme/colors'
import { clay, typography, clayShadow } from '../theme/claymorphism'
import { formatCurrency, formatDistance, formatDuration } from '../utils'
import type { RouteInfo } from '../services/maps'
import type { ClientTabParamList, RootStackParamList } from '../types/navigation'
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { CompositeNavigationProp } from '@react-navigation/native'
import type { PaymentMethod } from '../types'

// La hoja vive dentro del tab Home — necesita el prop compuesto para
// poder navegar a otro tab (MyErrands) desde dentro.
type DetailsNavProp = CompositeNavigationProp<
  BottomTabNavigationProp<ClientTabParamList, 'Home'>,
  NativeStackNavigationProp<RootStackParamList>
>

const ALL_PAYMENT_METHODS: { value: PaymentMethod; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { value: 'YAPE', label: 'Yape', icon: 'wallet' },
  { value: 'PLIN', label: 'Plin', icon: 'phone-portrait' },
  { value: 'TARJETA', label: 'Tarjeta', icon: 'card' },
  { value: 'EFECTIVO', label: 'Efectivo', icon: 'cash' },
]

// Tarjeta sigue existiendo en el tipo, en la API y en los pedidos ya hechos —
// solo deja de ofrecerse. Se cobraba bien, pero ese dinero se quedaba en la
// cuenta de la plataforma sin forma de llegar al repartidor (ver
// `CARD_PAYMENTS_ENABLED`). Vuelve a la lista sola cuando esa bandera cambie.
const PAYMENT_METHODS = ALL_PAYMENT_METHODS.filter(
  (m) => m.value !== 'TARJETA' || CARD_PAYMENTS_ENABLED,
)

interface ErrandDetailsSheetProps {
  /** Distancia y duración del recorrido, si OSRM respondió. */
  routeInfo: RouteInfo | null
  /** Volver a elegir el punto de entrega. */
  onBack: () => void
  /** Abrir "Detalles de la entrega" (ciclo 23). */
  onOpenExtras: () => void
  /**
   * Campo a renderizar. Dentro de la hoja arrastrable hay que pasar
   * `BottomSheetTextInput` para que la hoja se levante con el teclado.
   */
  InputComponent?: React.ComponentType<TextInputProps>
  /**
   * El campo tomó el foco: quien contiene la hoja la sube a su posición alta.
   *
   * `keyboardBehavior` de la hoja no alcanza desde el snap point bajo: el
   * teclado tapaba el campo, el precio y el botón de confirmar, y no había
   * forma de ver lo que se estaba escribiendo.
   */
  onInputFocus?: () => void
}

export const ErrandDetailsSheet = ({
  routeInfo,
  onBack,
  onOpenExtras,
  InputComponent = TextInput,
  onInputFocus,
}: ErrandDetailsSheetProps) => {
  const {
    description,
    pickupAddress,
    pickupCoords,
    deliveryAddress,
    deliveryCoords,
    setDescription,
    fee,
    setFee,
    startSearching,
    deliveryMode,
    itemCategory,
    senderPhone,
    recipientPhone,
    driverNotes,
    recipientType,
    recipientName,
  } = useErrandDraftStore()
  const { isLoading, createOrder } = useOrderStore()
  const { onConfirm, paying, clearError } = usePayment()
  const busy = isLoading || paying
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('EFECTIVO')
  const navigation = useNavigation<DetailsNavProp>()

  // Lo que se ve en la fila de "Detalles de la entrega" sin tener que abrirla.
  const extrasSummary = [
    deliveryModeLabel(deliveryMode),
    categoryLabel(itemCategory),
    // Para quién es lo primero que se quiere comprobar de un vistazo, así que
    // va con el nombre y no con un genérico "para otra persona".
    recipientType === 'OTHER' && recipientName.trim()
      ? `Para ${recipientName.trim()}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ')

  // Sin tope (D2): solo se limita hacia abajo.
  const handleFeeStep = (delta: number) => {
    setFee(Math.max(MIN_FEE, Math.round((fee + delta) * 2) / 2))
  }

  // El monto también se escribe a mano: con solo el stepper, pasar de 5 a 20
  // eran treinta toques.
  const [feeInput, setFeeInput] = useState(() => fee.toFixed(2))
  const [feeInputFocused, setFeeInputFocused] = useState(false)

  // Mientras el campo tiene el foco manda lo que el usuario escribe; fuera de
  // eso, refleja la tarifa (los toques del stepper la mueven por su cuenta).
  useEffect(() => {
    if (!feeInputFocused) setFeeInput(fee.toFixed(2))
  }, [fee, feeInputFocused])

  const commitFee = () => {
    // Coma decimal: el teclado numérico de Android la ofrece según la región.
    const parsed = Number.parseFloat(feeInput.replace(',', '.'))
    if (!Number.isFinite(parsed)) {
      setFeeInput(fee.toFixed(2))
      return
    }
    const next = Math.round(Math.max(MIN_FEE, parsed) * 2) / 2
    setFeeInput(next.toFixed(2))
    if (next !== fee) setFee(next)
  }

  const handleCreate = async () => {
    if (!description.trim()) {
      notify.warning('Describe el encargo que hay que recoger')
      return
    }
    if (!pickupAddress.trim()) {
      notify.warning('Falta el punto de recojo')
      return
    }
    if (!deliveryAddress.trim()) {
      notify.warning('Falta la dirección de entrega')
      return
    }
    // El servidor devuelve 400 por un teléfono que no se puede marcar. Avisar
    // acá evita el viaje y, sobre todo, que el error aparezca sin decir en cuál
    // de los dos campos está —que además viven en la otra hoja—.
    if (!isValidPeruPhone(senderPhone) || !isValidPeruPhone(recipientPhone)) {
      notify.warning(
        'Revisa los teléfonos',
        'En "Detalles de la entrega" hay un número que no es un móvil peruano de 9 dígitos.',
      )
      return
    }
    // El servidor devuelve 400 si faltan (ciclo 26, D5). Avisar acá evita el
    // viaje y sobre todo dice en qué hoja está lo que falta.
    if (recipientType === 'OTHER' && (!recipientName.trim() || !recipientPhone.trim())) {
      notify.warning(
        'Falta quién recibe',
        'El mandado es para otra persona: pon su nombre y su teléfono en "Detalles de la entrega".',
      )
      return
    }

    const orderId = await createOrder({
      itemDescription: description.trim(),
      pickupAddress: pickupAddress.trim(),
      pickupCoordinates: pickupCoords ?? undefined,
      deliveryAddress: deliveryAddress.trim(),
      deliveryCoordinates: deliveryCoords ?? undefined,
      deliveryFee: fee,
      paymentMethod,
      deliveryMode,
      itemCategory: itemCategory ?? undefined,
      senderPhone: senderPhone.trim() || undefined,
      recipientPhone: recipientPhone.trim() || undefined,
      driverNotes: driverNotes.trim() || undefined,
      recipientType,
      recipientName: recipientName.trim() || undefined,
    })

    if (!orderId) {
      // El motivo real lo pone `createOrder` desde el store, que es quien tiene
      // el error del servidor. Acá solo se corta el flujo.
      return
    }

    // El pedido ya existe en el backend. El borrador NO se limpia acá: la
    // espera en el mapa necesita los dos puntos para dibujar el recorrido y
    // las ondas. `startSearching` bloquea el paso de detalles, así que no hay
    // forma de reenviarlo y duplicar el mandado; el reset va al salir.
    startSearching(orderId)

    // Hoy ninguna pasarela está activa, así que esto siempre corta acá y el
    // mandado pasa directo a buscar repartidor: Yape/Plin esperan a TAYPI, y
    // tarjeta a que exista forma de liquidarle al repartidor. El método elegido
    // queda registrado en el pedido y el cobro es en mano.
    const gateway = gatewayForMethod(paymentMethod)
    if (!gateway) return

    // Si la pasarela no abre, quedarse en la espera: el mandado existe y ya
    // está buscando repartidor.
    const opened = await onConfirm(orderId, gateway)
    if (!opened) {
      notify.warning(
        'No se pudo iniciar el pago',
        'Tu mandado ya está buscando repartidor. Reintenta el pago desde Mis Mandados.',
      )
      clearError()
      return
    }

    navigation.navigate('Payment')
  }

  return (
    // Sin scroll propio: el contenedor (la hoja arrastrable) es el que scrollea.
    <View style={styles.content}>
      <TouchableOpacity style={styles.backRow} onPress={onBack}>
        <Ionicons name="chevron-back" size={18} color={Colors.textSecondary} />
        <Text style={styles.backText}>Cambiar direcciones</Text>
      </TouchableOpacity>

      <View style={styles.tripCard}>
        <View style={styles.tripRow}>
          <Ionicons name="cube" size={16} color={Colors.mapStore} />
          <Text style={styles.tripAddress} numberOfLines={1}>{pickupAddress}</Text>
        </View>
        <View style={styles.tripRow}>
          <Ionicons name="home" size={16} color={Colors.mapDelivery} />
          <Text style={styles.tripAddress} numberOfLines={1}>{deliveryAddress}</Text>
        </View>
        {routeInfo && (
          <Text style={styles.tripMeta}>
            {formatDistance(routeInfo.distanceMeters)} · {formatDuration(routeInfo.durationSeconds)} aprox.
          </Text>
        )}
      </View>

      <Text style={styles.label}>¿Qué hay que recoger?</Text>
      <InputComponent
        style={styles.input}
        value={description}
        onChangeText={setDescription}
        onFocus={onInputFocus}
        placeholder="Ej: sobre con documentos, encargo de la tienda, medicinas ya pagadas"
        placeholderTextColor={Colors.textDisabled}
        multiline
      />

      {/* Ciclo 23. El subtítulo resume lo elegido para no tener que entrar a
          comprobar; nada de esto es obligatorio, así que quien no lo abre pide
          el mandado igual de rápido que antes. */}
      <TouchableOpacity style={styles.extrasRow} onPress={onOpenExtras}>
        <Ionicons name="cube-outline" size={24} color={Colors.textSecondary} style={styles.extrasIcon} />
        <View style={styles.extrasTexts}>
          <Text style={styles.extrasTitle}>Detalles de la entrega</Text>
          <Text style={styles.extrasSummary} numberOfLines={1}>{extrasSummary || 'Toca para añadir detalles'}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
      </TouchableOpacity>

      <View style={styles.feeCard}>
        <Text style={styles.feeCardTitle}>Precio del mandado</Text>
        <Text style={styles.feeHint}>
          Sube la tarifa para que un repartidor la acepte más rápido
        </Text>
        <View style={styles.feeStepperRow}>
          <TouchableOpacity
            style={[styles.feeStepperButton, fee <= MIN_FEE && styles.feeStepperButtonDisabled]}
            onPress={() => handleFeeStep(-FEE_STEP)}
            disabled={fee <= MIN_FEE}
            accessibilityLabel={`Reducir tarifa en ${FEE_STEP.toFixed(2)} soles`}
          >
            <Ionicons
              name="remove"
              size={14}
              color={fee <= MIN_FEE ? Colors.textDisabled : Colors.textPrimary}
            />
            <Text style={[styles.feeStepperLabel, fee <= MIN_FEE && { color: Colors.textDisabled }]}>
              -{FEE_STEP.toFixed(2)}
            </Text>
          </TouchableOpacity>
          
          <View style={styles.giantInputContainer}>
            <Text style={styles.giantInputPrefix}>S/</Text>
            <InputComponent
              style={styles.feeInput}
              value={feeInput}
              onChangeText={setFeeInput}
              onFocus={() => {
                setFeeInputFocused(true)
                onInputFocus?.()
              }}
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
          </View>
          
          <TouchableOpacity
            style={styles.feeStepperButton}
            onPress={() => handleFeeStep(FEE_STEP)}
            accessibilityLabel={`Aumentar tarifa en ${FEE_STEP.toFixed(2)} soles`}
          >
            <Ionicons name="add" size={14} color={Colors.textPrimary} />
            <Text style={styles.feeStepperLabel}>+{FEE_STEP.toFixed(2)}</Text>
          </TouchableOpacity>
        </View>
      </View>

      <Text style={styles.label}>Método de pago</Text>
      <Text style={styles.hint}>El repartidor cobra con este método al entregar</Text>
      <View style={styles.methodRow}>
        {PAYMENT_METHODS.map(({ value, label, icon }) => (
          <TouchableOpacity
            key={value}
            style={[styles.methodButton, paymentMethod === value && styles.methodButtonActive]}
            onPress={() => setPaymentMethod(value)}
          >
            <Ionicons name={icon} size={18} color={paymentMethod === value ? '#FFFFFF' : Colors.textPrimary} />
            <Text style={[styles.methodText, paymentMethod === value && styles.methodTextActive]}>
              {label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* `paying` cubre la ventana entre crear el pedido y abrir la pasarela:
          sin eso el botón vuelve a quedar activo y se puede pedir dos veces. */}
      <TouchableOpacity
        style={[styles.button, busy && styles.buttonDisabled]}
        onPress={handleCreate}
        disabled={busy}
      >
        {busy ? (
          <ActivityIndicator size="small" color="#000000" />
        ) : (
          <View style={{ alignItems: 'center' }}>
            <Text style={styles.buttonText}>
              {isLoading ? 'Creando...' : paying ? 'Abriendo pago...' : 'Buscar un repartidor'}
            </Text>
            {!isLoading && !paying && (
              <Text style={styles.buttonSubText}>desde {formatCurrency(MIN_FEE)}</Text>
            )}
          </View>
        )}
      </TouchableOpacity>
    </View>
  )
}

const styles = StyleSheet.create({
  content: {
    gap: 6,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginBottom: 4,
  },
  backText: {
    ...typography.caption,
  },
  tripCard: {
    backgroundColor: Colors.background,
    borderRadius: 16,
    padding: 12,
    gap: 6,
  },
  tripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tripAddress: {
    ...typography.caption,
    color: Colors.textPrimary,
    flex: 1,
  },
  tripMeta: {
    ...typography.small,
    color: Colors.textSecondary,
  },
  label: {
    ...typography.caption,
    fontWeight: '600',
    marginTop: 8,
  },
  input: {
    ...clay.input,
    width: '100%',
    marginTop: 6,
  },
  hint: {
    ...typography.small,
    color: Colors.textDisabled,
    marginTop: 2,
  },
  extrasRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.background,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginTop: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  extrasIcon: {
    marginRight: 4,
  },
  extrasTexts: {
    flex: 1,
  },
  extrasTitle: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
  },
  extrasSummary: {
    ...typography.small,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  feeCard: {
    backgroundColor: Colors.background,
    marginTop: 12,
    padding: 14,
    borderRadius: 20,
    gap: 10,
  },
  feeCardTitle: {
    ...typography.bodyBold,
    textAlign: 'center',
  },
  feeHint: {
    ...typography.small,
    color: Colors.textDisabled,
    textAlign: 'center',
    marginBottom: 8,
  },
  feeStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginVertical: 10,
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
  feeStepperButtonDisabled: {
    opacity: 0.4,
  },
  feeStepperLabel: {
    ...typography.small,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  giantInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  giantInputPrefix: {
    fontSize: 28,
    fontWeight: 'bold',
    color: Colors.textPrimary,
    marginRight: 4,
  },
  feeInput: {
    fontSize: 48,
    fontWeight: 'bold',
    color: Colors.textPrimary,
    minWidth: 100,
    textAlign: 'left',
    paddingVertical: 0,
  },
  button: {
    width: '100%',
    backgroundColor: '#CCFF00',
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  methodRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 6,
  },
  methodButton: {
    flexBasis: '47%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: 12,
  },
  methodButtonActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  methodText: {
    ...typography.caption,
    fontWeight: '600',
  },
  methodTextActive: {
    color: '#FFFFFF',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#000000',
  },
  buttonSubText: {
    fontSize: 12,
    fontWeight: '400',
    color: '#000000',
    opacity: 0.8,
    marginTop: 2,
  },
})
