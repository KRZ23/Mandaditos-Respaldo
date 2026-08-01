import React, { useState } from 'react'
import { View, Text, TextInput, TouchableOpacity, Alert, StyleSheet, ActivityIndicator, type TextInputProps } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { useOrderStore } from '../store/orderStore'
import { usePayment, gatewayForMethod } from '../context/PaymentContext'
import { useErrandDraftStore, DEFAULT_FEE, MIN_FEE, MAX_FEE, FEE_STEP } from '../store/errandDraftStore'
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

const MAX_BUDGET = 100

const PAYMENT_METHODS: { value: PaymentMethod; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { value: 'YAPE', label: 'Yape', icon: 'wallet' },
  { value: 'PLIN', label: 'Plin', icon: 'phone-portrait' },
  { value: 'TARJETA', label: 'Tarjeta', icon: 'card' },
  { value: 'EFECTIVO', label: 'Efectivo', icon: 'cash' },
]

interface ErrandDetailsSheetProps {
  /** Distancia y duración del recorrido, si OSRM respondió. */
  routeInfo: RouteInfo | null
  /** Volver a elegir el punto de entrega. */
  onBack: () => void
  /**
   * Campo a renderizar. Dentro de la hoja arrastrable hay que pasar
   * `BottomSheetTextInput` para que la hoja se levante con el teclado.
   */
  InputComponent?: React.ComponentType<TextInputProps>
}

export const ErrandDetailsSheet = ({
  routeInfo,
  onBack,
  InputComponent = TextInput,
}: ErrandDetailsSheetProps) => {
  const {
    description,
    budget,
    pickupAddress,
    pickupCoords,
    deliveryAddress,
    deliveryCoords,
    setDescription,
    setBudget,
    fee,
    setFee,
    reset,
  } = useErrandDraftStore()
  const { isLoading, createOrder } = useOrderStore()
  const { onConfirm, paying, clearError } = usePayment()
  const busy = isLoading || paying
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('EFECTIVO')
  const navigation = useNavigation<DetailsNavProp>()

  const budgetNum = parseFloat(budget)
  const hasBudget = budget.length > 0 && !isNaN(budgetNum)

  const handleFeeStep = (delta: number) => {
    const next = Math.min(MAX_FEE, Math.max(MIN_FEE, Math.round((fee + delta) * 2) / 2))
    setFee(next)
  }

  const handleCreate = async () => {
    if (!description.trim()) {
      Alert.alert('Error', 'Describe el producto que necesitas')
      return
    }
    if (!pickupAddress.trim()) {
      Alert.alert('Error', 'Falta la dirección de compra')
      return
    }
    if (!deliveryAddress.trim()) {
      Alert.alert('Error', 'Falta la dirección de entrega')
      return
    }
    if (isNaN(budgetNum) || budgetNum <= 0) {
      Alert.alert('Error', 'El presupuesto debe ser mayor a 0')
      return
    }
    if (budgetNum > MAX_BUDGET) {
      Alert.alert('Error', `El presupuesto máximo es S/ ${MAX_BUDGET}`)
      return
    }

    const orderId = await createOrder({
      itemDescription: description.trim(),
      pickupAddress: pickupAddress.trim(),
      pickupCoordinates: pickupCoords ?? undefined,
      deliveryAddress: deliveryAddress.trim(),
      deliveryCoordinates: deliveryCoords ?? undefined,
      estimatedBudget: budgetNum,
      deliveryFee: fee,
      paymentMethod,
    })

    if (!orderId) {
      Alert.alert('Error', 'No se pudo crear el pedido')
      return
    }

    // El pedido ya existe en el backend — limpiamos el borrador para no dejar
    // los datos cargados al volver (reenviarlos crearía un pedido duplicado).
    reset()

    // Solo tarjeta tiene pasarela activa (Stripe). Yape/Plin quedan registrados
    // en el pedido y se cobran fuera de la app mientras TAYPI siga en standby.
    const gateway = gatewayForMethod(paymentMethod)
    if (!gateway) {
      navigation.navigate('MyErrands')
      return
    }

    // Si la pasarela no abre, quedarse acá: navegar igual mostraba un parpadeo
    // a Payment y una vuelta sin explicación, con el pedido ya creado.
    const opened = await onConfirm(orderId, gateway)
    if (!opened) {
      Alert.alert(
        'No se pudo iniciar el pago',
        'El mandado quedó creado. Puedes reintentar el pago desde Mis Mandados.',
      )
      clearError()
      navigation.navigate('MyErrands')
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
          <Ionicons name="storefront" size={16} color={Colors.mapStore} />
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

      <Text style={styles.label}>¿Qué necesitas comprar?</Text>
      <InputComponent
        style={styles.input}
        value={description}
        onChangeText={setDescription}
        placeholder="Ej: 1 kg de arroz, 2 latas de leche..."
        placeholderTextColor={Colors.textDisabled}
        multiline
      />

      <Text style={styles.label}>Presupuesto máximo (S/)</Text>
      <InputComponent
        style={styles.input}
        value={budget}
        onChangeText={setBudget}
        placeholder={`Máximo S/ ${MAX_BUDGET}`}
        placeholderTextColor={Colors.textDisabled}
        keyboardType="numeric"
      />
      <Text style={styles.hint}>El presupuesto no puede superar los S/ {MAX_BUDGET}</Text>

      <View style={styles.feeRow}>
        <Text style={styles.feeLabel}>Tarifa de envío (S/)</Text>
        <Text style={styles.feeValue}>{formatCurrency(fee)}</Text>
      </View>
      <View style={styles.stepperRow}>
        <TouchableOpacity
          style={[styles.stepperButton, fee <= MIN_FEE && styles.stepperButtonDisabled]}
          onPress={() => handleFeeStep(-FEE_STEP)}
          disabled={fee <= MIN_FEE}
        >
          <Ionicons name="remove" size={22} color={Colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.feeValueBold}>{formatCurrency(fee)}</Text>
        <TouchableOpacity
          style={[styles.stepperButton, fee >= MAX_FEE && styles.stepperButtonDisabled]}
          onPress={() => handleFeeStep(FEE_STEP)}
          disabled={fee >= MAX_FEE}
        >
          <Ionicons name="add" size={22} color={Colors.textPrimary} />
        </TouchableOpacity>
      </View>
      <View style={styles.feeTrack}>
        <View style={[styles.feeFill, { width: `${((fee - MIN_FEE) / (MAX_FEE - MIN_FEE)) * 100}%` }]} />
      </View>
      <Text style={styles.feeHint}>S/ 0.50 por toque · Sube la tarifa para que un repartidor la acepte más rápido</Text>
      {hasBudget && (
        <View style={styles.feeRow}>
          <Text style={styles.feeLabelBold}>Total a autorizar</Text>
          <Text style={styles.feeValueBold}>{formatCurrency(budgetNum + fee)}</Text>
        </View>
      )}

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
          <ActivityIndicator size="small" color="#FFFFFF" />
        ) : (
          <Ionicons name="send" size={20} color="#FFFFFF" />
        )}
        <Text style={styles.buttonText}>
          {isLoading ? 'Creando...' : paying ? 'Abriendo pago...' : 'Solicitar Mandado'}
        </Text>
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
  feeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  feeLabel: {
    ...typography.caption,
  },
  feeValue: {
    ...typography.caption,
    fontWeight: '600',
  },
  feeLabelBold: {
    ...typography.bodyBold,
  },
  feeValueBold: {
    ...typography.bodyBold,
    color: Colors.primary,
  },
  feeEditorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  stepperButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...clayShadow,
  },
  stepperButtonDisabled: {
    opacity: 0.4,
  },
  feeTrack: {
    marginTop: 12,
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
  feeHint: {
    ...typography.small,
    color: Colors.textDisabled,
    marginTop: 6,
  },
  button: {
    ...clay.buttonPrimary,
    marginTop: 16,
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
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
})
