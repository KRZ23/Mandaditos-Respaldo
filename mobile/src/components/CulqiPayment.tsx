import React, { useState, useEffect, useCallback } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  TouchableOpacity,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../theme/colors'
import { typography, spacing, radius, clayShadow } from '../theme/claymorphism'
import { useCulqi } from '../hooks/useCulqi'
import { CulqiCardForm } from './CulqiCardForm'
import type { CardData } from '../hooks/useCulqi'

export type PaymentStatus = 'idle' | 'tokenizing' | 'processing' | 'polling' | 'success' | 'failed'

interface CulqiPaymentProps {
  /** Order ID to pay */
  orderId: string
  /** Amount to display (optional) */
  amount?: number
  /** Currency code */
  currency?: string
  /** Called when payment succeeds */
  onSuccess?: (orderId: string) => void
  /** Called when payment fails */
  onError?: (orderId: string, error: string) => void
  /** Called when user cancels */
  onCancel?: () => void
}

/**
 * Modular Culqi payment component.
 *
 * Flow:
 * 1. User enters card data → CulqiCardForm
 * 2. Tokenize via Culqi API → useCulqi.createToken()
 * 3. Process payment via backend → useCulqi.processPayment()
 * 4. Poll for webhook confirmation → useCulqi.checkPaymentStatus()
 *
 * Usage:
 * ```tsx
 * <CulqiPayment
 *   orderId="abc-123"
 *   amount={25.50}
 *   onSuccess={(id) => console.log('Paid!', id)}
 * />
 * ```
 */
export function CulqiPayment({
  orderId,
  amount,
  currency = 'PEN',
  onSuccess,
  onError,
  onCancel,
}: CulqiPaymentProps) {
  const { createToken, processPayment, checkPaymentStatus, loading, error, clearError } = useCulqi()
  const [status, setStatus] = useState<PaymentStatus>('idle')

  // Poll for payment confirmation after processing
  useEffect(() => {
    if (status !== 'polling') return

    let cancelled = false
    let attempts = 0
    const maxAttempts = 20

    const poll = async () => {
      while (!cancelled && attempts < maxAttempts) {
        const result = await checkPaymentStatus(orderId)

        if (result === 'paid') {
          setStatus('success')
          onSuccess?.(orderId)
          return
        }

        if (result === 'failed') {
          setStatus('failed')
          onError?.(orderId, 'Pago fallido')
          return
        }

        attempts++
        await new Promise((r) => setTimeout(r, 1000))
      }

      if (!cancelled) {
        setStatus('failed')
        onError?.(orderId, 'Tiempo de espera agotado')
      }
    }

    poll()

    return () => {
      cancelled = true
    }
  }, [status, orderId, checkPaymentStatus, onSuccess, onError])

  const handleCardSubmit = useCallback(async (cardData: CardData) => {
    setStatus('tokenizing')
    clearError()

    // Step 1: Create Culqi token
    const token = await createToken(cardData)
    if (!token) {
      setStatus('failed')
      onError?.(orderId, error || 'Error al crear token')
      return
    }

    // Step 2: Process payment
    setStatus('processing')
    const success = await processPayment(orderId, 'TARJETA', token.id)
    if (!success) {
      setStatus('failed')
      onError?.(orderId, error || 'Error al procesar pago')
      return
    }

    // Step 3: Poll for confirmation
    setStatus('polling')
  }, [orderId, createToken, processPayment, clearError, error, onError])

  // ── Success State ──
  if (status === 'success') {
    return (
      <View style={styles.centerContainer}>
        <View style={styles.successIcon}>
          <Ionicons name="checkmark-circle" size={64} color={Colors.success} />
        </View>
        <Text style={styles.successTitle}>¡Pago Exitoso!</Text>
        <Text style={styles.successText}>
          Tu pago de {currency} {amount?.toFixed(2)} ha sido procesado.
        </Text>
      </View>
    )
  }

  // ── Processing/Polling States ──
  if (status === 'tokenizing' || status === 'processing' || status === 'polling') {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color={Colors.primary} />
        <Text style={styles.processingText}>
          {status === 'tokenizing' && 'Cifrando datos...'}
          {status === 'processing' && 'Procesando pago...'}
          {status === 'polling' && 'Confirmando pago...'}
        </Text>
      </View>
    )
  }

  // ── Failed State ──
  if (status === 'failed') {
    return (
      <View style={styles.centerContainer}>
        <View style={styles.errorIcon}>
          <Ionicons name="close-circle" size={64} color={Colors.error} />
        </View>
        <Text style={styles.errorTitle}>Pago Fallido</Text>
        <Text style={styles.errorText}>{error || 'Intenta de nuevo'}</Text>

        <View style={styles.actions}>
          <TouchableOpacity style={styles.retryButton} onPress={() => setStatus('idle')}>
            <Ionicons name="refresh" size={18} color="#FFF" />
            <Text style={styles.retryText}>Reintentar</Text>
          </TouchableOpacity>

          {onCancel && (
            <TouchableOpacity style={styles.cancelButton} onPress={onCancel}>
              <Text style={styles.cancelText}>Cancelar</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    )
  }

  // ── Idle: Show Card Form ──
  return (
    <View style={styles.container}>
      {/* Amount display */}
      {amount !== undefined && (
        <View style={styles.amountCard}>
          <Text style={styles.amountLabel}>Total a pagar</Text>
          <Text style={styles.amountValue}>
            {currency} {amount.toFixed(2)}
          </Text>
        </View>
      )}

      <CulqiCardForm
        onSubmit={handleCardSubmit}
        loading={loading}
        error={error}
        onCancel={onCancel}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.md,
  },
  // Amount card
  amountCard: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    alignItems: 'center',
    marginBottom: spacing.md,
    ...clayShadow,
  },
  amountLabel: {
    ...typography.caption,
    marginBottom: spacing.xs,
  },
  amountValue: {
    ...typography.display,
    color: Colors.primary,
  },
  // Success
  successIcon: {
    marginBottom: spacing.sm,
  },
  successTitle: {
    ...typography.headline,
    color: Colors.success,
  },
  successText: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  // Processing
  processingText: {
    ...typography.body,
    color: Colors.textSecondary,
    marginTop: spacing.sm,
  },
  // Error
  errorIcon: {
    marginBottom: spacing.sm,
  },
  errorTitle: {
    ...typography.headline,
    color: Colors.error,
  },
  errorText: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  // Actions
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  retryButton: {
    backgroundColor: Colors.primary,
    borderRadius: radius.lg,
    paddingVertical: 14,
    paddingHorizontal: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.20,
    shadowRadius: 12,
    elevation: 4,
  },
  retryText: {
    fontFamily: 'NunitoSans_700Bold',
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  cancelButton: {
    backgroundColor: Colors.surface,
    borderRadius: radius.lg,
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderWidth: 1,
    borderColor: Colors.border,
    ...clayShadow,
  },
  cancelText: {
    ...typography.bodyBold,
    color: Colors.textSecondary,
  },
})
