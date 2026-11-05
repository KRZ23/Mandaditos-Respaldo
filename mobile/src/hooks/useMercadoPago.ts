import { useCallback } from 'react'
import * as Crypto from 'expo-crypto'
import { apiService } from '../services'
import type { ApiError } from '../services/api'

/**
 * Cobro de la comida de Courier con Mercado Pago (ciclo 81).
 *
 * El pago se crea a nombre DEL COMERCIO —Split de Pagos 1:1—, así que la llave
 * pública también es la suya: la entrega el servidor por pedido
 * (`GET /payments/config`). Una llave fija en la build tokenizaría para otra
 * cuenta, que fue justo el fallo que tenía la versión con Culqi.
 */

export type MetodoDePago = 'YAPE' | 'TARJETA'

export interface ResultadoCheckout {
  status: 'paid' | 'pending'
  paymentId?: string
  /** Solo con tarjeta: la página de Checkout Pro que se abre en el navegador. */
  checkoutUrl?: string
}

const MP_API = 'https://api.mercadopago.com'

async function llavePublica(orderId: string): Promise<string> {
  const { publicKey } = await apiService.get<{ publicKey: string }>(
    `/payments/config?orderId=${encodeURIComponent(orderId)}`,
  )
  return publicKey
}

/**
 * Token de Yape con el celular y el código de aprobación de la app de Yape.
 *
 * Va directo a Mercado Pago y no a nuestro servidor: el OTP no tiene por qué
 * pasar por acá. Es la integración por API que documentan para Checkout API; el
 * `requestId` lo exige cuando no se usa su SDK web.
 */
async function tokenDeYape(publicKey: string, phoneNumber: string, otp: string): Promise<string> {
  const res = await fetch(
    `${MP_API}/platforms/pci/yape/v1/payment?public_key=${encodeURIComponent(publicKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phoneNumber, otp, requestId: Crypto.randomUUID() }),
    },
  )
  const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string }
  if (!res.ok || !data.id) {
    // Lo más común: el código venció (dura poco) o se escribió mal.
    throw new Error('Yape no aceptó el código. Genera uno nuevo en tu app de Yape y vuelve a intentarlo.')
  }
  return data.id
}

export function useMercadoPago() {
  /** Cobra con Yape. Responde en el acto: aprobado o rechazado. */
  const pagarConYape = useCallback(
    async (orderId: string, phoneNumber: string, otp: string, expectedAmount?: number): Promise<ResultadoCheckout> => {
      const publicKey = await llavePublica(orderId)
      const yapeToken = await tokenDeYape(publicKey, phoneNumber, otp)
      // Plan 92: el monto que el cliente está viendo. Si cambió (venció la
      // promo), el servidor responde 409 `monto_cambio` en vez de cobrar.
      return apiService.post<ResultadoCheckout>('/payments/checkout', {
        orderId,
        method: 'YAPE',
        yapeToken,
        expectedAmount,
      })
    },
    [],
  )

  /** Prepara el Checkout Pro y devuelve la URL a abrir. */
  const prepararPagoConTarjeta = useCallback(async (orderId: string, expectedAmount?: number): Promise<string> => {
    const r = await apiService.post<ResultadoCheckout>('/payments/checkout', {
      orderId,
      method: 'TARJETA',
      expectedAmount,
    })
    if (!r.checkoutUrl) throw new Error('Mercado Pago no devolvió la página de pago.')
    return r.checkoutUrl
  }, [])

  /**
   * Estado del cobro. El servidor concilia con Mercado Pago si sigue pendiente,
   * así que esto basta aunque el webhook no haya llegado.
   */
  const estadoDelPago = useCallback(async (orderId: string): Promise<'paid' | 'pending' | 'failed'> => {
    try {
      const data = await apiService.get<{
        paymentStatus?: string | null
        payment?: { status?: string } | null
      }>(`/payments/${orderId}/status`)
      if (data.paymentStatus === 'paid') return 'paid'
      if (data.paymentStatus === 'payment_failed' || data.payment?.status === 'FAILED') return 'failed'
      return 'pending'
    } catch {
      return 'pending'
    }
  }, [])

  return { pagarConYape, prepararPagoConTarjeta, estadoDelPago }
}

/** El texto que mostrar de un error del cobro. */
export function mensajeDeErrorDePago(err: unknown, fallback: string): string {
  const api = err as ApiError | null
  if (api?.status && api.status >= 500) return fallback
  return api?.message || (err instanceof Error ? err.message : '') || fallback
}

/**
 * Plan 92: el servidor no cobró porque el monto cambió (venció la promo). Trae
 * el monto nuevo para mostrarlo antes de volver a intentar.
 */
export function montoQueCambio(err: unknown): number | null {
  const api = err as ApiError | null
  if (api?.status !== 409) return null
  const datos = api.datos as { code?: string; amount?: unknown } | undefined
  if (datos?.code !== 'monto_cambio' || typeof datos.amount !== 'number') return null
  return datos.amount
}
