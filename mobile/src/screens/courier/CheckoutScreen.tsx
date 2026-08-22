import React, { useState } from 'react'
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Colors } from '../../theme/colors'
import { typography, clayShadow, radius, spacing } from '../../theme/claymorphism'
import type { CourierStackParamList } from '../../types/navigation'

type NavigationProp = NativeStackNavigationProp<CourierStackParamList, 'Checkout'>

export const CheckoutScreen = () => {
  const navigation = useNavigation<NavigationProp>()
  const [address, setAddress] = useState('')
  const [notes, setNotes] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<'yape' | 'card' | 'cash'>('card')

  const subtotal = 60.00
  const deliveryFee = 5.00
  const total = subtotal + deliveryFee

  const handlePlaceOrder = () => {
    // TODO: Process payment with Culqi
    navigation.replace('OrderSuccess', { orderId: 'mock-order-id' })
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
            onChangeText={setAddress}
          />
          <TextInput
            style={[styles.input, styles.notesInput]}
            placeholder="Instrucciones de entrega (opcional)"
            placeholderTextColor={Colors.textDisabled}
            value={notes}
            onChangeText={setNotes}
            multiline
          />
        </View>

        <View style={[styles.section, clayShadow]}>
          <Text style={styles.sectionTitle}>Método de pago</Text>
          
          <TouchableOpacity
            style={[styles.paymentOption, paymentMethod === 'yape' && styles.paymentSelected]}
            onPress={() => setPaymentMethod('yape')}
          >
            <View style={[styles.paymentIcon, { backgroundColor: '#E8F8F5' }]}>
              <Ionicons name="phone-portrait-outline" size={24} color={Colors.success} />
            </View>
            <Text style={styles.paymentName}>Yape</Text>
            <View style={styles.paymentRadio}>
              {paymentMethod === 'yape' && <View style={styles.paymentRadioSelected} />}
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.paymentOption, paymentMethod === 'card' && styles.paymentSelected]}
            onPress={() => setPaymentMethod('card')}
          >
            <View style={[styles.paymentIcon, { backgroundColor: '#FFF1ED' }]}>
              <Ionicons name="card-outline" size={24} color={Colors.primary} />
            </View>
            <Text style={styles.paymentName}>Tarjeta</Text>
            <View style={styles.paymentRadio}>
              {paymentMethod === 'card' && <View style={styles.paymentRadioSelected} />}
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.paymentOption, paymentMethod === 'cash' && styles.paymentSelected]}
            onPress={() => setPaymentMethod('cash')}
          >
            <View style={[styles.paymentIcon, { backgroundColor: '#F3F4F6' }]}>
              <Ionicons name="cash-outline" size={24} color={Colors.textSecondary} />
            </View>
            <Text style={styles.paymentName}>Efectivo</Text>
            <View style={styles.paymentRadio}>
              {paymentMethod === 'cash' && <View style={styles.paymentRadioSelected} />}
            </View>
          </TouchableOpacity>
        </View>

        <View style={[styles.section, clayShadow]}>
          <Text style={styles.sectionTitle}>Resumen del pedido</Text>
          
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Subtotal</Text>
            <Text style={styles.summaryValue}>S/ {subtotal.toFixed(2)}</Text>
          </View>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Envío</Text>
            <Text style={styles.summaryValue}>S/ {deliveryFee.toFixed(2)}</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.summaryRow}>
            <Text style={styles.totalLabel}>Total</Text>
            <Text style={styles.totalValue}>S/ {total.toFixed(2)}</Text>
          </View>
        </View>

        <View style={styles.bottomSpacer} />
      </ScrollView>

      <View style={[styles.bottomBar, clayShadow]}>
        <TouchableOpacity
          style={[styles.payButton, clayShadow]}
          onPress={handlePlaceOrder}
        >
          <Ionicons name="lock-closed" size={20} color="#FFFFFF" />
          <Text style={styles.payButtonText}>Pagar S/ {total.toFixed(2)}</Text>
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
    backgroundColor: '#FFF1ED',
  },
  paymentIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  paymentName: {
    ...typography.bodyBold,
    flex: 1,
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
    color: Colors.primary,
  },
  bottomBar: {
    backgroundColor: Colors.surface,
    padding: spacing.margin,
  },
  payButton: {
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  payButtonText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
  bottomSpacer: {
    height: spacing.xxl,
  },
})
