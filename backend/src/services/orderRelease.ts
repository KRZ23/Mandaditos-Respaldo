import { reservarSugerencia, type Reserva } from './sugerencias'
import { despuesDeSoltar } from './traspaso'
import type { PoolClient } from 'pg'
import { withTransaction } from '../db'
import { tieneEncargoEnMano } from '../config/orderStatus'
import type { CancelReason } from '../config/orderLifetime'
import type { DbOrder } from '../types/db'

// ============================================================
// MANDADITOS SAC - Soltar y expirar mandados (ciclo 38)
// ============================================================
// Las dos formas en que un mandado deja de estar donde estaba sin que nadie lo
// haya entregado:
//
//   · `releaseDelivery` — el repartidor se cae del mandado. Vuelve a la bolsa.
//     Si ya tenía el encargo en la moto, vuelve como RELEVO: el siguiente no va
//     al origen, va a buscarlo donde quedó.
//   · `expireOrder` — nadie lo tomó, o se agotaron los intentos. Se cancela.
//
// Las dos escriben en varias tablas a la vez y las dos compiten con
// `acceptBid`, así que las dos van en una transacción con el MISMO advisory
// lock por repartidor: sin él, un cliente puede estar eligiendo a alguien
// justo mientras el barrido le quita el mandado que ya tenía.

export type ReleaseTrigger = 'driver' | 'sweep'

export interface ReleaseResult {
  ok: boolean
  error?: 'not_found' | 'not_yours' | 'bad_status'
  /** El mandado tal como quedó, para poder emitirlo por socket. */
  order?: DbOrder
  /** Si volvió a la bolsa arrastrando el encargo del cliente. */
  esRelevo?: boolean
  /** Se agotaron los intentos y en vez de volver a la bolsa se canceló. */
  agotado?: boolean
  /** Plan 93: volvió a la bolsa como urgente (los admins tienen que enterarse). */
  urgente?: boolean
  /** Plan 93, fase 3: la primera sugerencia reservada (o urgente si no había a quién). */
  reserva?: Reserva
  driverId?: string
  clientId?: string
}

interface FilaLiberable {
  order_id: string
  client_id: string
  status: string
  order_kind: string
  driver_id: string
  delivery_id: string
  released_count: number
  gps_lat: string | null
  gps_lng: string | null
}

/**
 * Lee el mandado, su entrega viva y la última posición conocida del repartidor,
 * ya bajo el lock.
 *
 * El GPS entra en la misma consulta porque es lo que se congela como punto de
 * traspaso: pedirlo después abriría una ventana en la que el repartidor sigue
 * moviéndose y el punto guardado sería el de otro sitio.
 */
async function leerParaLiberar(
  client: PoolClient,
  orderId: string,
): Promise<FilaLiberable | null> {
const { rows } = await client.query<FilaLiberable>(
    `SELECT o.id AS order_id, o.client_id, o.status, o.order_kind,
            d.driver_id, d.id AS delivery_id,
            g.last_lat AS gps_lat, g.last_lng AS gps_lng
       FROM orders o
       JOIN deliveries d ON d.order_id = o.id AND d.released_at IS NULL
       LEFT JOIN driver_gps_track g ON g.driver_id = d.driver_id
      WHERE o.id = $1`,
    [orderId],
  )
  return rows[0] ?? null
}

/**
 * El repartidor deja de tener este mandado.
 *
 * `maxReleases` decide qué pasa cuando ya rebotó demasiadas veces: en vez de
 * volver a la bolsa se cancela, porque a esas alturas el problema es el mandado
 * —una dirección que no existe, una tarifa que no compensa— y no la persona.
 */
export async function releaseDelivery(opciones: {
  orderId: string
  /** Solo cuando lo pide el propio repartidor: comprueba que el mandado es suyo. */
  driverId?: string
  reason: string
  notes?: string | null
  trigger: ReleaseTrigger
  maxReleases: number
  /** Motivo con el que se cancela si ya agotó los intentos. */
  reasonAlAgotar: CancelReason
}): Promise<ReleaseResult> {
  const { orderId, driverId, reason, notes, trigger, maxReleases, reasonAlAgotar } = opciones

  const resultado = await soltarEnTransaccion()
  // Plan 93: avisos de urgencia (y sugerencia) después del commit. Nunca tumba
  // la liberación: el mandado ya se soltó.
  despuesDeSoltar(resultado).catch((err) => console.error('[Traspaso] avisos tras soltar:', err))
  return resultado

  function soltarEnTransaccion(): Promise<ReleaseResult> {
  return withTransaction(async (client) => {
    const previo = await leerParaLiberar(client, orderId)
    if (!previo) return { ok: false, error: 'not_found' as const }
    if (driverId && previo.driver_id !== driverId) return { ok: false, error: 'not_yours' as const }

    // Un pedido de comercio también se suelta. Que la comida ya esté pagada no
    // es razón para atar a alguien que se accidentó o se quedó sin moto: el
    // encargo se resuelve solo si hay quien lo lleve, y forzar al repartidor
    // no lo consigue —lo deja tirado y el pedido igual no llega—.
    //
    // El relevo de abajo ya cubre los dos casos: sin recoger vuelve a la bolsa
    // y la comida espera en el local; con el encargo encima queda en
    // `PENDING_HANDOFF` con la última posición, y otro pasa a buscarlo.

    // Mismo lock que `acceptBid`, por el mismo motivo: todo lo que involucre a
    // este repartidor se serializa. Se libera al cerrar la transacción.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [previo.driver_id])

    // Relectura bajo el lock: entre la primera lectura y acá el mandado pudo
    // avanzar de estado, o el propio repartidor pudo soltarlo desde otro
    // dispositivo.
    const fila = await leerParaLiberar(client, orderId)
    if (!fila) return { ok: false, error: 'not_found' as const }

    const conEncargo = tieneEncargoEnMano(fila.status)
    const agotado = fila.released_count + 1 > maxReleases

    await client.query(
      `UPDATE deliveries
          SET released_at = now(),
              release_reason = $2,
              release_notes = $3,
              custody_state = CASE WHEN $4 THEN 'PENDING_HANDOFF' ELSE custody_state END
        WHERE id = $1`,
      [fila.delivery_id, reason, notes ?? null, conEncargo && !agotado],
    )

    // Plan 93: el código de recojo es del PEDIDO, no de quien lo pidió. Si el
    // que suelta ya lo había generado, seguiría valiendo hasta 15 minutos: podría
    // mostrarlo en el local y llevarse la comida de un mandado que ya no es suyo,
    // y el recojo quedaría a nombre del siguiente. Se anula; el que lo tome pide
    // otro. Lo ya verificado no se toca: ese recojo ya pasó.
    if (fila.order_kind === 'MERCHANT') {
      await client.query(
        `UPDATE merchant_orders
            SET pickup_code_hash = NULL, pickup_code_expires_at = NULL
          WHERE order_id = $1 AND pickup_code_verified_at IS NULL`,
        [orderId],
      )
    }

    // Su oferta ganadora no es una retirada normal: quedó a medias. Distinguirlo
    // es lo que permite contar abandonos sin mezclarlos con las retiradas del
    // barrido de presencia.
    await client.query(
      `UPDATE order_bids SET status = 'ABANDONED'
        WHERE order_id = $1 AND driver_id = $2 AND status = 'ACCEPTED'`,
      [orderId, fila.driver_id],
    )

    if (agotado) {
      // Rebotó demasiado. Se cancela; de borrar la fila y auditar se encarga
      // quien llama, igual que en la cancelación del cliente.
      const { rows } = await client.query<DbOrder>(
        `UPDATE orders
            SET status = 'CANCELLED', cancel_reason_code = $2, cancel_notes = $3
          WHERE id = $1
          RETURNING *`,
        [orderId, reasonAlAgotar, notes ?? null],
      )
      return {
        ok: true,
        order: rows[0],
        agotado: true,
        esRelevo: false,
        driverId: fila.driver_id,
        clientId: fila.client_id,
      }
    }

    // Vuelve a la bolsa. `published_at` se reinicia —si no, el mandado
    // reasignado nacería medio vencido— y `announced_at` se limpia para que el
    // barrido lo vuelva a anunciar a la flota.
    //
    // Con el encargo encima se guarda además dónde quedó. Es la última posición
    // que reportó; si se mueve después, él mismo puede corregirla.
    const { rows } = await client.query<DbOrder>(
      `UPDATE orders
          SET status = 'PENDING_ASSIGNMENT',
              released_count = released_count + 1,
              published_at = now(),
              announced_at = NULL,
              handoff_from_driver_id = CASE WHEN $2 THEN $3::uuid ELSE handoff_from_driver_id END,
              handoff_lat = CASE WHEN $2 THEN $4::numeric ELSE handoff_lat END,
              handoff_lng = CASE WHEN $2 THEN $5::numeric ELSE handoff_lng END,
              handoff_updated_at = CASE WHEN $2 THEN now() ELSE handoff_updated_at END
        WHERE id = $1
        RETURNING *`,
      [
        orderId,
        conEncargo,
        fila.driver_id,
        fila.gps_lat,
        fila.gps_lng,
      ],
    )

    // Plan 93: el traspaso se le sugiere primero al repartidor más cercano. La
    // primera sugerencia se reserva acá mismo, en la transacción que suelta: así
    // nunca hay un instante en que el mandado esté libre para todos antes de que
    // exista la sugerencia que lo retiene. Sin nadie cerca y libre, queda urgente.
    const reserva = await reservarSugerencia(client, orderId, fila.driver_id)

    await auditar(client, {
      orderId,
      clientId: fila.client_id,
      driverId: fila.driver_id,
      action: 'DELIVERY_RELEASED',
      reasonCode: reason,
      reasonNotes: notes ?? null,
      // Quien lo soltó fue el repartidor solo si lo pidió él; el barrido no es
      // nadie a efectos de `cancelled_by`, y ponerlo ahí falsearía el cooldown.
      cancelledBy: trigger === 'driver' ? fila.driver_id : null,
    })

    return {
      ok: true,
      order: rows[0],
      esRelevo: conEncargo,
      agotado: false,
      urgente: 'urgente' in reserva,
      reserva,
      driverId: fila.driver_id,
      clientId: fila.client_id,
    }
  })
  }
}

/**
 * El mandado se acabó sin que nadie lo llevara.
 *
 * No borra la fila: eso lo hace quien llama, después de avisar por socket. El
 * `UPDATE` a `CANCELLED` con el motivo tiene que ocurrir igual aunque el pedido
 * se borre un instante después, porque es lo que ve el trigger del DW —y sin
 * ese paso el hecho se quedaría sin saber por qué murió.
 */
export async function expireOrder(
  orderId: string,
  reason: CancelReason,
): Promise<DbOrder | null> {
  return withTransaction(async (client) => {
    const { rows } = await client.query<DbOrder>(
      `UPDATE orders
          SET status = 'CANCELLED', cancel_reason_code = $2
        WHERE id = $1 AND status = 'PENDING_ASSIGNMENT'
        RETURNING *`,
      [orderId, reason],
    )
    if (rows.length === 0) return null

    // Las ofertas vivas se van con él: quien ofertó tiene que enterarse de que
    // ya no hay nada que ganar.
    await client.query(
      `UPDATE order_bids SET status = 'EXPIRED'
        WHERE order_id = $1 AND status = 'PENDING'`,
      [orderId],
    )

    await auditar(client, {
      orderId,
      clientId: rows[0].client_id,
      driverId: null,
      action: 'ORDER_EXPIRED',
      reasonCode: reason,
      reasonNotes: null,
      cancelledBy: null,
    })

    return rows[0]
  })
}

/**
 * Deja constancia con el snapshot del pedido tal como estaba.
 *
 * El snapshot se lee dentro de la misma transacción, así que refleja el estado
 * ya escrito. Es lo único que sobrevive cuando el pedido se borra.
 */
export async function auditar(
  client: PoolClient,
  datos: {
    orderId: string
    clientId: string
    driverId: string | null
    action: string
    reasonCode: string | null
    reasonNotes: string | null
    cancelledBy: string | null
  },
): Promise<void> {
  await client.query(
    `INSERT INTO order_audit
       (order_id, client_id, driver_id, action, snapshot, cancelled_by, reason_code, reason_notes)
     SELECT $1, $2, $3, $4, to_jsonb(o), $5, $6, $7
       FROM orders o WHERE o.id = $1`,
    [
      datos.orderId,
      datos.clientId,
      datos.driverId,
      datos.action,
      datos.cancelledBy,
      datos.reasonCode,
      datos.reasonNotes,
    ],
  )
}
