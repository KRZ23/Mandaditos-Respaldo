import { query, queryOne } from '../db'
import {
  MAX_ACTIVE_ORDERS_PER_CLIENT,
  CANCEL_REASONS_QUE_CUENTAN,
  CANCEL_DAILY_MAX,
  esperaPorCancelaciones,
} from '../config/orderLifetime'

// ============================================================
// MANDADITOS SAC - Frenos a la creación de mandados (ciclo 38)
// ============================================================
// `POST /orders` no comprobaba absolutamente nada: ni cuántos mandados vivos
// tenía ya el cliente, ni con qué frecuencia los cancelaba. Con la cancelación
// tardía abierta (ciclo 38), eso convierte "crear y cancelar" en una forma
// barata de hacer sonar el teléfono de toda la flota y de dejar bloqueado a un
// repartidor concreto vía `driver_busy`.

/**
 * Estados en los que el mandado todavía le ocupa un hueco al CLIENTE.
 *
 * `DELIVERED` queda fuera a propósito, aunque sí bloquee al repartidor: el
 * encargo ya llegó y lo único que falta es que el cliente lo confirme. Hacerle
 * esperar a eso para poder pedir otra cosa sería castigarlo por un trámite.
 */
const ESTADOS_VIVOS_PARA_EL_CLIENTE = [
  'PENDING_ASSIGNMENT',
  'ASSIGNED',
  'PICKED_UP',
  'IN_TRANSIT',
]

export type MotivoBloqueo = 'too_many_active' | 'cooldown'

export interface ResultadoLimite {
  ok: boolean
  motivo?: MotivoBloqueo
  /** Minutos que faltan para poder crear. Solo con `cooldown`. */
  esperaMinutos?: number
  /** Mandados vivos. Solo con `too_many_active`. */
  activos?: number
  /** Plan 91: el mandado vivo más reciente, para que la app ofrezca "Ver tu mandado". */
  orderId?: string
}

/**
 * ¿Puede este cliente crear un mandado ahora?
 *
 * Dos preguntas, en orden de coste: cuántos tiene vivos —una consulta a
 * `orders`— y si arrastra un castigo por cancelar demasiado.
 */
export async function puedeCrearMandado(clientId: string): Promise<ResultadoLimite> {
  const activos = await queryOne<{ n: string; ultimo: string | null }>(
    // Solo mandados. La comida de Courier no ocupa el hueco: tiene sus propios
    // frenos (se paga antes de que la flota la vea y vence sola a los 35 min
    // sin pagar), y un pollo en el horno no tiene por qué impedir mandar a
    // recoger un documento.
    `SELECT count(*)::text AS n,
            (array_agg(id ORDER BY created_at DESC))[1] AS ultimo
       FROM orders
      WHERE client_id = $1 AND order_kind = 'ERRAND' AND status = ANY($2)`,
    [clientId, ESTADOS_VIVOS_PARA_EL_CLIENTE],
  )
  const vivos = Number(activos?.n ?? 0)
  if (vivos >= MAX_ACTIVE_ORDERS_PER_CLIENT) {
    return { ok: false, motivo: 'too_many_active', activos: vivos, orderId: activos?.ultimo ?? undefined }
  }

  // Cancelaciones que cuentan, de las últimas 24 h (lo más largo que mira
  // cualquiera de las dos reglas). La auditoría ya guarda quién canceló y
  // cuándo, y en `snapshot` la foto del pedido: con ella se descartan la comida
  // de Courier y lo cancelado dentro de la ventana de gracia, que nunca llegó a
  // la flota (`announced_at` vacío). Las dos contaban antes por error.
  //
  // Postgres devuelve los SEGUNDOS transcurridos, no la fecha. `created_at` es
  // `timestamp` sin zona y `new Date('2026-08-09 20:35:00')` lo interpreta como
  // hora local: en Perú (UTC-5) eso corría el castigo cinco horas. Un número de
  // segundos no tiene zona que malinterpretar.
  const rows = await query<{ hace_seg: string }>(
    `SELECT EXTRACT(EPOCH FROM (now() - (created_at AT TIME ZONE 'UTC')))::text AS hace_seg
       FROM order_audit
      WHERE action = 'ORDER_CANCELLED'
        AND cancelled_by = $1
        AND reason_code = ANY($2)
        AND COALESCE(snapshot->>'order_kind', 'ERRAND') = 'ERRAND'
        AND snapshot->>'announced_at' IS NOT NULL
        AND (created_at AT TIME ZONE 'UTC') > now() - interval '24 hours'
      ORDER BY created_at DESC
      LIMIT $3`,
    [clientId, [...CANCEL_REASONS_QUE_CUENTAN], Math.max(CANCEL_DAILY_MAX, 50)],
  )

  const faltan = esperaPorCancelaciones(rows.map((r) => Number(r.hace_seg)))
  if (faltan <= 0) return { ok: true }
  return { ok: false, motivo: 'cooldown', esperaMinutos: faltan }
}

/**
 * El texto que ve el cliente. Va acá y no en la ruta para que el mensaje sea
 * el mismo venga de donde venga la comprobación.
 */
export function mensajeDeBloqueo(resultado: ResultadoLimite): string {
  if (resultado.motivo === 'too_many_active') {
    return MAX_ACTIVE_ORDERS_PER_CLIENT === 1
      ? 'Ya tienes un mandado en curso. Termínalo o cancélalo antes de pedir otro.'
      : `Ya tienes ${resultado.activos} mandados en curso. Termina alguno antes de pedir otro.`
  }
  const minutos = resultado.esperaMinutos ?? 0
  if (minutos >= 60) {
    const horas = Math.ceil(minutos / 60)
    return `Cancelaste varios mandados seguidos. Podrás pedir otro en ${horas} ${horas === 1 ? 'hora' : 'horas'}.`
  }
  return `Cancelaste varios mandados seguidos. Podrás pedir otro en ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'}.`
}
