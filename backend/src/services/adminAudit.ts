import type { PoolClient } from 'pg'
import { query } from '../db'

// ============================================================
// MANDADITOS SAC - Constancia de lo que hace el admin (ciclo 39)
// ============================================================
// Toda escritura del panel pasa por acá, con su motivo. No es burocracia: el
// panel puede suspender cuentas y cancelar pedidos ajenos, y sin registro la
// única versión de por qué sería la de quien apretó el botón.
//
// Es la misma regla que obliga al repartidor a escribir su percance (ciclo 38):
// quien decide sobre otros deja dicho por qué.

export type AdminAction =
  | 'ORDER_CANCELLED'
  | 'ORDER_RELEASED'
  | 'USER_SUSPENDED'
  | 'USER_RESTORED'
  | 'DOCUMENT_APPROVED'
  | 'DOCUMENT_REJECTED'
  | 'MERCHANT_CREATED'
  | 'MERCHANT_UPDATED'
  | 'MERCHANT_APPROVED'
  | 'MERCHANT_SUSPENDED'
  | 'MERCHANT_RESTORED'
  | 'MERCHANT_DOC_APPROVED'
  | 'MERCHANT_DOC_REJECTED'
  | 'MERCHANT_DOC_UPLOADED'
  | 'USER_DELETED'
  // Ciclo 81: reembolsos de comida pagada.
  | 'REFUND_REQUESTED'
  | 'REFUND_RETRIED'
  // Ciclo 85: alta de repartidores desde el panel.
  | 'DRIVER_CREATED'
  | 'DRIVER_INVITE_RENEWED'
  // Enlace nuevo para el dueño de un comercio (2026-10-30).
  | 'MERCHANT_INVITE_RENEWED'
  // Ciclo 89: un cliente existente pasa a poder repartir con su misma cuenta.
  | 'DRIVER_ENABLED'
  // Plan 93: el admin asigna un mandado tras coordinar con un repartidor.
  | 'ORDER_ASSIGNED'
  | 'USER_BADGE_GRANTED'
  | 'USER_BADGE_REVOKED'
  | 'BADGE_CREATED'
  // 2026-11-30: interruptores de la plataforma (Courier abierto o no).
  | 'SETTING_UPDATED'

export type AdminTarget = 'ORDER' | 'USER' | 'DOCUMENT' | 'MERCHANT' | 'BADGE' | 'SETTING'

/**
 * Deja constancia.
 *
 * El `snapshot` es lo que hace útil el registro cuando el objetivo desaparece:
 * cancelar un pedido lo borra (ciclo 18), así que esta fila es lo único que
 * queda de él.
 *
 * Acepta un `client` para poder ir dentro de la misma transacción que la acción
 * — auditar por fuera abre la ventana de que la acción ocurra y el registro no.
 */
export async function auditarAdmin(
  datos: {
    adminId: string
    action: AdminAction
    targetType: AdminTarget
    targetId: string
    reason: string
    snapshot?: unknown
  },
  client?: PoolClient,
): Promise<void> {
  const sql = `INSERT INTO admin_audit
      (admin_id, action, target_type, target_id, reason, snapshot)
    VALUES ($1, $2, $3, $4, $5, $6::jsonb)`
  const params = [
    datos.adminId,
    datos.action,
    datos.targetType,
    datos.targetId,
    datos.reason,
    datos.snapshot ? JSON.stringify(datos.snapshot) : null,
  ]

  if (client) {
    await client.query(sql, params)
    return
  }
  await query(sql, params)
}
