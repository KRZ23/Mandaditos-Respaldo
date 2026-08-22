import React, { useState, useEffect, useCallback, useRef } from 'react'
import {
  View,
  Text,
  Image,
  StyleSheet,
  ActivityIndicator,
  TouchableOpacity,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import QRCode from 'react-native-qrcode-svg'
import { Colors } from '../theme/colors'
import { typography, spacing, radius, clayShadow } from '../theme/claymorphism'
import { useCulqi } from '../hooks/useCulqi'
import { CulqiCardForm } from './CulqiCardForm'
import type { CardData, CheckoutStarted } from '../hooks/useCulqi'

export type PaymentStatus = 'idle' | 'tokenizing' | 'processing' | 'polling' | 'success' | 'failed'

/** Los métodos que se cobran DENTRO de la app. El efectivo no pasa por acá. */
export type CulqiMethod = 'TARJETA' | 'YAPE' | 'PLIN'

interface CulqiPaymentProps {
  /** Order ID to pay */
  orderId: string
  /** Método elegido en el checkout. Tarjeta pide datos; Yape/Plin pintan un QR. */
  method?: CulqiMethod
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

/** Culqi manda el QR como payload CCE (empieza en "000201") o como imagen base64. */
const looksLikeBase64Image = (value: string): boolean => {
  if (value.startsWith('data:image')) return true
  return /^[A-Za-z0-9+/]+={0,2}$/.test(value) && value.length > 200 && !value.startsWith('000201')
}

const formatCountdown = (totalSeconds: number): string => {
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}

/**
 * Cobro con Culqi de un pedido ya creado. Es el único punto de la app donde se
 * cobra: los mandados se pagan fuera y no llegan acá.
 *
 * Tarjeta:
 * 1. El cliente escribe la tarjeta → CulqiCardForm
 * 2. Se tokeniza contra Culqi → useCulqi.createToken()
 * 3. El backend crea el cargo → useCulqi.processPayment()
 * 4. Se espera la confirmación del webhook → useCulqi.checkPaymentStatus()
 *
 * Yape / Plin:
 * 1. El backend crea la orden de pago y devuelve el QR → processPayment()
 * 2. El cliente lo escanea desde su billetera
 * 3. Misma espera de la confirmación del webhook
 */
export function CulqiPayment({
  orderId,
  method = 'TARJETA',
  amount,
  currency = 'PEN',
  onSuccess,
  onError,
  onCancel,
}: CulqiPaymentProps) {
  const { createToken, processPayment, checkPaymentStatus, loading, error, clearError } = useCulqi()
  const [status, setStatus] = useState<PaymentStatus>('idle')
  const [qr, setQr] = useState<CheckoutStarted | null>(null)
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)

  const isWallet = method === 'YAPE' || method === 'PLIN'

  // Poll for payment confirmation after processing
  useEffect(() => {
    if (status !== 'polling') return

    let cancelled = false
    let attempts = 0
    // El QR lo paga una persona desde otra app: hay que darle minutos, no los
    // veinte segundos que bastaban para un cargo con tarjeta.
    const maxAttempts = isWallet ? 300 : 20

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
  }, [status, orderId, isWallet, checkPaymentStatus, onSuccess, onError])

  // Cuenta atrás del QR: Culqi lo vence a los 30 minutos.
  useEffect(() => {
    if (!qr?.expiresAt) return
    const target = new Date(qr.expiresAt).getTime()
    const tick = () => setSecondsLeft(Math.max(0, Math.round((target - Date.now()) / 1000)))
    tick()
    const interval = setInterval(tick, 1000)
    return () => clearInterval(interval)
  }, [qr?.expiresAt])

  const startWalletPayment = useCallback(async () => {
    setStatus('processing')
    clearError()
    setQr(null)

    const started = await processPayment(orderId, method)
    if (!started?.qrCode) {
      setStatus('failed')
      onError?.(orderId, error || 'No pudimos generar el código de pago')
      return
    }

    setQr(started)
    setStatus('polling')
  }, [orderId, method, processPayment, clearError, error, onError])

  // Yape/Plin no piden datos: el QR se pide al abrir la pantalla.
  const requested = useRef(false)
  useEffect(() => {
    if (!isWallet || requested.current || status !== 'idle') return
    requested.current = true
    startWalletPayment()
  }, [isWallet, status, startWalletPayment])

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
    const started = await processPayment(orderId, 'TARJETA', token.id)
    if (!started) {
      setStatus('failed')
      onError?.(orderId, error || 'Error al procesar pago')
      return
    }

    // Step 3: Poll for confirmation
    setStatus('polling')
  }, [orderId, createToken, processPayment, clearError, error, onError])

  const retry = useCallback(() => {
    requested.current = false
    setQr(null)
    setSecondsLeft(null)
    setStatus('idle')
  }, [])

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
          <TouchableOpacity style={styles.retryButton} onPress={retry}>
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

  // ── QR de Yape/Plin, ya generado y esperando al cliente ──
  if (qr?.qrCode && status === 'polling') {
    const expired = secondsLeft === 0
    if (expired) {
      return (
        <View style={styles.centerContainer}>
          <Text style={styles.errorTitle}>El código expiró</Text>
          <Text style={styles.errorText}>Genera uno nuevo para seguir con el pago.</Text>
          <TouchableOpacity style={styles.retryButton} onPress={retry}>
            <Ionicons name="refresh" size={18} color="#FFF" />
            <Text style={styles.retryText}>Generar otro</Text>
          </TouchableOpacity>
        </View>
      )
    }

    return (
      <View style={styles.centerContainer}>
        <Text style={styles.qrTitle}>Paga con {method === 'YAPE' ? 'Yape' : 'Plin'}</Text>
        <Text style={styles.qrHint}>Escanea el código desde tu billetera</Text>

        <View style={[styles.qrCard, clayShadow]}>
          {looksLikeBase64Image(qr.qrCode) ? (
            <Image
              source={{
                uri: qr.qrCode.startsWith('data:')
                  ? qr.qrCode
                  : `data:image/png;base64,${qr.qrCode}`,
              }}
              style={styles.qrImage}
              resizeMode="contain"
            />
          ) : (
            <QRCode value={qr.qrCode} size={220} color={Colors.textPrimary} backgroundColor="#FFFFFF" />
          )}
        </View>

        {amount !== undefined && (
          <Text style={styles.amountValue}>
            {currency} {amount.toFixed(2)}
          </Text>
        )}
        {secondsLeft != null && (
          <Text style={styles.qrTimer}>Expira en {formatCountdown(secondsLeft)}</Text>
        )}

        <View style={styles.confirmRow}>
          <ActivityIndicator size="small" color={Colors.primary} />
          <Text style={styles.processingText}>Esperando la confirmación…</Text>
        </View>

        {onCancel && (
          <TouchableOpacity style={styles.cancelButton} onPress={onCancel}>
            <Text style={styles.cancelText}>Pagar después</Text>
          </TouchableOpacity>
        )}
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
          {status === 'processing' && (isWallet ? 'Generando el código...' : 'Procesando pago...')}
          {status === 'polling' && 'Confirmando pago...'}
        </Text>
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
  // QR
  qrTitle: {
    ...typography.headline,
  },
  qrHint: {
    ...typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  qrCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.lg,
    padding: spacing.md,
  },
  qrImage: {
    width: 220,
    height: 220,
  },
  qrTimer: {
    ...typography.bodyBold,
    color: Colors.warning,
  },
  confirmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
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
