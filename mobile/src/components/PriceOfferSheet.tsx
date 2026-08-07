import React, { useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, Switch, type TextInputProps, TextInput } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { typography, radius } from '../theme/claymorphism'
import { useErrandDraftStore, MIN_FEE } from '../store/errandDraftStore'
import type { PaymentMethod } from '../types'

interface PriceOfferSheetProps {
  onDone: () => void
  InputComponent?: React.ComponentType<TextInputProps>
  onInputFocus?: () => void
}

const PAYMENT_METHODS: { value: PaymentMethod; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { value: 'EFECTIVO', label: 'Efectivo', icon: 'cash' },
  { value: 'YAPE', label: 'Yape', icon: 'wallet' },
  { value: 'PLIN', label: 'Plin', icon: 'phone-portrait' },
]

export const PriceOfferSheet = ({
  onDone,
  InputComponent = TextInput,
  onInputFocus,
}: PriceOfferSheetProps) => {
  const fee = useErrandDraftStore((s) => s.fee)
  const setFee = useErrandDraftStore((s) => s.setFee)
  const paymentMethod = useErrandDraftStore((s) => s.paymentMethod)
  const setPaymentMethod = useErrandDraftStore((s) => s.setPaymentMethod)
  const recipientPays = useErrandDraftStore((s) => s.recipientPays)
  const setRecipientPays = useErrandDraftStore((s) => s.setRecipientPays)

  const [feeInput, setFeeInput] = useState(() => (fee > 0 ? fee.toFixed(2) : ''))
  const [showMethods, setShowMethods] = useState(false)

  const commitFee = () => {
    const parsed = Number.parseFloat(feeInput.replace(',', '.'))
    if (!Number.isFinite(parsed) || parsed < MIN_FEE) {
      setFeeInput(MIN_FEE.toFixed(2))
      setFee(MIN_FEE)
      return
    }
    const next = Math.round(parsed * 2) / 2
    setFeeInput(next.toFixed(2))
    setFee(next)
  }

  const activeMethod = PAYMENT_METHODS.find((m) => m.value === paymentMethod) || PAYMENT_METHODS[0]

  return (
    <View style={styles.content}>
      <View style={styles.header}>
        <Text style={styles.title}>Ofrece tu precio</Text>
        <TouchableOpacity style={styles.closeButton} onPress={onDone}>
          <Ionicons name="close" size={20} color={Colors.textSecondary} />
        </TouchableOpacity>
      </View>

      <View style={styles.inputContainer}>
        <Text style={styles.currency}>S/</Text>
        <InputComponent
          style={styles.priceInput}
          value={feeInput}
          onChangeText={setFeeInput}
          onFocus={onInputFocus}
          onBlur={commitFee}
          onSubmitEditing={commitFee}
          placeholder="0.00"
          placeholderTextColor={Colors.textDisabled}
          keyboardType="decimal-pad"
          selectTextOnFocus
          returnKeyType="done"
        />
      </View>

      <View style={styles.separator} />

      <TouchableOpacity style={styles.methodSelectorRow} onPress={() => setShowMethods(!showMethods)}>
        <Ionicons name={activeMethod.icon} size={20} color={Colors.mapStore} />
        <Text style={styles.methodSelectorText}>{activeMethod.label}</Text>
        <Ionicons name={showMethods ? "chevron-up" : "chevron-down"} size={20} color={Colors.textSecondary} />
      </TouchableOpacity>

      {showMethods && (
        <View style={styles.methodsDropdown}>
          {PAYMENT_METHODS.map((m) => (
            <TouchableOpacity
              key={m.value}
              style={[styles.methodOption, paymentMethod === m.value && styles.methodOptionActive]}
              onPress={() => {
                setPaymentMethod(m.value)
                setShowMethods(false)
              }}
            >
              <Ionicons
                name={m.icon}
                size={20}
                color={paymentMethod === m.value ? '#FFFFFF' : Colors.textPrimary}
              />
              <Text style={[styles.methodOptionText, paymentMethod === m.value && styles.methodOptionTextActive]}>
                {m.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      <View style={styles.tagsRow}>
        <View style={styles.tag}>
          <Ionicons name="checkmark" size={14} color="#FFFFFF" />
          <Text style={styles.tagText}>Moto ~ S/ {MIN_FEE.toFixed(2)}</Text>
        </View>
        <View style={styles.tag}>
          <Ionicons name="checkmark" size={14} color="#FFFFFF" />
          <Text style={styles.tagText}>Auto ~ S/ {(MIN_FEE * 2).toFixed(2)}</Text>
        </View>
      </View>

      <View style={styles.toggleRow}>
        <View style={styles.toggleTextContainer}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name="cash-outline" size={20} color={Colors.textPrimary} />
            <Text style={styles.toggleTitle}>El destinatario paga el envío</Text>
          </View>
          <Text style={styles.toggleSubtitle}>Al repartidor, cuando el paquete llegue</Text>
        </View>
        <Switch
          value={recipientPays}
          onValueChange={setRecipientPays}
          trackColor={{ false: Colors.border, true: Colors.primary }}
          thumbColor="#FFFFFF"
        />
      </View>

      <TouchableOpacity style={styles.button} onPress={onDone}>
        <Text style={styles.buttonText}>Terminado</Text>
      </TouchableOpacity>
    </View>
  )
}

const styles = StyleSheet.create({
  content: {
    gap: 12,
    paddingBottom: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  title: {
    ...typography.title,
    color: Colors.textPrimary,
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  currency: {
    fontSize: 48,
    fontWeight: 'bold',
    color: Colors.textPrimary,
    marginRight: 8,
  },
  priceInput: {
    flex: 1,
    fontSize: 48,
    fontWeight: 'bold',
    color: Colors.textPrimary,
    paddingVertical: 0,
  },
  separator: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 4,
  },
  methodSelectorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: radius.md,
    gap: 12,
  },
  methodSelectorText: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
    flex: 1,
  },
  methodsDropdown: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: -4,
    marginBottom: 4,
  },
  methodOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.surface,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  methodOptionActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  methodOptionText: {
    ...typography.caption,
    fontWeight: '600',
  },
  methodOptionTextActive: {
    color: '#FFFFFF',
  },
  tagsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#1C3E25', // Dark green matching screenshot
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
  },
  tagText: {
    ...typography.small,
    color: '#FFFFFF',
    fontWeight: '600',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.surface,
    padding: 16,
    borderRadius: radius.lg,
    marginTop: 12,
  },
  toggleTextContainer: {
    flex: 1,
    gap: 2,
  },
  toggleTitle: {
    ...typography.bodyBold,
    color: Colors.textPrimary,
  },
  toggleSubtitle: {
    ...typography.small,
    color: Colors.textSecondary,
    marginLeft: 28,
  },
  // Es la acción principal de la hoja: cierra el precio y vuelve al resumen.
  // Estaba en blanco sobre blanco con el texto gris —copiado de una captura—
  // y no se leía como algo pulsable.
  button: {
    backgroundColor: Colors.primary,
    paddingVertical: 16,
    borderRadius: radius.lg,
    alignItems: 'center',
    marginTop: 16,
  },
  buttonText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
})
