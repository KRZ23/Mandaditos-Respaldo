import React, { createContext, useContext, useState, useCallback } from 'react'
import { supabase } from '../config/supabase'

const RETURN_URL = 'mandaditos://payment-return'

interface PaymentState {
  paying: boolean
  paymentError: string | null
  checkoutUrl: string | null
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
  })

  const onConfirm = useCallback(async (orderId: string) => {
    setState({ paying: true, paymentError: null, checkoutUrl: null })

    try {
      const { data, error } = await supabase.functions.invoke('stripe-checkout', {
        body: { order_id: orderId, return_url: RETURN_URL },
      })

      if (error) throw new Error(error.message)

      setState({ paying: false, paymentError: null, checkoutUrl: data.url })
    } catch {
      setState({
        paying: false,
        paymentError: 'No se pudo iniciar el pago.',
        checkoutUrl: null,
      })
    }
  }, [])

  const finishPayment = useCallback(async (status: string, orderId: string): Promise<boolean> => {
    setState((prev) => ({ ...prev, checkoutUrl: null }))

    if (status === 'cancel') {
      setState((prev) => ({ ...prev, paymentError: 'Pago cancelado.' }))
      return false
    }

    // Wait for webhook to propagate (up to 3s)
    for (let i = 0; i < 6; i++) {
      const { data } = await supabase
        .from('orders')
        .select('payment_status')
        .eq('id', orderId)
        .single()

      if (data?.payment_status === 'paid') {
        setState({ paying: false, paymentError: null, checkoutUrl: null })
        return true
      }

      await new Promise((r) => setTimeout(r, 500))
    }

    setState({
      paying: false,
      paymentError: 'El pago no se completó. Intenta de nuevo.',
      checkoutUrl: null,
    })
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
