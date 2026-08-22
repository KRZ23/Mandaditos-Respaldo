import { useState, useCallback } from 'react'
import { apiService } from '../services'
import type { ApiError } from '../services/api'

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

/**
 * Lo que devuelve `/payments/checkout`. Con tarjeta llega el cargo; con
 * Yape/Plin llega el QR que el cliente escanea desde su billetera.
 */
export interface CheckoutStarted {
  chargeId?: string
  paymentId?: string
  status?: string
  /** Payload CCE o imagen base64. Solo en el flujo QR. */
  qrCode?: string
  checkoutUrl?: string | null
  expiresAt?: string | null
}

interface UseCulqiReturn {
  /** Create a Culqi token from card data */
  createToken: (cardData: CardData) => Promise<CulqiToken | null>
  /** Inicia el cobro. `token` solo con tarjeta; Yape/Plin van por QR. */
  processPayment: (orderId: string, method: string, token?: string) => Promise<CheckoutStarted | null>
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

  // Contra NUESTRO backend va `apiService`, no `fetch` a pelo: es quien tiene el
  // JWT vivo y quien lo renueva con el refresh cuando vence. La versión anterior
  // leía la clave `auth_token` de AsyncStorage —el authStore guarda en
  // `mandaditos_token`— y mandaba `Bearer null` en cada llamada.
  const processPayment = useCallback(async (
    orderId: string,
    method: string,
    token?: string,
  ): Promise<CheckoutStarted | null> => {
    setLoading(true)
    setError(null)

    try {
      return await apiService.post<CheckoutStarted>('/payments/checkout', {
        orderId,
        method,
        token,
      })
    } catch (err) {
      const message = (err as ApiError | null)?.message || 'Error al procesar pago'
      setError(message)
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  const checkPaymentStatus = useCallback(async (orderId: string): Promise<'paid' | 'pending' | 'failed'> => {
    try {
      // El backend responde `{ orderId, paymentStatus, payment }`; leer `status`
      // devolvía siempre `pending` y el polling moría por timeout.
      const data = await apiService.get<{
        paymentStatus?: string
        payment?: { status?: string } | null
      }>(`/payments/${orderId}/status`)

      if (data.paymentStatus === 'paid') return 'paid'
      if (data.paymentStatus === 'failed' || data.payment?.status === 'FAILED') return 'failed'
      return 'pending'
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
