// ============================================================
// MANDADITOS SAC - Estado de las cuentas (ciclo 39)
// ============================================================

/**
 * ¿Un repartidor nuevo tiene que pasar por revisión antes de trabajar?
 *
 * **Apagada por defecto, y eso solo vale en desarrollo.** Con la variable en
 * `false`, cualquiera que se registre puede ponerse en línea y aceptar mandados
 * sin haber presentado un solo papel — que es exactamente lo que el
 * DS 006-2025-MTC prohíbe (licencia y SOAT vigentes, ver `plan/33`).
 *
 * El valor por defecto es el cómodo y no el correcto por una razón concreta: en
 * desarrollo se registran repartidores de prueba a cada rato, y hacerlos pasar
 * por la bandeja de revisión antes de poder probar nada convertiría cada prueba
 * en dos pasos. En producción va en `true`.
 *
 * Los clientes nunca pasan por revisión: quien pide un mandado no manipula la
 * carga de nadie ni conduce por la vía pública.
 */
export const DRIVER_REQUIRES_REVIEW = process.env.DRIVER_REQUIRES_REVIEW === 'true'

/** Con qué estado nace una cuenta según su rol. */
export function estadoInicial(role: string): 'ACTIVE' | 'PENDING_REVIEW' {
  return role === 'DRIVER' && DRIVER_REQUIRES_REVIEW ? 'PENDING_REVIEW' : 'ACTIVE'
}
