import React, { createContext, useContext, useState, useCallback } from 'react'
import { supabase } from '../config/supabase'
import { orderService } from '../services'

const RETURN_URL = 'mandaditos://payment-return'

interface PaymentState {
  paying: boolean
  paymentError: string | null
  checkoutUrl: string | null
  currentOrderId: string | null
}

interface PaymentContextType extends PaymentState {
  onConfirm: (orderId: string) => Promise<void>
  finishPayment: (status: string, orderId: string) => Promise<boolean>
  clearError: () => void
}

const PaymentContext = createContext<PaymentContextType | undefined>(undefined)

export const PaymentProvider = ({ children }: { children: React.ReactNode }) => {
  const [state, setState] = useState<PaymentState>({
    paying: false,
    paymentError: null,
    checkoutUrl: null,
    currentOrderId: null,
  })

  const onConfirm = useCallback(async (orderId: string) => {
    setState({ paying: true, paymentError: null, checkoutUrl: null, currentOrderId: orderId })

    try {
      const { data, error } = await supabase.functions.invoke('stripe-checkout', {
        body: { order_id: orderId, return_url: RETURN_URL },
      })

      if (error) throw new Error(error.message)

      setState((prev) => ({ ...prev, paying: false, paymentError: null, checkoutUrl: data.url }))
    } catch {
      setState((prev) => ({
        ...prev,
        paying: false,
        paymentError: 'No se pudo iniciar el pago.',
        checkoutUrl: null,
      }))
    }
  }, [])

  const finishPayment = useCallback(async (status: string, orderId: string): Promise<boolean> => {
    setState((prev) => ({ ...prev, checkoutUrl: null }))

    if (status === 'cancel') {
      setState((prev) => ({ ...prev, paymentError: 'Pago cancelado.' }))
      return false
    }

    // El estado del pago se lee vía el backend Express (JWT propio), no con
    // supabase-js: la tabla orders tiene RLS activo y la app no usa Supabase
    // Auth, así que una lectura con la anon key siempre devuelve vacío.
    // Espera a que el webhook propague (hasta 15s — cold starts + cola de Stripe).
    for (let i = 0; i < 20; i++) {
      try {
        const order = await orderService.getById(orderId)
        if (order.paymentStatus === 'paid') {
          setState((prev) => ({ ...prev, paying: false, paymentError: null, checkoutUrl: null }))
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
