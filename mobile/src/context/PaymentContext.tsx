import React, { createContext, useContext, useState, useCallback } from 'react'
import { API_BASE_URL } from '../config/api'
import { orderService } from '../services'
import type { PaymentMethod as OrderPaymentMethod } from '../types'

/**
 * Métodos de pago soportados por Culqi en Perú.
 *
 * TARJETA → Visa/Mastercard via CulqiJS (tokenización en frontend)
 * YAPE → Directo (token Yape) o QR (billetera móvil)
 * PLIN → Solo QR (billetera móvil)
 * EFECTIVO → Sin pasarela (cobro externo)
 */
export type PaymentMethod = 'TARJETA' | 'YAPE' | 'PLIN' | 'EFECTIVO'

/**
 * Método de negocio → método de Culqi.
 *
 * EFECTIVO no abre pasarela: el cobro se acuerda fuera de la app.
 */
export function paymentMethodForOrder(method: OrderPaymentMethod): PaymentMethod {
  switch (method) {
    case 'TARJETA':
      return 'TARJETA'
    case 'YAPE':
      return 'YAPE'
    case 'PLIN':
      return 'PLIN'
    case 'EFECTIVO':
    default:
      return 'EFECTIVO'
  }
}

export interface QrPayment {
  paymentId: string
  /** Contenido del QR (base64 image) */
  qrCode: string
  checkoutUrl: string | null
  expiresAt: string | null
}

interface PaymentState {
  paying: boolean
  paymentError: string | null
  /** URL de Culqi Checkout (tarjeta) */
  checkoutUrl: string | null
  /** QR para Yape/Plin */
  qrPayment: QrPayment | null
  paymentMethod: PaymentMethod
  currentOrderId: string | null
}

interface PaymentContextType extends PaymentState {
  /**
   * Inicia el pago.
   * @param orderId - ID de la orden
   * @param method - Método de pago (default: TARJETA)
   * @param token - Token de CulqiJS (requerido para TARJETA/YAPE directo)
   */
  onConfirm: (orderId: string, method?: PaymentMethod, token?: string) => Promise<boolean>

  /** Verifica si el pago se completó (polling). */
  finishPayment: (status: string, orderId: string) => Promise<boolean>

  clearError: () => void
}

const PaymentContext = createContext<PaymentContextType | undefined>(undefined)

export const PaymentProvider = ({ children }: { children: React.ReactNode }) => {
  const [state, setState] = useState<PaymentState>({
    paying: false,
    paymentError: null,
    checkoutUrl: null,
    qrPayment: null,
    paymentMethod: 'TARJETA',
    currentOrderId: null,
  })

  const onConfirm = useCallback(async (
    orderId: string,
    method: PaymentMethod = 'TARJETA',
    token?: string,
  ): Promise<boolean> => {
    setState({
      paying: true,
      paymentError: null,
      checkoutUrl: null,
      qrPayment: null,
      paymentMethod: method,
      currentOrderId: orderId,
    })

    try {
      const response = await fetch(`${API_BASE_URL}/payments/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${await getToken()}`,
        },
        body: JSON.stringify({ orderId, method, token }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Error al iniciar pago')
      }

      // EFECTIVO: sin pasarela
      if (method === 'EFECTIVO') {
        setState((prev) => ({
          ...prev,
          paying: false,
          paymentError: null,
        }))
        return true
      }

      // TARJETA: CulqiJS ya tokenizó, el cargo fue creado
      if (method === 'TARJETA') {
        setState((prev) => ({
          ...prev,
          paying: false,
          paymentError: null,
          checkoutUrl: null,
        }))
        return true
      }

      // YAPE/PLIN QR: mostrar QR
      if (data.qrCode) {
        setState((prev) => ({
          ...prev,
          paying: false,
          paymentError: null,
          qrPayment: {
            paymentId: data.paymentId || data.orderId,
            qrCode: data.qrCode,
            checkoutUrl: data.checkoutUrl ?? null,
            expiresAt: data.expiresAt ?? null,
          },
        }))
        return true
      }

      return true
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No se pudo iniciar el pago.'
      setState((prev) => ({
        ...prev,
        paying: false,
        paymentError: message,
        checkoutUrl: null,
        qrPayment: null,
      }))
      return false
    }
  }, [])

  const finishPayment = useCallback(async (status: string, orderId: string): Promise<boolean> => {
    setState((prev) => ({ ...prev, checkoutUrl: null, qrPayment: null }))

    if (status === 'cancel') {
      setState((prev) => ({ ...prev, paymentError: 'Pago cancelado.' }))
      return false
    }

    // Polling: espera a que el webhook propague el pago (hasta 15s)
    for (let i = 0; i < 20; i++) {
      try {
        const order = await orderService.getById(orderId)
        if (order.paymentStatus === 'paid') {
          setState((prev) => ({
            ...prev,
            paying: false,
            paymentError: null,
            checkoutUrl: null,
            qrPayment: null,
          }))
          return true
        }
      } catch {
        // reintenta en la siguiente vuelta
      }

      await new Promise((r) => setTimeout(r, 750))
    }

    setState((prev) => ({
      ...prev,
      paying: false,
      paymentError: 'El pago no se completó. Intenta de nuevo.',
      checkoutUrl: null,
      qrPayment: null,
    }))
    return false
  }, [])

  const clearError = useCallback(() => {
    setState((prev) => ({ ...prev, paymentError: null }))
  }, [])

  return (
    <PaymentContext.Provider
      value={{ ...state, onConfirm, finishPayment, clearError }}
    >
      {children}
    </PaymentContext.Provider>
  )
}

export const usePayment = () => {
  const ctx = useContext(PaymentContext)
  if (!ctx) throw new Error('usePayment must be inside PaymentProvider')
  return ctx
}

/**
 * Obtener token JWT del almacenamiento local.
 * Helper interno — reutiliza la misma lógica que authStore.
 */
async function getToken(): Promise<string> {
  try {
    const AsyncStorage = require('@react-native-async-storage/async-storage').default
    const token = await AsyncStorage.getItem('auth_token')
    return token ?? ''
  } catch {
    return ''
  }
}
