import React, { createContext, useContext, useState, useCallback } from 'react'
import { supabase } from '../config/supabase'
import { orderService } from '../services'
import type { PaymentMethod as OrderPaymentMethod } from '../types'

const RETURN_URL = 'mandaditos://payment-return'

/**
 * Qué pasarela se usa, no lo que el usuario eligió. El método de negocio vive
 * en `types/index.ts` (`YAPE | PLIN | TARJETA | EFECTIVO`); se traduce con
 * `gatewayForMethod`. Ambos tipos se llamaban `PaymentMethod` y eso escondió
 * que nadie hacía la traducción: `method === 'QR'` nunca podía ser cierto.
 */
export type PaymentGateway = 'CARD' | 'QR'

/**
 * Tarjeta (Stripe) **en standby**. La integración queda entera —Edge Functions,
 * webhook, variables de entorno, columnas— y se reactiva poniendo esto en
 * `true`.
 *
 * El motivo no es técnico: el cobro con tarjeta funciona, pero ese dinero entra
 * a la cuenta de la plataforma y **no hay forma de hacerlo llegar al
 * repartidor**. Stripe no soporta negocios domiciliados en Perú, así que ni
 * Connect (cuentas conectadas) ni Issuing (tarjetas virtuales) están
 * disponibles: no hay payout posible hacia él. Cobrar así es quedarse con plata
 * que no se puede liquidar.
 *
 * Para reactivar hace falta, además de esta bandera, resolver la liquidación:
 * el registro de saldos por repartidor y su retiro. Mientras tanto, los métodos
 * que sí cierran el círculo son los que cobra el repartidor en mano.
 */
export const CARD_PAYMENTS_ENABLED = false

/**
 * Método de negocio → pasarela, o `null` si se cobra fuera de la app.
 *
 * `YAPE`/`PLIN` devuelven `null` a propósito: TAYPI está **en standby** porque
 * el RUC 10 no pasa su validación KYB (ver `plan/17-pagos-yape-plin.md`), así
 * que solo se registra el método elegido en `orders.payment_method` y el cobro
 * lo acuerdan repartidor y cliente. Para reactivarlo, devolver `'QR'` acá: el
 * resto de la integración ya está hecha.
 */
export function gatewayForMethod(method: OrderPaymentMethod): PaymentGateway | null {
  switch (method) {
    case 'TARJETA':
      // Con la tarjeta en standby no se abre ninguna pasarela. Es una red por
      // si llega un pedido viejo con este método: sin esto intentaría cobrar.
      return CARD_PAYMENTS_ENABLED ? 'CARD' : null
    case 'YAPE':
    case 'PLIN':
    case 'EFECTIVO':
      return null
  }
}

export interface QrPayment {
  paymentId: string
  /** Contenido del QR (payload CCE) o base64 — la UI decide cómo renderizar. */
  qrCode: string
  checkoutUrl: string | null
  expiresAt: string | null
}

interface PaymentState {
  paying: boolean
  paymentError: string | null
  /** Solo para método CARD (Stripe Checkout en WebView). */
  checkoutUrl: string | null
  /** Solo para método QR (TAYPI — Yape/Plin). */
  qrPayment: QrPayment | null
  paymentMethod: PaymentGateway
  currentOrderId: string | null
}

interface PaymentContextType extends PaymentState {
  /** `false` si no se pudo abrir la pasarela; el detalle queda en `paymentError`. */
  onConfirm: (orderId: string, method?: PaymentGateway) => Promise<boolean>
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
    paymentMethod: 'CARD',
    currentOrderId: null,
  })

  const onConfirm = useCallback(async (orderId: string, method: PaymentGateway = 'CARD'): Promise<boolean> => {
    setState({
      paying: true,
      paymentError: null,
      checkoutUrl: null,
      qrPayment: null,
      paymentMethod: method,
      currentOrderId: orderId,
    })

    try {
      if (method === 'QR') {
        const { data, error } = await supabase.functions.invoke('taypi-checkout', {
          body: { order_id: orderId },
        })

        if (error) throw new Error(error.message)

        setState((prev) => ({
          ...prev,
          paying: false,
          paymentError: null,
          qrPayment: {
            paymentId: data.payment_id,
            qrCode: data.qr_code,
            checkoutUrl: data.checkout_url ?? null,
            expiresAt: data.expires_at ?? null,
          },
        }))
      } else {
        const { data, error } = await supabase.functions.invoke('stripe-checkout', {
          body: { order_id: orderId, return_url: RETURN_URL },
        })

        if (error) throw new Error(error.message)

        setState((prev) => ({ ...prev, paying: false, paymentError: null, checkoutUrl: data.url }))
      }
      return true
    } catch {
      setState((prev) => ({
        ...prev,
        paying: false,
        paymentError: 'No se pudo iniciar el pago.',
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

    // El estado del pago se lee vía el backend Express (JWT propio), no con
    // supabase-js: la tabla orders tiene RLS activo y la app no usa Supabase
    // Auth, así que una lectura con la anon key siempre devuelve vacío.
    // Espera a que el webhook propague (hasta 15s — cold starts).
    for (let i = 0; i < 20; i++) {
      try {
        const order = await orderService.getById(orderId)
        if (order.paymentStatus === 'paid') {
          setState((prev) => ({ ...prev, paying: false, paymentError: null, checkoutUrl: null, qrPayment: null }))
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
