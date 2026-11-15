/**
 * Tipos de comercio que el inicio de Courier muestra. Todos por igual
 * (2026-11-15): antes las bodegas quedaban fuera y el resto tenía un orden
 * fijo que ponía restaurantes primero y farmacias al final. El orden lo da la
 * distancia que manda el backend.
 */
const TIPOS_DE_COURIER = new Set(['RESTAURANTE', 'OTRO', 'BODEGA', 'LICORERIA', 'FARMACIA'])

/** Sin preferencia entre tipos: devuelve 0 para todos los conocidos. */
export function courierPriority(kind: string): number {
  return TIPOS_DE_COURIER.has(kind) ? 0 : 1
}

export function inCourierFocus(kind: string): boolean {
  return TIPOS_DE_COURIER.has(kind)
}
