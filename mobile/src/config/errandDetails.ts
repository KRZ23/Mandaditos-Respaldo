import type { Ionicons } from '@expo/vector-icons'

// ============================================================
// Detalles de la solicitud (ciclo 23)
// ============================================================
// ⚠ Duplicado a propósito de `backend/src/config/errandDetails.ts` — los
// códigos tienen que coincidir con el CHECK de la base. Editar los dos en el
// mismo commit (misma regla R4 que el contrato de sockets).
//
// Acá viven además las etiquetas y los iconos, que el servidor no necesita.

export const ERRAND_CATEGORIES = [
  'ALIMENTOS',
  'ROPA',
  'DOCUMENTOS',
  'ELECTRONICOS',
  'FARMACIA',
  'OTROS',
] as const

export type ErrandCategory = (typeof ERRAND_CATEGORIES)[number]

export const DELIVERY_MODES = ['AL_INMUEBLE', 'A_LA_PUERTA'] as const

export type DeliveryMode = (typeof DELIVERY_MODES)[number]

export const DEFAULT_DELIVERY_MODE: DeliveryMode = 'A_LA_PUERTA'

/**
 * Para quién es el mandado (ciclo 26).
 *
 * `SELF` por defecto: es el caso mayoritario, y quien no toca nada pide igual de
 * rápido que antes. Con `OTHER`, el nombre y el teléfono de quien recibe son
 * obligatorios —el servidor devuelve 400 si faltan—.
 */
export const RECIPIENT_TYPES = ['SELF', 'OTHER'] as const

export type RecipientType = (typeof RECIPIENT_TYPES)[number]

export const DEFAULT_RECIPIENT_TYPE: RecipientType = 'SELF'

export const RECIPIENT_TYPE_LABELS: Record<RecipientType, string> = {
  SELF: 'Para mí',
  OTHER: 'Para otra persona',
}

/** Tope de la nota: se lee de un vistazo, en moto. Igual al del servidor. */
export const DRIVER_NOTES_MAX = 300

type IconName = keyof typeof Ionicons.glyphMap

export const CATEGORY_LABELS: Record<ErrandCategory, { label: string; icon: IconName }> = {
  ALIMENTOS: { label: 'Alimentos', icon: 'fast-food-outline' },
  ROPA: { label: 'Ropa', icon: 'shirt-outline' },
  DOCUMENTOS: { label: 'Documentos', icon: 'document-text-outline' },
  ELECTRONICOS: { label: 'Electrónicos', icon: 'phone-portrait-outline' },
  FARMACIA: { label: 'Farmacia', icon: 'medkit-outline' },
  OTROS: { label: 'Otros', icon: 'cube-outline' },
}

export const DELIVERY_MODE_LABELS: Record<DeliveryMode, { label: string; hint: string }> = {
  AL_INMUEBLE: {
    label: 'Al inmueble',
    hint: 'El repartidor sube hasta la puerta del departamento u oficina',
  },
  A_LA_PUERTA: {
    label: 'A la puerta',
    hint: 'La entrega se hace en la puerta de calle',
  },
}

/** Etiqueta legible, tolerante a un código que la app todavía no conozca. */
export function categoryLabel(code: string | null | undefined): string | null {
  if (!code) return null
  return CATEGORY_LABELS[code as ErrandCategory]?.label ?? null
}

export function deliveryModeLabel(code: string | null | undefined): string {
  return DELIVERY_MODE_LABELS[(code ?? DEFAULT_DELIVERY_MODE) as DeliveryMode]?.label
    ?? DELIVERY_MODE_LABELS[DEFAULT_DELIVERY_MODE].label
}

/**
 * ¿Se puede marcar este número? Misma regla que el servidor, para avisar antes
 * de mandar el pedido y no comerse un 400 con el mandado a medio crear.
 *
 * Vacío cuenta como válido: los teléfonos son opcionales.
 */
export function isValidPeruPhone(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return true
  const digits = trimmed.replace(/[^\d]/g, '')
  const local = digits.length === 11 && digits.startsWith('519') ? digits.slice(2) : digits
  return /^9\d{8}$/.test(local)
}
