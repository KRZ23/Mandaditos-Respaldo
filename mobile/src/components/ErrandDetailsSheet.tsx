import React, { useCallback } from 'react'
import { View, Text, TextInput, TouchableOpacity, Alert, StyleSheet, ActivityIndicator, type TextInputProps } from 'react-native'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { useOrderStore } from '../store/orderStore'
import { useErrandDraftStore } from '../store/errandDraftStore'
import { usePayment } from '../context/PaymentContext'
import { Colors } from '../theme/colors'
import { clay, typography } from '../theme/claymorphism'
import { formatCurrency, formatDistance, formatDuration } from '../utils'
import type { RouteInfo } from '../services/maps'
import type { ClientTabParamList, RootStackParamList } from '../types/navigation'
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { CompositeNavigationProp } from '@react-navigation/native'

// El mapa vive en el tab Home, pero "Payment" es hermano de ClientTabs en el
// stack raíz — necesita el prop compuesto de ambos navigators.
type DetailsNavProp = CompositeNavigationProp<
  BottomTabNavigationProp<ClientTabParamList, 'Home'>,
  NativeStackNavigationProp<RootStackParamList>
>

const DELIVERY_FEE = 5.0
const MAX_BUDGET = 100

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
    reset,
  } = useErrandDraftStore()
  const { isLoading, createOrder } = useOrderStore()
  const { paying, paymentError, onConfirm, clearError } = usePayment()
  const navigation = useNavigation<DetailsNavProp>()

  useFocusEffect(
    useCallback(() => {
      if (paymentError) {
        Alert.alert('Error', paymentError)
        clearError()
      }
    }, [paymentError, clearError])
  )

  const budgetNum = parseFloat(budget)
  const hasBudget = budget.length > 0 && !isNaN(budgetNum)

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
      deliveryFee: DELIVERY_FEE,
    })

    if (!orderId) {
      Alert.alert('Error', 'No se pudo crear el pedido')
      return
    }

    // El pedido ya existe en el backend — limpiamos el borrador para no dejar
    // los datos cargados al volver (reenviarlos crearía un pedido duplicado).
    reset()

    await onConfirm(orderId)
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
        <Text style={styles.feeLabel}>Tarifa de envío</Text>
        <Text style={styles.feeValue}>{formatCurrency(DELIVERY_FEE)}</Text>
      </View>
      {hasBudget && (
        <View style={styles.feeRow}>
          <Text style={styles.feeLabelBold}>Total a autorizar</Text>
          <Text style={styles.feeValueBold}>{formatCurrency(budgetNum + DELIVERY_FEE)}</Text>
        </View>
      )}

      <TouchableOpacity
        style={[styles.button, (isLoading || paying) && styles.buttonDisabled]}
        onPress={handleCreate}
        disabled={isLoading || paying}
      >
        {(isLoading || paying) ? (
          <ActivityIndicator size="small" color="#FFFFFF" />
        ) : (
          <Ionicons name="send" size={20} color="#FFFFFF" />
        )}
        <Text style={styles.buttonText}>
          {paying ? 'Abriendo pago...' : isLoading ? 'Creando...' : 'Solicitar Mandado'}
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
  button: {
    ...clay.buttonPrimary,
    marginTop: 20,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
})
