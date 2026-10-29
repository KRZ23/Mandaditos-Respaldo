// ============================================================
// Cambiar entre modo repartidor y modo cliente (ciclo 89)
// ============================================================
// `is_driver` dice si la persona es repartidora; `role` dice en qué modo está
// usando la app. Este servicio cambia el modo, y solo si nada en curso depende
// del modo actual. Ver plan/89-cambio-de-rol.md.

import type { PoolClient } from 'pg'
import { withTransaction } from '../db'

export type Modo = 'CLIENT' | 'DRIVER'

/** Por qué no se puede cambiar ahora. El mensaje va tal cual a la app. */
export class CambioDeRolError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 409,
  ) {
    super(message)
  }
}

/**
 * Lo que impide dejar el modo actual.
 *
 * Desde repartidor: una entrega viva (lo `DELIVERED` ya no cuenta: su parte
 * terminó y solo falta que el cliente confirme), un encargo en custodia
 * esperando relevo, o una oferta viva —el cliente podría elegirla con el
 * repartidor ya en modo cliente—. Desde cliente: cualquier pedido suyo que no
 * terminó, mandado o de comercio.
 */
async function bloqueo(client: PoolClient, userId: string, desde: Modo): Promise<CambioDeRolError | null> {
  if (desde === 'DRIVER') {
    const fila = await client.query<{ entrega: boolean; custodia: boolean; oferta: boolean }>(
      `SELECT
         EXISTS (SELECT 1 FROM deliveries d JOIN orders o ON o.id = d.order_id
                  WHERE d.driver_id = $1 AND d.released_at IS NULL
                    AND o.status NOT IN ('DELIVERED', 'COMPLETED_CONFIRMED', 'CANCELLED')) AS entrega,
         EXISTS (SELECT 1 FROM deliveries
                  WHERE driver_id = $1 AND custody_state = 'PENDING_HANDOFF') AS custodia,
         EXISTS (SELECT 1 FROM order_bids
                  WHERE driver_id = $1 AND status = 'PENDING' AND expires_at > now()) AS oferta`,
      [userId],
    )
    const { entrega, custodia, oferta } = fila.rows[0]
    if (entrega) return new CambioDeRolError('entrega_en_curso', 'Termina la entrega que tienes en curso antes de pasar a modo cliente.')
    if (custodia) return new CambioDeRolError('custodia_pendiente', 'Todavía tienes un encargo esperando relevo: entrégalo antes de pasar a modo cliente.')
    if (oferta) return new CambioDeRolError('oferta_viva', 'Tienes una oferta esperando respuesta. Retírala o espera a que venza (dura 2 minutos).')
    return null
  }

  const fila = await client.query<{ abierto: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM orders
                     WHERE client_id = $1 AND status NOT IN ('COMPLETED_CONFIRMED', 'CANCELLED')) AS abierto`,
    [userId],
  )
  if (fila.rows[0].abierto) {
    return new CambioDeRolError('pedido_abierto', 'Tienes un pedido en curso. Cuando termine podrás pasar a modo repartidor.')
  }
  return null
}

/**
 * Pasa al otro modo. Devuelve el modo nuevo.
 *
 * Sube `token_version`: el JWT del modo anterior —y su refresh, que copia la
 * versión— deja de valer. Sin eso, el token de repartidor seguiría ofertando
 * desde el modo cliente. Quien llama emite la sesión nueva.
 */
export async function cambiarDeModo(userId: string): Promise<Modo> {
  return withTransaction(async (client) => {
    // FOR UPDATE: dos toques seguidos al botón no deben cruzarse.
    const { rows } = await client.query<{ role: string; is_driver: boolean }>(
      'SELECT role, is_driver FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE',
      [userId],
    )
    const usuario = rows[0]
    if (!usuario || !usuario.is_driver || (usuario.role !== 'CLIENT' && usuario.role !== 'DRIVER')) {
      throw new CambioDeRolError('not_driver', 'Solo una cuenta de repartidor puede cambiar de modo.', 403)
    }

    const desde = usuario.role as Modo
    const hacia: Modo = desde === 'DRIVER' ? 'CLIENT' : 'DRIVER'

    const impide = await bloqueo(client, userId, desde)
    if (impide) throw impide

    await client.query(
      'UPDATE users SET role = $2, token_version = token_version + 1 WHERE id = $1',
      [userId, hacia],
    )
    // En modo cliente no reparte: fuera de línea, y fuera de la bolsa y de los
    // anuncios de mandados nuevos, que miran is_online.
    if (hacia === 'CLIENT') {
      await client.query('UPDATE driver_gps_track SET is_online = false WHERE driver_id = $1', [userId])
    }
    return hacia
  })
}
