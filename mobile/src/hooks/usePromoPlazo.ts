import { useCallback, useEffect, useRef, useState } from 'react'
import { apiService } from '../services'
import { getTrackingSocket } from '../ws/trackingSocket'

/**
 * Plan 92: la promo con cupo de un pedido de Courier se reserva unos minutos
 * para pagar. Este hook sabe hasta cuándo, lleva la cuenta regresiva y el monto
 * vigente, y se entera cuando vence (socket `order:promo-expired`, o
 * preguntando al servidor cuando la cuenta llega a cero).
 *
 * El aviso de "la promoción venció" lo da `useAppNotifications` para toda la
 * app; aquí solo se actualiza lo que muestra la pantalla de pago.
 */

/** Después de llegar a cero, cada cuánto se pregunta hasta que el barrido la quite. */
const SONDEO_AL_VENCER_MS = 5_000
/** Y por cuánto tiempo como mucho (el barrido corre cada 15 s). */
const SONDEO_MAXIMO_MS = 60_000

interface EstadoDelCobro {
  promoPayUntil?: string | null
  payment?: { amount?: number } | null
}

export interface PromoPlazo {
  /** Hasta cuándo se mantiene la promo (ms), o `null` si no hay ninguna reservada. */
  hasta: number | null
  /** Segundos que faltan; 0 cuando ya venció o no hay plazo. */
  segundos: number
  /** Lo que se cobra ahora por la comida, si ya se conoce. */
  monto: number | null
  /** Para cuando otra respuesta del servidor trae el plazo o el monto (QR, `monto_cambio`). */
  sincronizar: (hastaIso: string | null | undefined, monto?: number | null) => void
}

export function usePromoPlazo(orderId: string): PromoPlazo {
  const [hasta, setHasta] = useState<number | null>(null)
  const [monto, setMonto] = useState<number | null>(null)
  const [ahora, setAhora] = useState(() => Date.now())
  const montado = useRef(true)

  const sincronizar = useCallback((hastaIso: string | null | undefined, nuevoMonto?: number | null) => {
    setHasta(hastaIso ? new Date(hastaIso).getTime() : null)
    if (typeof nuevoMonto === 'number') setMonto(nuevoMonto)
  }, [])

  const leer = useCallback(async () => {
    const r = await apiService.get<EstadoDelCobro>(`/payments/${orderId}/status`)
    return r
  }, [orderId])

  useEffect(() => {
    montado.current = true
    leer()
      .then((r) => {
        if (montado.current) sincronizar(r.promoPayUntil, r.payment?.amount ?? null)
      })
      .catch(() => {})
    return () => {
      montado.current = false
    }
  }, [leer, sincronizar])

  // El barrido la quitó: el servidor avisa con el monto nuevo.
  useEffect(() => {
    const socket = getTrackingSocket()
    const alVencer = (data: { orderId: string; amount: number }) => {
      if (data.orderId !== orderId) return
      setHasta(null)
      setMonto(data.amount)
    }
    socket.on('order:promo-expired', alVencer)
    return () => {
      socket.off('order:promo-expired', alVencer)
    }
  }, [orderId])

  // Cuenta regresiva.
  useEffect(() => {
    if (hasta === null) return
    const reloj = setInterval(() => setAhora(Date.now()), 1_000)
    return () => clearInterval(reloj)
  }, [hasta])

  // Llegó a cero: se pregunta hasta que el servidor confirme el monto nuevo
  // (por si el socket no estaba conectado).
  const vencida = hasta !== null && ahora >= hasta
  useEffect(() => {
    if (!vencida) return
    const fin = Date.now() + SONDEO_MAXIMO_MS
    const sondeo = setInterval(async () => {
      if (Date.now() > fin) return clearInterval(sondeo)
      try {
        const r = await leer()
        if (!montado.current) return
        // Sigue con plazo: empezó a pagar a tiempo y le tocó la gracia.
        if (r.promoPayUntil) {
          sincronizar(r.promoPayUntil, r.payment?.amount ?? null)
          clearInterval(sondeo)
        } else if (r.payment?.amount != null) {
          setHasta(null)
          setMonto(r.payment.amount)
          clearInterval(sondeo)
        }
      } catch {
        // Sin red: se reintenta en el próximo tic.
      }
    }, SONDEO_AL_VENCER_MS)
    return () => clearInterval(sondeo)
  }, [vencida, leer, sincronizar])

  const segundos = hasta === null ? 0 : Math.max(0, Math.ceil((hasta - ahora) / 1000))
  return { hasta, segundos, monto, sincronizar }
}
