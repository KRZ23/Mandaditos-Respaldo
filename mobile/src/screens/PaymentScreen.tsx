import React, { useEffect, useRef } from 'react'
import { View, ActivityIndicator, StyleSheet } from 'react-native'
import { WebView } from 'react-native-webview'
import { useNavigation } from '@react-navigation/native'
import { usePayment } from '../context/PaymentContext'
import { Colors } from '../theme/colors'

const RETURN_URL_PREFIX = 'mandaditos://payment-return'

export const PaymentScreen = () => {
  const { checkoutUrl, finishPayment } = usePayment()
  const navigation = useNavigation()
  const handled = useRef(false)

  useEffect(() => {
    if (!checkoutUrl && !handled.current) {
      navigation.goBack()
    }
  }, [checkoutUrl, navigation])

  if (!checkoutUrl) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    )
  }

  const handleDeepLink = async (url: string) => {
    if (handled.current) return
    if (!url.startsWith(RETURN_URL_PREFIX)) return

    handled.current = true

    try {
      const parsed = new URL(url)
      const status = parsed.searchParams.get('status') || 'cancel'
      const orderId = parsed.searchParams.get('order') || ''
      await finishPayment(status, orderId)
    } catch {
      await finishPayment('cancel', '')
    }

    navigation.goBack()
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
    />
  )
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
  },
  webview: {
    flex: 1,
  },
})
