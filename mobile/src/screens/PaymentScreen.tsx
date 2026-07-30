import React, { useEffect, useRef, useState } from 'react'
import { View, ActivityIndicator, StyleSheet, Text } from 'react-native'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { usePayment } from '../context/PaymentContext'
import { orderService } from '../services'
import { Colors } from '../theme/colors'
import { typography } from '../theme/claymorphism'
import type { RootStackParamList } from '../types/navigation'

const RETURN_URL_PREFIX = 'mandaditos://payment-return'
// El webhook de Stripe siempre marca payment_status='paid' en la DB, más
// rápido y confiable que cualquier detección de redirect en la WebView —
// esto es la vía principal de detección, no un fallback.
const PAYMENT_STATUS_POLL_MS = 2000

export const PaymentScreen = () => {
  const { checkoutUrl, currentOrderId, finishPayment } = usePayment()
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const handled = useRef(false)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    if (!checkoutUrl && !handled.current) {
      navigation.goBack()
    }
  }, [checkoutUrl, navigation])

  const resolvePayment = async (status: string, orderId: string) => {
    if (handled.current) return
    handled.current = true
    setConfirming(true)

    const success = await finishPayment(status, orderId)

    if (success) {
      navigation.navigate('ClientTabs', { screen: 'Tracking' })
    } else {
      navigation.goBack()
    }
  }

  useEffect(() => {
    if (!checkoutUrl || !currentOrderId) return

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
  }, [checkoutUrl, currentOrderId])

  if (!checkoutUrl) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={Colors.primary} />
        {confirming && <Text style={styles.loadingText}>Confirmando pago...</Text>}
      </View>
    )
  }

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
      source={{ uri: checkoutUrl }}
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
})
