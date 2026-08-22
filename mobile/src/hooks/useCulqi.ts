import { useState, useCallback } from 'react'
import { API_BASE_URL } from '../config/api'
import AsyncStorage from '@react-native-async-storage/async-storage'

const CULQI_PUBLIC_KEY = 'pk_test_REDACTADO'

export interface CulqiToken {
  id: string
  object: string
  type: string
  email: string
  card_number: string
  last_four: string
  active: boolean
}

export interface CardData {
  number: string
  cvv: string
  expirationMonth: string
  expirationYear: string
  email: string
}

interface UseCulqiReturn {
  /** Create a Culqi token from card data */
  createToken: (cardData: CardData) => Promise<CulqiToken | null>
  /** Process payment with token */
  processPayment: (orderId: string, method: string, token: string) => Promise<boolean>
  /** Check payment status */
  checkPaymentStatus: (orderId: string) => Promise<'paid' | 'pending' | 'failed'>
  /** Loading state */
  loading: boolean
  /** Error message */
  error: string | null
  /** Clear error */
  clearError: () => void
}

export function useCulqi(): UseCulqiReturn {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const createToken = useCallback(async (cardData: CardData): Promise<CulqiToken | null> => {
    setLoading(true)
    setError(null)

    try {
      const response = await fetch('https://api.culqi.com/v2/tokens', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${CULQI_PUBLIC_KEY}`,
          'Content-Type': 'application/json',
          'x-culqi-version': '2.0.0',
        },
        body: JSON.stringify({
          card_number: cardData.number.replace(/\s/g, ''),
          cvv: cardData.cvv,
          expiration_month: cardData.expirationMonth,
          expiration_year: cardData.expirationYear,
          email: cardData.email,
        }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.user_message || data.merchant_message || 'Error al crear token')
      }

      return data as CulqiToken
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error al crear token'
      setError(message)
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  const processPayment = useCallback(async (
    orderId: string,
    method: string,
    token: string,
  ): Promise<boolean> => {
    setLoading(true)
    setError(null)

    try {
      const authToken = await AsyncStorage.getItem('auth_token')

      const response = await fetch(`${API_BASE_URL}/payments/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`,
        },
        body: JSON.stringify({ orderId, method, token }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Error al procesar pago')
      }

      return true
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error al procesar pago'
      setError(message)
      return false
    } finally {
      setLoading(false)
    }
  }, [])

  const checkPaymentStatus = useCallback(async (orderId: string): Promise<'paid' | 'pending' | 'failed'> => {
    try {
      const authToken = await AsyncStorage.getItem('auth_token')

      const response = await fetch(`${API_BASE_URL}/payments/${orderId}/status`, {
        headers: {
          'Authorization': `Bearer ${authToken}`,
        },
      })

      const data = await response.json()
      return data.status || 'pending'
    } catch {
      return 'pending'
    }
  }, [])

  const clearError = useCallback(() => {
    setError(null)
  }, [])

  return {
    createToken,
    processPayment,
    checkPaymentStatus,
    loading,
    error,
    clearError,
  }
}
