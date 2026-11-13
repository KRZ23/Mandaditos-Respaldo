import { query, queryOne } from '../db'
import { DRIVER_STALE_MINUTES } from '../config/nearby'
import { ACTIVE_ORDER_STATUSES } from './bids'

// ============================================================
// Quién puede tomar este mandado ahora, del más cercano al más lejano (plan 93)
// ============================================================
// Lo usan el admin —para elegir a quién asignarle un traspaso tras coordinar— y
// la sugerencia automática al más cercano. `findNearbyDrivers` no sirve para
// esto: está hecho para dibujar puntos (ordena por recencia y no descarta a
// nadie). Acá cada fila es alguien a quien de verdad se le puede asignar:
//
//   · cuenta ACTIVE, en modo repartidor y no borrada;
//   · en línea con GPS fresco (y por tanto con turno: ponerse en línea lo exige);
//   · sin entrega viva ni encargo en custodia;
//   · sin bloqueo con el cliente, en ningún sentido;
//   · no excluido a mano (quien lo soltó, quienes ya lo rechazaron).
//
// La distancia se mide al punto de RECOJO, o al de traspaso si el encargo quedó
// en la calle: es adonde tiene que ir primero. Se usa la posición exacta, pero
// nada de esto sale al cliente; al admin solo le llega la distancia.

export interface Candidato {
  driver_id: string
  first_name: string
  last_name: string
  vehicle_plate: string | null
  distancia_m: number
}

export async function candidatosParaPedido(
  orderId: string,
  opciones: { excluir?: string[]; radioKm?: number; limite?: number } = {},
): Promise<Candidato[]> {
  const { excluir = [], radioKm = null, limite = 20 } = opciones
  return query<Candidato>(
    `WITH punto AS (
       SELECT o.client_id,
              COALESCE(o.handoff_lat, o.pickup_lat)::float8 AS lat,
              COALESCE(o.handoff_lng, o.pickup_lng)::float8 AS lng
         FROM orders o WHERE o.id = $1
     )
     SELECT u.id AS driver_id, u.first_name, u.last_name, u.vehicle_plate,
            round(6371000 * 2 * asin(sqrt(least(1,
              power(sin(radians((p.lat - g.last_lat::float8) / 2)), 2)
              + cos(radians(g.last_lat::float8)) * cos(radians(p.lat))
                * power(sin(radians((p.lng - g.last_lng::float8) / 2)), 2)
            ))))::int AS distancia_m
       FROM punto p
       JOIN driver_gps_track g ON g.is_online = true
                              AND g.updated_at > now() - ($2 || ' minutes')::interval
                              AND g.last_lat IS NOT NULL AND g.last_lng IS NOT NULL
       JOIN users u ON u.id = g.driver_id
      WHERE p.lat IS NOT NULL AND p.lng IS NOT NULL
        AND u.role = 'DRIVER' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL
        AND u.id <> p.client_id
        AND NOT (u.id = ANY($3::uuid[]))
        AND NOT EXISTS (
          SELECT 1 FROM deliveries d JOIN orders od ON od.id = d.order_id
           WHERE d.driver_id = u.id
             AND ((d.released_at IS NULL AND od.status = ANY($4)) OR d.custody_state = 'PENDING_HANDOFF')
        )
        AND NOT EXISTS (
          SELECT 1 FROM user_blocks b
           WHERE (b.blocker_id = u.id AND b.blocked_id = p.client_id)
              OR (b.blocker_id = p.client_id AND b.blocked_id = u.id)
        )
      ORDER BY distancia_m ASC
      LIMIT $5`,
    [orderId, String(DRIVER_STALE_MINUTES), excluir, ACTIVE_ORDER_STATUSES, limite],
  ).then((filas) =>
    radioKm == null ? filas : filas.filter((f) => f.distancia_m <= radioKm * 1000),
  )
}

/**
 * 2026-11-12: ¿hay al menos un repartidor activo y libre ahora mismo? Sin
 * distancia: en línea con GPS fresco, cuenta activa, sin entrega en curso ni
 * encargo en custodia. Lo usa el checkout del pedido rápido para no cobrar
 * (y después reembolsar) un pedido que nadie va a poder llevar.
 */
export async function hayRepartidorLibre(clientId: string): Promise<boolean> {
  const fila = await queryOne<{ hay: boolean }>(
    `SELECT EXISTS (
       SELECT 1
         FROM driver_gps_track g
         JOIN users u ON u.id = g.driver_id
        WHERE g.is_online = true
          AND g.updated_at > now() - ($1 || ' minutes')::interval
          AND u.role = 'DRIVER' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL
          AND u.id <> $2
          AND NOT EXISTS (
            SELECT 1 FROM deliveries d JOIN orders od ON od.id = d.order_id
             WHERE d.driver_id = u.id
               AND ((d.released_at IS NULL AND od.status = ANY($3)) OR d.custody_state = 'PENDING_HANDOFF')
          )
     ) AS hay`,
    [String(DRIVER_STALE_MINUTES), clientId, ACTIVE_ORDER_STATUSES],
  )
  return !!fila?.hay
}
