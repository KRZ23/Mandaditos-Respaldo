// ============================================================
// MANDADITOS SAC - Código de confirmación de entrega
// ============================================================
// 6 dígitos que el cliente genera en su app y le dicta al repartidor cara a
// cara (o comparte con quien recibe). El repartidor lo ingresa para poder
// marcar DELIVERED.
//
// OBLIGATORIO EN TODA ENTREGA, mandado o comida (decisión del 2026-10-23).
// Hasta entonces era opcional: sin código generado se entregaba sin más. Ya no:
// `delivery_code_verified_at IS NULL` bloquea DELIVERED aunque nunca se haya
// generado uno. `SQL_CODIGO_ENTREGA_PENDIENTE` sigue sirviendo para otra
// pregunta —¿hay un código generado esperando?— y no para decidir si se exige.
//
// Ciclo 81: una vez generado, se exige hasta que se verifique, AUNQUE VENZA.
// Antes, vencido el código el servidor dejaba de pedirlo y el repartidor podía
// entregar sin él: bastaba esperar 15 minutos para saltarse la verificación que
// el cliente había pedido. Vencido, lo que corresponde es que el cliente genere
// otro, no que la verificación desaparezca.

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

/**
 * El SQL que decide si un código sigue vigente.
 *
 * Va como fragmento y no como comparación en TypeScript a propósito: el
 * vencimiento lo escribe Postgres con `now() + interval`, así que compararlo
 * contra `Date.now()` mete un SEGUNDO reloj —el del proceso de la API— en una
 * decisión de seguridad. Con la API y la base en máquinas distintas ese desfase
 * existe siempre, y el resultado es un código que vence antes de sus 15 minutos
 * o que sigue valiendo después. Un solo reloj: el de la base.
 *
 * Se interpola en la consulta, no se parametriza, porque es SQL literal sin
 * ningún dato de fuera.
 */
/**
 * El cliente generó un código y todavía no se verificó, venza o no. Es lo que
 * decide si DELIVERED se bloquea.
 */
export const SQL_CODIGO_ENTREGA_PENDIENTE = `(
  delivery_code_hash IS NOT NULL
  AND delivery_code_verified_at IS NULL
)`

export const SQL_CODIGO_ENTREGA_ACTIVO = `(
  delivery_code_hash IS NOT NULL
  AND delivery_code_verified_at IS NULL
  AND delivery_code_expires_at > now()
)`
