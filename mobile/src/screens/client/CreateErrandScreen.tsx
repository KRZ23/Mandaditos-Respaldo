import React, { useState, useCallback } from 'react'
import { View, Text, TextInput, TouchableOpacity, ScrollView, Alert, StyleSheet, ActivityIndicator } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import { useFocusEffect } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { useOrderStore } from '../../store/orderStore'
import { usePayment } from '../../context/PaymentContext'
import { Colors } from '../../theme/colors'
import { clay, typography, clayShadow } from '../../theme/claymorphism'
import { formatCurrency } from '../../utils'
import type { ClientTabParamList } from '../../types/navigation'
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs'

type CreateErrandNavProp = BottomTabNavigationProp<ClientTabParamList, 'CreateErrand'>

const DELIVERY_FEE = 5.0

export const CreateErrandScreen = () => {
  const [description, setDescription] = useState('')
  const [pickupAddress, setPickupAddress] = useState('')
  const [deliveryAddress, setDeliveryAddress] = useState('')
  const [budget, setBudget] = useState('')
  const [pickupCoords, setPickupCoords] = useState<{latitude: number; longitude: number} | null>(null)
  const [deliveryCoords, setDeliveryCoords] = useState<{latitude: number; longitude: number} | null>(null)
  const { isLoading, createOrder } = useOrderStore()
  const { paying, paymentError, onConfirm, clearError } = usePayment()
  const navigation = useNavigation<CreateErrandNavProp>()

  useFocusEffect(
    useCallback(() => {
      if (paymentError) {
        Alert.alert('Error', paymentError)
        clearError()
      }
    }, [paymentError, clearError])
  )

  React.useEffect(() => {
    if (pickupAddress.length > 5 && !pickupCoords) {
      setPickupCoords({ latitude: -5.1941, longitude: -80.6327 })
    }
    if (deliveryAddress.length > 5 && !deliveryCoords) {
      setDeliveryCoords({ latitude: -5.1885, longitude: -80.6289 })
    }
  }, [pickupAddress, deliveryAddress])

  const handleCreate = async () => {
    if (!description.trim()) {
      Alert.alert('Error', 'Describe el producto que necesitas')
      return
    }
    if (!pickupAddress.trim()) {
      Alert.alert('Error', 'Ingresa la dirección de compra')
      return
    }
    if (!deliveryAddress.trim()) {
      Alert.alert('Error', 'Ingresa la dirección de entrega')
      return
    }
    const budgetNum = parseFloat(budget)
    if (isNaN(budgetNum) || budgetNum <= 0) {
      Alert.alert('Error', 'El presupuesto debe ser mayor a 0')
      return
    }
    if (budgetNum > 100) {
      Alert.alert('Error', 'El presupuesto máximo es S/ 100')
      return
    }

    const orderId = await createOrder({
      itemDescription: description.trim(),
      pickupAddress: pickupAddress.trim(),
      deliveryAddress: deliveryAddress.trim(),
      estimatedBudget: budgetNum,
      deliveryFee: DELIVERY_FEE,
    })

    if (!orderId) {
      Alert.alert('Error', 'No se pudo crear el pedido')
      return
    }

    await onConfirm(orderId)
    navigation.navigate('Payment')
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Nuevo Mandado</Text>
      </View>

      <ScrollView style={styles.form} contentContainerStyle={styles.formContent}>
        <Text style={styles.label}>¿Qué necesitas comprar?</Text>
        <TextInput
          style={styles.input}
          value={description}
          onChangeText={setDescription}
          placeholder="Ej: 1 kg de arroz, 2 latas de leche..."
          placeholderTextColor={Colors.textDisabled}
          multiline
        />

        <View style={styles.fieldIcon}>
          <Ionicons name="storefront-outline" size={18} color={Colors.mapStore} />
          <Text style={styles.label}>Dirección de compra</Text>
        </View>
        <TextInput
          style={styles.input}
          value={pickupAddress}
          onChangeText={setPickupAddress}
          placeholder="Ej: Mercado Central, Av. Principal 123"
          placeholderTextColor={Colors.textDisabled}
        />

        <View style={styles.fieldIcon}>
          <Ionicons name="home-outline" size={18} color={Colors.mapDelivery} />
          <Text style={styles.label}>Dirección de entrega</Text>
        </View>
        <TextInput
          style={styles.input}
          value={deliveryAddress}
          onChangeText={setDeliveryAddress}
          placeholder="Ej: Calle Los Olivos 456"
          placeholderTextColor={Colors.textDisabled}
        />

        <Text style={styles.label}>Presupuesto máximo (S/)</Text>
        <TextInput
          style={styles.input}
          value={budget}
          onChangeText={setBudget}
          placeholder="Máximo S/ 100"
          placeholderTextColor={Colors.textDisabled}
          keyboardType="numeric"
        />

        <Text style={styles.hint}>El presupuesto no puede superar los S/ 100</Text>

        <View style={styles.feeRow}>
          <Text style={styles.feeLabel}>Tarifa de envío</Text>
          <Text style={styles.feeValue}>{formatCurrency(DELIVERY_FEE)}</Text>
        </View>
        {budget.length > 0 && !isNaN(parseFloat(budget)) && (
          <View style={styles.feeRow}>
            <Text style={styles.feeLabelBold}>Total a autorizar</Text>
            <Text style={styles.feeValueBold}>{formatCurrency(parseFloat(budget) + DELIVERY_FEE)}</Text>
          </View>
        )}

        {(pickupCoords || deliveryCoords) && (
          <View style={styles.mapContainer}>
            <Text style={styles.mapLabel}>Vista previa del recorrido</Text>
            <View style={styles.mapPlaceholder}>
              <Ionicons name="map-outline" size={40} color={Colors.textSecondary} />
              <Text style={styles.mapPlaceholderText}>
                {pickupCoords && deliveryCoords
                  ? 'Mapa: ' + pickupAddress.slice(0, 20) + '... → ' + deliveryAddress.slice(0, 20) + '...'
                  : 'Ingresa ambas direcciones para ver el mapa'}
              </Text>
            </View>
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
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    paddingTop: 60,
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
  form: {
    flex: 1,
  },
  formContent: {
    padding: 20,
    gap: 8,
    paddingBottom: 40,
  },
  label: {
    ...typography.caption,
    fontWeight: '600',
    marginTop: 8,
  },
  fieldIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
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
    marginTop: 24,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
  mapContainer: {
    marginTop: 16,
    marginBottom: 8,
  },
  mapLabel: {
    ...typography.bodyBold,
  },
  mapPlaceholder: {
    height: 120,
    backgroundColor: '#FFF5F0',
    borderRadius: 20,
    borderStyle: 'dashed',
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  mapPlaceholderText: {
    ...typography.small,
    textAlign: 'center',
    paddingHorizontal: 16,
  },
})
