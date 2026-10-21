import { query } from '../db'
import { BUSINESS_TIMEZONE } from '../config/merchants'

// ============================================================
// MANDADITOS SAC - ¿Se le puede pedir a este comercio AHORA? (ciclo 44)
// ============================================================
// Cinco preguntas, y las cinco tienen que dar que sí:
//
//   1. ¿Está aprobado?          merchants.status = 'ACTIVE'
//   2. ¿Está abierto?           merchants.is_open y sin pausa vigente
//   3. ¿Dentro del horario?     alguna franja de merchant_hours lo cubre
//   4. ¿Antes del CORTE?        cierre − preparación − margen
//   5. ¿Puede cobrar?           cuenta de Mercado Pago conectada, o QR de Yape
//                               subido si cobra en modo manual (ciclo 81)
//
// La quinta: la comida se paga en la app y el dinero va a la cuenta del
// comercio. Sin cuenta conectada no hay a dónde mandarlo, y el pedido se
// quedaría sin pagar —y sin llegar a la cocina— para siempre.
//
// La cuarta es la que casi nadie implementa y la que evita el pedido imposible:
// aceptar a las 21:58 un pedido de 25 minutos en un local que cierra a las
// 22:00 es programar un incumplimiento.
//
// ⚠ Esto se evalúa DOS veces y no una: al listar el catálogo y otra vez en el
// checkout. Entre que el cliente mira la lista y aprieta pagar pasan minutos, y
// en ese rato el local pudo cerrar, pausarse o cruzar su corte. Comprobar solo
// al listar es cobrar por un pedido que nadie va a preparar.

export interface Disponibilidad {
  abierto: boolean
  /** Por qué no, cuando no. Lo traduce la app; acá va el código. */
  motivo?: 'inactivo' | 'cerrado' | 'pausado' | 'fuera_de_horario' | 'pasado_el_corte' | 'sin_cobro'
  /** Hasta qué hora local admite pedidos hoy. Es lo que se le muestra al comercio. */
  corteHoy?: string
}

/**
 * La condición SQL de "comercio pedible ahora", para incrustar en el catálogo.
 *
 * Va como fragmento y no como función por una razón práctica: el catálogo tiene
 * que filtrar y ordenar por distancia en la MISMA consulta. Resolverlo en
 * TypeScript obligaría a traerse todos los comercios y descartarlos en memoria,
 * que es rápido con doce y absurdo con doscientos.
 *
 * `$${n}` es el índice del primer parámetro que consume (ninguno hoy: todo sale
 * de la fila y de `now()`).
 */
/** ¿Tiene el comercio `m` a dónde mandar el pago de la comida? */
const SQL_PUEDE_COBRAR = `(
  CASE m.payment_mode
    WHEN 'QR_MANUAL' THEN m.payment_qr_file_name IS NOT NULL
    ELSE EXISTS (
      SELECT 1 FROM merchant_payment_accounts pa
       WHERE pa.merchant_id = m.id AND pa.status = 'CONNECTED' AND pa.expires_at > now()
    )
  END
)`

export const SQL_COMERCIO_PEDIBLE = `
  m.status = 'ACTIVE'
  AND m.is_open = true
  AND (m.paused_until IS NULL OR m.paused_until <= now())
  AND EXISTS (
    SELECT 1 FROM merchant_hours h
     WHERE h.merchant_id = m.id
       AND h.weekday = EXTRACT(DOW FROM (now() AT TIME ZONE '${BUSINESS_TIMEZONE}'))
       AND (now() AT TIME ZONE '${BUSINESS_TIMEZONE}')::time >= h.opens_at
       -- EL CORTE: no basta con estar dentro del horario, tiene que quedar
       -- tiempo de cocinar antes de cerrar.
       AND (now() AT TIME ZONE '${BUSINESS_TIMEZONE}')::time
           <= h.closes_at - make_interval(mins => m.default_prep_minutes + m.close_margin_minutes)
  )
  AND ${SQL_PUEDE_COBRAR}
`

/**
 * Lo mismo, pero para UN comercio y explicando el no.
 *
 * El catálogo necesita filtrar; el checkout necesita decir por qué. Un 409 que
 * solo dice "no disponible" hace que el cliente lo intente otras cinco veces.
 */
export async function comprobarDisponibilidad(merchantId: string): Promise<Disponibilidad> {
  const filas = await query<{
    status: string
    is_open: boolean
    pausado: boolean
    en_horario: boolean
    antes_del_corte: boolean
    corte_hoy: string | null
    puede_cobrar: boolean
  }>(
    `SELECT m.status,
            m.is_open,
            (m.paused_until IS NOT NULL AND m.paused_until > now()) AS pausado,
            EXISTS (
              SELECT 1 FROM merchant_hours h
               WHERE h.merchant_id = m.id
                 AND h.weekday = EXTRACT(DOW FROM (now() AT TIME ZONE $2))
                 AND (now() AT TIME ZONE $2)::time BETWEEN h.opens_at AND h.closes_at
            ) AS en_horario,
            EXISTS (
              SELECT 1 FROM merchant_hours h
               WHERE h.merchant_id = m.id
                 AND h.weekday = EXTRACT(DOW FROM (now() AT TIME ZONE $2))
                 AND (now() AT TIME ZONE $2)::time >= h.opens_at
                 AND (now() AT TIME ZONE $2)::time
                     <= h.closes_at - make_interval(mins => m.default_prep_minutes + m.close_margin_minutes)
            ) AS antes_del_corte,
            (
              SELECT to_char(
                       max(h.closes_at - make_interval(mins => m.default_prep_minutes + m.close_margin_minutes)),
                       'HH24:MI')
                FROM merchant_hours h
               WHERE h.merchant_id = m.id
                 AND h.weekday = EXTRACT(DOW FROM (now() AT TIME ZONE $2))
            ) AS corte_hoy,
            ${SQL_PUEDE_COBRAR} AS puede_cobrar
       FROM merchants m
      WHERE m.id = $1`,
    [merchantId, BUSINESS_TIMEZONE],
  )

  const m = filas[0]
  if (!m) return { abierto: false, motivo: 'inactivo' }

  const corteHoy = m.corte_hoy ?? undefined
  if (m.status !== 'ACTIVE') return { abierto: false, motivo: 'inactivo', corteHoy }
  if (m.pausado) return { abierto: false, motivo: 'pausado', corteHoy }
  if (!m.is_open) return { abierto: false, motivo: 'cerrado', corteHoy }
  if (!m.en_horario) return { abierto: false, motivo: 'fuera_de_horario', corteHoy }
  // Dentro del horario pero ya no da tiempo: es el caso que más confunde al
  // comercio, y por eso se distingue de "cerrado" en vez de mezclarlos.
  if (!m.antes_del_corte) return { abierto: false, motivo: 'pasado_el_corte', corteHoy }
  // Al final: si además está cerrado, lo útil para el comercio es saber eso
  // primero. Esto lo resuelve el dueño una sola vez, desde el panel.
  if (!m.puede_cobrar) return { abierto: false, motivo: 'sin_cobro', corteHoy }

  return { abierto: true, corteHoy }
}
