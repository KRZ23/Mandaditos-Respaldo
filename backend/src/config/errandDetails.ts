// ============================================================
// MANDADITOS SAC - Detalles de la solicitud (ciclo 23)
// ============================================================
// Lo que el repartidor necesita saber ANTES de aceptar, y a quién entregarle
// después. Hasta ahora todo esto vivía mezclado en `item_description` o se
// resolvía por chat una vez aceptado, o sea decidiendo a ciegas.
//
// ⚠ Duplicado a propósito en `mobile/src/config/errandDetails.ts` — los valores
// tienen que coincidir con el CHECK de la base. Editar los dos en el mismo
// commit (misma regla R4 que el contrato de sockets).

/** Qué lleva el mandado. Una sola por pedido (D2 del ciclo 23). */
export const ERRAND_CATEGORIES = [
  'ALIMENTOS',
  'ROPA',
  'DOCUMENTOS',
  'ELECTRONICOS',
  'FARMACIA',
  'OTROS',
] as const

export type ErrandCategory = (typeof ERRAND_CATEGORIES)[number]

/**
 * Hasta dónde llega el repartidor.
 *
 * Solo informa (D3): no toca el precio. El cliente sigue poniendo la tarifa que
 * quiere, y el repartidor decide sabiendo si tiene que subir cinco pisos.
 */
export const DELIVERY_MODES = ['AL_INMUEBLE', 'A_LA_PUERTA'] as const

export type DeliveryMode = (typeof DELIVERY_MODES)[number]

export const DEFAULT_DELIVERY_MODE: DeliveryMode = 'A_LA_PUERTA'

/**
 * Para quién es el mandado (ciclo 26).
 *
 * `SELF` es el caso mayoritario y el valor por defecto: quien no declara nada
 * está pidiendo para sí mismo, que es lo que se venía asumiendo. Con `OTHER` el
 * nombre y el teléfono de quien recibe pasan a ser obligatorios — sin ellos el
 * repartidor llega a una puerta sin saber por quién preguntar, que es justo lo
 * que este ciclo viene a resolver.
 */
export const RECIPIENT_TYPES = ['SELF', 'OTHER'] as const

export type RecipientType = (typeof RECIPIENT_TYPES)[number]

export const DEFAULT_RECIPIENT_TYPE: RecipientType = 'SELF'

/** Tope de la nota para el repartidor: se lee de un vistazo, en moto. */
export const DRIVER_NOTES_MAX = 300

/**
 * Deja el número en los 9 dígitos que guarda la base, o `null` si no es un
 * móvil peruano.
 *
 * Acepta lo que la gente escribe de verdad: `+51 918 189 713`, `918-189-713`,
 * `51918189713`. Guardar el número desnudo y no en E.164 mantiene la columna
 * igual que `users.phone`; cada consumidor le pone el prefijo al marcar
 * (`toE164Peru` en el móvil).
 *
 * Devuelve `null` en vez de lanzar: quien llama decide si eso es un 400 o un
 * campo que simplemente no se guarda.
 */
export function normalizePeruPhone(raw: string): string | null {
  const digits = raw.replace(/[^\d]/g, '')
  // Con prefijo de país: 51 + 9 dígitos. El `9` inicial del móvil evita comerse
  // el primer dígito de un número que ya venía sin prefijo.
  const local = digits.length === 11 && digits.startsWith('519') ? digits.slice(2) : digits
  return /^9\d{8}$/.test(local) ? local : null
}
