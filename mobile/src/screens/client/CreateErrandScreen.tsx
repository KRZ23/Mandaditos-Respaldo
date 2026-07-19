import React, { useState } from 'react'
import { View, Text, TextInput, TouchableOpacity, ScrollView, Alert, StyleSheet } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import { Ionicons } from '@expo/vector-icons'
import { useOrderStore } from '../../store/orderStore'
import { Colors } from '../../theme/colors'
import { formatCurrency } from '../../utils'
import type { ClientTabParamList } from '../../types/navigation'
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs'

type CreateErrandNavProp = BottomTabNavigationProp<ClientTabParamList, 'CreateErrand'>

export const CreateErrandScreen = () => {
  const [description, setDescription] = useState('')
  const [pickupAddress, setPickupAddress] = useState('')
  const [deliveryAddress, setDeliveryAddress] = useState('')
  const [budget, setBudget] = useState('')
  const { isLoading, createOrder, authorizePayment } = useOrderStore()
  const navigation = useNavigation<CreateErrandNavProp>()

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
      deliveryFee: 0,
    })

    if (!orderId) {
      Alert.alert('Error', 'No se pudo crear el pedido')
      return
    }

    const result = await authorizePayment(orderId)
    if (result === 'failed') {
      Alert.alert('Error', 'El pago fue rechazado')
      return
    }
    if (result === 'canceled') return

    navigation.navigate('Tracking')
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

        <TouchableOpacity
          style={[styles.button, isLoading && styles.buttonDisabled]}
          onPress={handleCreate}
          disabled={isLoading}
        >
          <Ionicons name="send" size={20} color={Colors.textPrimary} />
          <Text style={styles.buttonText}>
            {isLoading ? 'Creando...' : 'Solicitar Mandado'}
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
    paddingBottom: 16,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: Colors.textPrimary,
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
    fontSize: 14,
    fontWeight: '600',
    color: Colors.textSecondary,
    marginTop: 8,
  },
  fieldIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
  },
  input: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 16,
    color: Colors.textPrimary,
    marginTop: 6,
  },
  hint: {
    fontSize: 12,
    color: Colors.textDisabled,
    marginTop: 2,
  },
  button: {
    backgroundColor: Colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 16,
    borderRadius: 12,
    marginTop: 24,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: Colors.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
})
