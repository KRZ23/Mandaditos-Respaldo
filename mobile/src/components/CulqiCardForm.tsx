import React, { useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { typography, spacing, radius, clayShadow } from '../theme/claymorphism'
import type { CardData } from '../hooks/useCulqi'

interface CulqiCardFormProps {
  /** Called when form is valid and user submits */
  onSubmit: (cardData: CardData) => void
  /** Loading state from parent */
  loading?: boolean
  /** Error message from parent */
  error?: string | null
  /** Called when user cancels */
  onCancel?: () => void
}

/**
 * Card input form for Culqi tokenization.
 *
 * Collects: card number, CVV, expiration (MM/YY), email.
 * Validates locally before calling onSubmit.
 */
export function CulqiCardForm({
  onSubmit,
  loading = false,
  error = null,
  onCancel,
}: CulqiCardFormProps) {
  const [cardNumber, setCardNumber] = useState('')
  const [cvv, setCvv] = useState('')
  const [expMonth, setExpMonth] = useState('')
  const [expYear, setExpYear] = useState('')
  const [email, setEmail] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)

  const formatCardNumber = (text: string) => {
    const cleaned = text.replace(/\D/g, '').slice(0, 16)
    return cleaned.replace(/(.{4})/g, '$1 ').trim()
  }

  const validate = (): boolean => {
    const num = cardNumber.replace(/\s/g, '')
    if (num.length < 13 || num.length > 16) {
      setLocalError('Número de tarjeta inválido')
      return false
    }
    if (cvv.length < 3 || cvv.length > 4) {
      setLocalError('CVV inválido')
      return false
    }
    const month = parseInt(expMonth, 10)
    if (isNaN(month) || month < 1 || month > 12) {
      setLocalError('Mes inválido')
      return false
    }
    const year = parseInt(expYear, 10)
    if (isNaN(year) || year < 2024 || year > 2035) {
      setLocalError('Año inválido')
      return false
    }
    if (!email.includes('@')) {
      setLocalError('Email inválido')
      return false
    }
    setLocalError(null)
    return true
  }

  const handleSubmit = () => {
    if (!validate()) return

    onSubmit({
      number: cardNumber.replace(/\s/g, ''),
      cvv,
      expirationMonth: expMonth.padStart(2, '0'),
      expirationYear: expYear.toString(),
      email,
    })
  }

  const displayError = localError || error

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.container}
    >
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Header */}
        <View style={styles.header}>
          <Ionicons name="card-outline" size={24} color={Colors.primary} />
          <Text style={styles.title}>Datos de Tarjeta</Text>
        </View>

        {/* Card Number */}
        <View style={styles.field}>
          <Text style={styles.label}>Número de Tarjeta</Text>
          <TextInput
            style={styles.input}
            value={cardNumber}
            onChangeText={(t) => setCardNumber(formatCardNumber(t))}
            placeholder="4111 1111 1111 1111"
            placeholderTextColor={Colors.textDisabled}
            keyboardType="numeric"
            maxLength={19}
            editable={!loading}
          />
        </View>

        {/* CVV + Expiry Row */}
        <View style={styles.row}>
          <View style={[styles.field, { flex: 1 }]}>
            <Text style={styles.label}>CVV</Text>
            <TextInput
              style={styles.input}
              value={cvv}
              onChangeText={setCvv}
              placeholder="123"
              placeholderTextColor={Colors.textDisabled}
              keyboardType="numeric"
              maxLength={4}
              secureTextEntry
              editable={!loading}
            />
          </View>

          <View style={[styles.field, { flex: 1 }]}>
            <Text style={styles.label}>Vencimiento</Text>
            <View style={styles.expiryRow}>
              <TextInput
                style={[styles.input, styles.expiryInput]}
                value={expMonth}
                onChangeText={(t) => setExpMonth(t.replace(/\D/g, '').slice(0, 2))}
                placeholder="MM"
                placeholderTextColor={Colors.textDisabled}
                keyboardType="numeric"
                maxLength={2}
                editable={!loading}
              />
              <Text style={styles.expirySep}>/</Text>
              <TextInput
                style={[styles.input, styles.expiryInput]}
                value={expYear}
                onChangeText={(t) => setExpYear(t.replace(/\D/g, '').slice(0, 4))}
                placeholder="AA"
                placeholderTextColor={Colors.textDisabled}
                keyboardType="numeric"
                maxLength={4}
                editable={!loading}
              />
            </View>
          </View>
        </View>

        {/* Email */}
        <View style={styles.field}>
          <Text style={styles.label}>Email</Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            placeholder="tu@email.com"
            placeholderTextColor={Colors.textDisabled}
            keyboardType="email-address"
            autoCapitalize="none"
            editable={!loading}
          />
        </View>

        {/* Error */}
        {displayError && (
          <View style={styles.errorContainer}>
            <Ionicons name="alert-circle" size={16} color={Colors.error} />
            <Text style={styles.errorText}>{displayError}</Text>
          </View>
        )}

        {/* Actions */}
        <View style={styles.actions}>
          {onCancel && (
            <TouchableOpacity
              style={styles.cancelButton}
              onPress={onCancel}
              disabled={loading}
            >
              <Text style={styles.cancelText}>Cancelar</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[styles.payButton, loading && styles.payButtonDisabled]}
            onPress={handleSubmit}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#FFF" size="small" />
            ) : (
              <>
                <Ionicons name="lock-closed" size={18} color="#FFF" />
                <Text style={styles.payText}>Pagar</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {/* Security note */}
        <View style={styles.securityNote}>
          <Ionicons name="shield-checkmark" size={14} color={Colors.success} />
          <Text style={styles.securityText}>
            Pago seguro con Culqi. Tus datos están protegidos.
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  title: {
    ...typography.title,
  },
  field: {
    marginBottom: spacing.md,
  },
  label: {
    ...typography.caption,
    marginBottom: spacing.xs,
  },
  input: {
    ...clayShadow,
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    fontFamily: 'NunitoSans_400Regular',
    color: Colors.textPrimary,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  expiryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  expiryInput: {
    flex: 1,
  },
  expirySep: {
    ...typography.body,
    color: Colors.textSecondary,
  },
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: '#FFF0F0',
    padding: spacing.sm,
    borderRadius: radius.sm,
    marginBottom: spacing.md,
  },
  errorText: {
    ...typography.caption,
    color: Colors.error,
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  cancelButton: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
    ...clayShadow,
  },
  cancelText: {
    ...typography.bodyBold,
    color: Colors.textSecondary,
  },
  payButton: {
    flex: 2,
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.20,
    shadowRadius: 16,
    elevation: 6,
  },
  payButtonDisabled: {
    opacity: 0.7,
  },
  payText: {
    fontFamily: 'NunitoSans_700Bold',
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  securityNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  securityText: {
    ...typography.small,
    color: Colors.success,
  },
})
