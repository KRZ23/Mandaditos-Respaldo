// ============================================================
// Bloqueos entre usuarios (ciclo 79)
// ============================================================
// Un bloqueo es dirigido —solo quien bloqueó lo puede deshacer— pero corta en
// los dos sentidos: si cualquiera de los dos bloqueó al otro, no se escriben y
// el matching no los vuelve a cruzar. Esperar a que el bloqueado también
// bloquee para cortar sería dejar la puerta abierta del lado que molesta.

import { query, queryOne } from '../db'

/** ¿Alguno de los dos bloqueó al otro? */
export async function hayBloqueo(a: string, b: string): Promise<boolean> {
  const fila = await queryOne<{ existe: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM user_blocks
        WHERE (blocker_id = $1 AND blocked_id = $2)
           OR (blocker_id = $2 AND blocked_id = $1)
     ) AS existe`,
    [a, b],
  )
  return fila?.existe ?? false
}

/**
 * Con quién no se puede cruzar este usuario: a quienes bloqueó y quienes lo
 * bloquearon. Es lo que se descuenta del anuncio de un mandado nuevo.
 */
export async function bloqueadosCon(userId: string): Promise<string[]> {
  const filas = await query<{ otro: string }>(
    `SELECT blocked_id AS otro FROM user_blocks WHERE blocker_id = $1
     UNION
     SELECT blocker_id AS otro FROM user_blocks WHERE blocked_id = $1`,
    [userId],
  )
  return filas.map((f) => f.otro)
}

/**
 * Condición SQL para excluir pedidos de clientes bloqueados en cualquier
 * sentido. `$param` es el id del repartidor que mira.
 */
export function sinBloqueoConCliente(aliasOrden: string, param: string): string {
  return `NOT EXISTS (
    SELECT 1 FROM user_blocks ub
     WHERE (ub.blocker_id = ${aliasOrden}.client_id AND ub.blocked_id = ${param})
        OR (ub.blocker_id = ${param} AND ub.blocked_id = ${aliasOrden}.client_id)
  )`
}
