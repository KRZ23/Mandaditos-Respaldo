// ============================================================
// Cambiar de modo: cliente, repartidor o comercio (ciclo 89, 2026-11-01)
// ============================================================
// `role` dice en qué modo está usando la app. Lo que la persona ES lo dicen
// otras columnas: `is_driver` para repartir y `merchant_users` / `group_users`
// para manejar un comercio. Este servicio cambia el modo, y solo si nada en
// curso depende del modo actual. Ver plan/89-cambio-de-rol.md.

import type { PoolClient } from 'pg'
import { withTransaction } from '../db'

export type Modo = 'CLIENT' | 'DRIVER' | 'MERCHANT'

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
  // Del modo comercio se sale sin condiciones: los pedidos del local los sigue
  // atendiendo el panel web y quien esté de guardia, no el modo de esta cuenta.
  if (desde === 'MERCHANT') return null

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
    return new CambioDeRolError('pedido_abierto', 'Tienes un pedido en curso. Cuando termine podrás cambiar de modo.')
  }
  return null
}

/** Resultado de un cambio: el modo nuevo y si las sesiones anteriores murieron. */
export interface CambioDeModo {
  hacia: Modo
  /**
   * `true` cuando se subió `token_version`. Pasa solo si el cambio entra o sale
   * del modo repartidor: un token de repartidor viejo seguiría ofertando y
   * entrando a la room `drivers`. Entre cliente y comercio no hace falta —ningún
   * permiso del comercio sale del rol, el panel decide por `merchant_users`—, y
   * subirla le cerraría al dueño la sesión del panel web cada vez que pide algo
   * desde el teléfono.
   */
  cerroSesiones: boolean
}

/**
 * Cambia de modo. `hacia` vacío es el botón del ciclo 89 (versiones de la app
 * anteriores al modo comercio): alterna entre repartidor y cliente.
 */
export async function cambiarDeModo(userId: string, haciaPedido?: Modo): Promise<CambioDeModo> {
  return withTransaction(async (client) => {
    // FOR UPDATE: dos toques seguidos al botón no deben cruzarse.
    const { rows } = await client.query<{ role: string; is_driver: boolean; es_comercio: boolean }>(
      `SELECT role, is_driver,
              EXISTS (SELECT 1 FROM merchant_users WHERE user_id = u.id)
                OR EXISTS (SELECT 1 FROM group_users WHERE user_id = u.id) AS es_comercio
         FROM users u WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
      [userId],
    )
    const usuario = rows[0]
    const desde = usuario?.role as Modo | undefined
    if (!usuario || (desde !== 'CLIENT' && desde !== 'DRIVER' && desde !== 'MERCHANT')) {
      throw new CambioDeRolError('sin_otro_modo', 'Esta cuenta no puede cambiar de modo.', 403)
    }

    const hacia: Modo = haciaPedido ?? (desde === 'DRIVER' ? 'CLIENT' : 'DRIVER')
    if (hacia === desde) {
      throw new CambioDeRolError('mismo_modo', 'Ya estás en ese modo.')
    }
    if (hacia === 'DRIVER' && !usuario.is_driver) {
      throw new CambioDeRolError('not_driver', 'Solo una cuenta de repartidor puede pasar a modo repartidor.', 403)
    }
    if (hacia === 'MERCHANT' && !usuario.es_comercio) {
      throw new CambioDeRolError('not_merchant', 'Esta cuenta no maneja ningún comercio.', 403)
    }

    const impide = await bloqueo(client, userId, desde)
    if (impide) throw impide

    const cerroSesiones = desde === 'DRIVER' || hacia === 'DRIVER'
    await client.query(
      `UPDATE users SET role = $2, token_version = token_version + $3::int WHERE id = $1`,
      [userId, hacia, cerroSesiones ? 1 : 0],
    )
    // En otro modo no reparte: fuera de línea, y fuera de la bolsa y de los
    // anuncios de mandados nuevos, que miran is_online.
    if (desde === 'DRIVER') {
      await client.query('UPDATE driver_gps_track SET is_online = false WHERE driver_id = $1', [userId])
    }
    return { hacia, cerroSesiones }
  })
}
