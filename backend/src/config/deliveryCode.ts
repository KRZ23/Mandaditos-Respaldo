// ============================================================
// MANDADITOS SAC - Código de confirmación de entrega
// ============================================================
// El cliente lo genera cuando quiere asegurarse de que la entrega se hace en
// persona: 6 dígitos que le dicta al repartidor cara a cara. El repartidor lo
// ingresa para poder marcar DELIVERED. Sin código, el flujo no cambia — la
// verificación es opcional por pedido, decidida por el cliente al generar.

import { createHash, randomInt } from 'crypto'

/** Vida del código: 15 minutos dan margen para dictarlo y teclearlo. */
export const DELIVERY_CODE_TTL_MINUTES = Number(process.env.DELIVERY_CODE_TTL_MINUTES ?? 15)

/** Cuántos intentos de verificación se permiten antes de frenar. */
export const DELIVERY_CODE_MAX_ATTEMPTS = 5

/** 6 dígitos: 10^6 combinaciones. Con 5 intentos/min y TTL corto, no se fuerza. */
export const DELIVERY_CODE_DIGITS = 6

/** Código nuevo, uniforme en [0, 10^6): siempre de 6 dígitos con el pad. */
export function generateDeliveryCode(): string {
  return randomInt(0, 10 ** DELIVERY_CODE_DIGITS)
    .toString()
    .padStart(DELIVERY_CODE_DIGITS, '0')
}

/** Hash del código: nunca viaja ni se guarda en plano. */
export function hashDeliveryCode(orderId: string, code: string): string {
  return createHash('sha256').update(`${orderId}:${code}`).digest('hex')
}

/** ¿El código guardado sigue sirviendo? Expiración y un solo uso. */
export function isDeliveryCodeActive(row: {
  delivery_code_expires_at: Date | string | null
  delivery_code_verified_at: Date | string | null
}): boolean {
  if (!row.delivery_code_expires_at || row.delivery_code_verified_at) return false
  return new Date(row.delivery_code_expires_at).getTime() > Date.now()
}
