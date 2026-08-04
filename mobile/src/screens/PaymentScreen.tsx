import React, { useEffect, useRef, useState } from 'react'
import { View, ActivityIndicator, StyleSheet, Text, Image, TouchableOpacity } from 'react-native'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'
import QRCode from 'react-native-qrcode-svg'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { usePayment } from '../context/PaymentContext'
import { orderService } from '../services'
import { Colors } from '../theme/colors'
import { typography, clayShadow } from '../theme/claymorphism'
import type { RootStackParamList } from '../types/navigation'

const RETURN_URL_PREFIX = 'mandaditos://payment-return'
// El webhook (Stripe o TAYPI) siempre marca payment_status='paid' en la DB,
// más rápido y confiable que cualquier detección de redirect en la WebView —
// esto es la vía principal de detección, no un fallback.
const PAYMENT_STATUS_POLL_MS = 2000

// TAYPI devuelve `qr_code` como payload CCE (empieza en "000201") o como
// base64 de la imagen. Si parece imagen, se renderiza como tal.
const looksLikeBase64Image = (value: string): boolean => {
  if (value.startsWith('data:image')) return true
  return /^[A-Za-z0-9+/]+={0,2}$/.test(value) && value.length > 200 && !value.startsWith('000201')
}

const formatCountdown = (totalSeconds: number): string => {
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}

export const PaymentScreen = () => {
  const { checkoutUrl, qrPayment, paymentMethod, currentOrderId, finishPayment, onConfirm } = usePayment()
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const handled = useRef(false)
  const [confirming, setConfirming] = useState(false)
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)

  const isQrFlow = paymentMethod === 'QR' && !!qrPayment

  useEffect(() => {
    if (!checkoutUrl && !qrPayment && !handled.current) {
      navigation.goBack()
    }
  }, [checkoutUrl, qrPayment, navigation])

  // Countdown de expiración del QR (15 min desde la creación en TAYPI).
  useEffect(() => {
    if (!qrPayment?.expiresAt) return
    const target = new Date(qrPayment.expiresAt).getTime()
    const tick = () => setSecondsLeft(Math.max(0, Math.round((target - Date.now()) / 1000)))
    tick()
    const interval = setInterval(tick, 1000)
    return () => clearInterval(interval)
  }, [qrPayment?.expiresAt])

  const resolvePayment = async (status: string, orderId: string) => {
    if (handled.current) return
    handled.current = true
    setConfirming(true)

    const success = await finishPayment(status, orderId)

    if (success) {
      // Al Home, no a Tracking: pagar no asigna repartidor, el mandado sigue en
      // PENDING_ASSIGNMENT. El borrador ya está en el paso `searching`, así que
      // el usuario cae en el mapa con las ondas — no en una pantalla de
      // seguimiento sin nadie a quien seguir.
      navigation.navigate('ClientTabs', { screen: 'Home' })
    } else {
      navigation.goBack()
    }
  }

  // Poll de estado — funciona igual para Stripe (WebView) y TAYPI (QR).
  useEffect(() => {
    if ((!checkoutUrl && !qrPayment) || !currentOrderId) return

    const interval = setInterval(async () => {
      if (handled.current) return
      try {
        const order = await orderService.getById(currentOrderId)
        if (order.paymentStatus === 'paid') {
          resolvePayment('success', currentOrderId)
        }
      } catch {
        // reintenta en el próximo tick
      }
    }, PAYMENT_STATUS_POLL_MS)

    return () => clearInterval(interval)
  }, [checkoutUrl, qrPayment, currentOrderId])

  if (!checkoutUrl && !qrPayment) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={Colors.primary} />
        {confirming && <Text style={styles.loadingText}>Confirmando pago...</Text>}
      </View>
    )
  }

  // ── Flujo QR (Yape/Plin vía TAYPI) ─────────────────────────
  if (isQrFlow && qrPayment) {
    const expired = qrPayment.expiresAt != null && secondsLeft === 0

    if (expired) {
      return (
        <View style={styles.qrContainer}>
          <Text style={styles.qrTitle}>El código QR expiró</Text>
          <Text style={styles.qrHint}>Los códigos TAYPI vencen a los 15 minutos.</Text>
          <TouchableOpacity
            style={styles.retryButton}
            onPress={() => currentOrderId && onConfirm(currentOrderId, 'QR')}
          >
            <Text style={styles.retryText}>Generar nuevo QR</Text>
          </TouchableOpacity>
        </View>
      )
    }

    const base64Image = looksLikeBase64Image(qrPayment.qrCode)

    return (
      <View style={styles.qrContainer}>
        <Text style={styles.qrTitle}>Paga con Yape, Plin o tu billetera</Text>
        <Text style={styles.qrHint}>Escanea el código con tu aplicación bancaria</Text>

        <View style={styles.qrCard}>
          {base64Image ? (
            <Image
              source={{ uri: qrPayment.qrCode.startsWith('data:')
                ? qrPayment.qrCode
                : `data:image/png;base64,${qrPayment.qrCode}` }}
              style={styles.qrImage}
              resizeMode="contain"
            />
          ) : (
            <QRCode value={qrPayment.qrCode} size={220} color={Colors.textPrimary} backgroundColor="#FFFFFF" />
          )}
        </View>

        {secondsLeft != null && (
          <Text style={styles.qrTimer}>Expira en {formatCountdown(secondsLeft)}</Text>
        )}
        <Text style={styles.qrNote}>El pago se confirma automáticamente al completarse.</Text>

        {confirming && (
          <View style={styles.confirmRow}>
            <ActivityIndicator size="small" color={Colors.primary} />
            <Text style={styles.loadingText}>Confirmando pago...</Text>
          </View>
        )}
      </View>
    )
  }

  // ── Flujo tarjeta (Stripe Checkout en WebView) ─────────────
  const handleDeepLink = (url: string) => {
    if (handled.current) return
    if (!url.startsWith(RETURN_URL_PREFIX)) return

    try {
      const parsed = new URL(url)
      const status = parsed.searchParams.get('status') || 'cancel'
      const orderId = parsed.searchParams.get('order') || ''
      resolvePayment(status, orderId)
    } catch {
      resolvePayment('cancel', '')
    }
  }

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const data = JSON.parse(event.nativeEvent.data) as { status: string; order: string }
      resolvePayment(data.status, data.order)
    } catch {
      // ignore malformed messages
    }
  }

  return (
    <WebView
      source={{ uri: checkoutUrl! }}
      style={styles.webview}
      onShouldStartLoadWithRequest={(req) => {
        if (req.url.startsWith(RETURN_URL_PREFIX)) {
          handleDeepLink(req.url)
          return false
        }
        return true
      }}
      onNavigationStateChange={(navState) => {
        handleDeepLink(navState.url)
      }}
      onMessage={handleMessage}
    />
  )
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
    gap: 12,
  },
  loadingText: {
    ...typography.caption,
  },
  webview: {
    flex: 1,
  },
  qrContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
    padding: 24,
    gap: 10,
  },
  qrTitle: {
    ...typography.title,
    textAlign: 'center',
  },
  qrHint: {
    ...typography.caption,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  qrCard: {
    backgroundColor: Colors.surface,
    borderRadius: 20,
    padding: 16,
    marginTop: 8,
    ...clayShadow,
  },
  qrImage: {
    width: 220,
    height: 220,
  },
  qrTimer: {
    ...typography.bodyBold,
    color: Colors.primary,
    marginTop: 8,
  },
  qrNote: {
    ...typography.small,
    color: Colors.textDisabled,
    textAlign: 'center',
  },
  confirmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  retryButton: {
    ...clayShadow,
    backgroundColor: Colors.primary,
    borderRadius: 20,
    paddingHorizontal: 28,
    paddingVertical: 14,
    marginTop: 16,
  },
  retryText: {
    ...typography.bodyBold,
    color: '#FFFFFF',
  },
})
