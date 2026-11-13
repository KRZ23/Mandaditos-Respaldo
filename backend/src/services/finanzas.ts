import { query, queryOne } from '../db'
import { BUSINESS_TIMEZONE } from '../config/merchants'
import { SQL_PUEDE_COBRAR } from './merchantAvailability'

// ============================================================
// MANDADITOS SAC - Finanzas del panel (ciclo 86)
// ============================================================
// Cuánto ganó cada quien. El dinero de un pedido tiene tres dueños y no se
// mezclan (plan 86, "Los tres bolsillos"):
//
//   Repartidor → la tarifa de reparto. Se cobra EN LA PUERTA: es lo declarado
//                por la tarifa aceptada, no un cobro que la app haya visto.
//   Comercio   → la comida (`merchant_charges`), que entra directo a su cuenta.
//   Plataforma → turnos vendidos + comisiones (hoy 0) − reembolsos que absorbe.
//
// Todo sale de la base operativa y no del DW: los pedidos completados, los
// cobros y los reembolsos nunca se borran (`borrarPedidoSiNoTieneDinero`). La
// excepción son las CANCELACIONES: el mandado cancelado sin dinero se borra, y
// el único lugar donde quedan todas —con su motivo, vengan de donde vengan— es
// el hecho del DW, que las escribe por trigger.
//
// Fechas: las columnas `timestamp` sin zona (`deliveries.delivered_at`,
// `fact_pedidos.fecha_actualizacion`) guardan la hora UTC de la base y se leen
// con `AT TIME ZONE 'UTC'`. Los días se cortan en hora de Lima: un pedido a las
// 23:30 de Lima es de ese día, no del siguiente.
//
// Todo agregado sale casteado (`::int`, `::float8`): node-postgres devuelve
// `bigint` y `numeric` como cadenas, y en la app `0 + "0"` concatena.

export interface Periodo {
  /** Inclusivo, `YYYY-MM-DD` en hora de Lima. */
  from: string
  to: string
  /** Límites reales, para las consultas: [ini, fin). */
  ini: Date
  fin: Date
}

/** Más de un año no cabe en un teléfono ni en una consulta razonable. */
export const MAX_DIAS = 366

export class PeriodoInvalido extends Error {}

/**
 * Convierte las fechas de la petición en límites. Sin fechas: los últimos 30
 * días, hoy incluido. Las cuentas de calendario las hace Postgres en la zona
 * del negocio, no el proceso (que corre en UTC).
 */
export async function resolverPeriodo(from?: string, to?: string): Promise<Periodo> {
  const fila = await queryOne<{ from: string; to: string; ini: Date; fin: Date; dias: number }>(
    `WITH p AS (
       SELECT COALESCE($1::date, COALESCE($2::date, (now() AT TIME ZONE $3)::date) - 29) AS desde,
              COALESCE($2::date, (now() AT TIME ZONE $3)::date) AS hasta
     )
     SELECT to_char(desde, 'YYYY-MM-DD') AS from,
            to_char(hasta, 'YYYY-MM-DD') AS to,
            desde::timestamp AT TIME ZONE $3 AS ini,
            (hasta + 1)::timestamp AT TIME ZONE $3 AS fin,
            (hasta - desde + 1)::int AS dias
       FROM p`,
    [from ?? null, to ?? null, BUSINESS_TIMEZONE],
  )
  if (!fila) throw new PeriodoInvalido('Período inválido')
  if (fila.dias < 1) throw new PeriodoInvalido('La fecha de inicio va antes que la de fin')
  if (fila.dias > MAX_DIAS) throw new PeriodoInvalido(`El período no puede pasar de ${MAX_DIAS} días`)
  return { from: fila.from, to: fila.to, ini: fila.ini, fin: fila.fin }
}

// ── Las piezas de SQL que comparten todas las consultas ──
// $1 = ini, $2 = fin. Lo único interpolado son estas constantes.

/**
 * Una fila por entrega ganada en el período.
 *
 * Cuenta la entrega VIVA (`released_at IS NULL`): en un relevo, quien entregó
 * se lleva la tarifa entera y quien soltó el mandado no gana nada en el
 * sistema (pregunta P2 del plan, sin regla todavía). `DELIVERED` sin confirmar
 * cuenta igual: el repartidor ya cobró en la puerta.
 */
const CTE_ENTREGAS = `
entregas AS (
  SELECT d.driver_id, o.id AS order_id, o.order_kind, o.merchant_id, o.status,
         o.item_description,
         COALESCE(o.route_km, 0)::numeric AS km,
         COALESCE(p.driver_earnings, o.delivery_fee)::numeric AS ganancia,
         COALESCE(p.platform_commission, 0)::numeric AS comision,
         b.published_fee::numeric AS publicada,
         d.delivered_at AT TIME ZONE 'UTC' AS entregado,
         ((d.delivered_at AT TIME ZONE 'UTC') AT TIME ZONE '${BUSINESS_TIMEZONE}')::date AS dia,
         EXISTS (
           SELECT 1 FROM deliveries x
            WHERE x.order_id = o.id AND x.released_at IS NOT NULL AND x.custody_state = 'HANDED_OFF'
         ) AS relevo
    FROM deliveries d
    JOIN orders o ON o.id = d.order_id
    LEFT JOIN LATERAL (
      SELECT driver_earnings, platform_commission FROM payments
       WHERE order_id = o.id ORDER BY created_at DESC LIMIT 1
    ) p ON true
    LEFT JOIN LATERAL (
      SELECT published_fee FROM order_bids
       WHERE order_id = o.id AND driver_id = d.driver_id AND status = 'ACCEPTED'
       ORDER BY created_at DESC LIMIT 1
    ) b ON true
   WHERE d.released_at IS NULL
     AND d.delivered_at IS NOT NULL
     AND o.status IN ('DELIVERED', 'COMPLETED_CONFIRMED')
     AND d.delivered_at AT TIME ZONE 'UTC' >= $1
     AND d.delivered_at AT TIME ZONE 'UTC' < $2
)`

/** La comida cobrada en el período, por la fecha en que se pagó. */
const CTE_COBROS = `
cobros AS (
  SELECT mc.order_id, o.merchant_id, mc.items_subtotal, mc.discount_amount,
         mc.charged_amount, mc.commission, mc.paid_to_merchant,
         CASE WHEN mc.provider = 'QR_MANUAL' THEN 'QR_MANUAL' ELSE mc.method END AS metodo,
         (mc.paid_at AT TIME ZONE '${BUSINESS_TIMEZONE}')::date AS dia
    FROM merchant_charges mc
    JOIN orders o ON o.id = mc.order_id
   WHERE mc.status IN ('PAID', 'REFUNDED')
     AND mc.paid_at >= $1 AND mc.paid_at < $2
)`

/**
 * Reembolsos del período. `DONE` es dinero que salió; `FAILED` y los que
 * siguen en curso van aparte, como alerta.
 */
const CTE_REEMBOLSOS = `
reembolsos AS (
  SELECT r.id, r.order_id, o.merchant_id, r.amount, r.kind, r.reason, r.fault,
         r.borne_by, r.method, r.status, r.created_at
    FROM refunds r
    JOIN orders o ON o.id = r.order_id
   WHERE r.created_at >= $1 AND r.created_at < $2
)`

/**
 * Pedidos cancelados del período, con su motivo, desde el hecho del DW. La
 * fecha es la de la última escritura del hecho, que para un cancelado es la
 * cancelación: después de cancelar el pedido no se vuelve a tocar.
 */
const CTE_CANCELADOS = `
cancelados AS (
  SELECT f.pedido_id_original AS order_id, dm.merchant_id,
         COALESCE(m.codigo_motivo, 'SIN_MOTIVO') AS motivo,
         COALESCE(m.nombre_motivo, 'Sin motivo registrado') AS nombre,
         COALESCE(m.es_perdida_de_demanda, false) AS es_perdida
    FROM fact_pedidos f
    LEFT JOIN dim_motivos_cancelacion m ON m.motivo_key = f.motivo_cancelacion_key
    LEFT JOIN dim_merchant dm ON dm.merchant_key = f.merchant_key
   WHERE f.fue_cancelado
     AND f.fecha_actualizacion AT TIME ZONE 'UTC' >= $1
     AND f.fecha_actualizacion AT TIME ZONE 'UTC' < $2
)`

const r2 = (n: number) => Math.round(n * 100) / 100

// ============================================================
// Resumen general
// ============================================================

export interface ResumenFinanzas {
  periodo: { from: string; to: string }
  volumen: {
    total: number
    comida: number
    tarifas: number
    mandados: { pedidos: number; tarifas: number }
    courier: { pedidos: number; comida: number; tarifas: number }
  }
  repartidores: { ganado: number; entregas: number; sinConfirmar: number; activos: number; km: number }
  comercios: {
    pedidosPagados: number
    vendido: number
    descuentos: number
    cobrado: number
    comisiones: number
    netoComercios: number
    reembolsosComercio: number
  }
  plataforma: {
    turnos: number
    turnosVendidos: number
    turnosCancelados: number
    comisiones: number
    reembolsosAbsorbidos: number
    neto: number
  }
  porMetodo: { metodo: string; pedidos: number; monto: number }[]
  porDia: { fecha: string; mandados: number; courier: number; tarifas: number; comida: number }[]
  cancelaciones: { motivo: string; nombre: string; total: number; esPerdida: boolean }[]
  alertas: AlertasFinanzas
}

/** Lo que está trabado AHORA. No depende del período: es la bandeja de hoy. */
export interface AlertasFinanzas {
  reembolsosFallidos: number
  reembolsosEnCurso: number
  pagosQrSinConfirmar: number
  pedidosSinPagar: number
  comerciosSinCobro: number
  custodiasAbiertas: number
  documentosPorVencer: number
  entregasSinConfirmar24h: number
}

export async function alertas(): Promise<AlertasFinanzas> {
  const fila = await queryOne<AlertasFinanzas>(
    `SELECT
       (SELECT count(*) FROM refunds WHERE status = 'FAILED')::int AS "reembolsosFallidos",
       (SELECT count(*) FROM refunds WHERE status IN ('PENDING', 'SENT'))::int AS "reembolsosEnCurso",
       (SELECT count(*) FROM merchant_charges
         WHERE provider = 'QR_MANUAL' AND status = 'PENDING' AND proof_file_name IS NOT NULL)::int
         AS "pagosQrSinConfirmar",
       (SELECT count(*) FROM orders
         WHERE order_kind = 'MERCHANT' AND status <> 'CANCELLED'
           AND COALESCE(payment_status, 'pending') = 'pending')::int AS "pedidosSinPagar",
       (SELECT count(*) FROM merchants m
         WHERE m.status = 'ACTIVE' AND NOT ${SQL_PUEDE_COBRAR})::int AS "comerciosSinCobro",
       (SELECT count(*) FROM deliveries WHERE custody_state = 'PENDING_HANDOFF')::int AS "custodiasAbiertas",
       (SELECT count(*) FROM driver_documents
         WHERE status = 'APPROVED' AND expires_at IS NOT NULL
           AND expires_at <= (now() AT TIME ZONE '${BUSINESS_TIMEZONE}')::date + 7)::int
         AS "documentosPorVencer",
       (SELECT count(*) FROM deliveries d JOIN orders o ON o.id = d.order_id
         WHERE d.released_at IS NULL AND o.status = 'DELIVERED'
           AND d.delivered_at AT TIME ZONE 'UTC' < now() - interval '24 hours')::int
         AS "entregasSinConfirmar24h"`,
  )
  return fila!
}

export async function resumen(p: Periodo): Promise<ResumenFinanzas> {
  const params = [p.ini, p.fin]

  const [rep, com, plat, porMetodo, porDia, cancelaciones, alertasHoy] = await Promise.all([
    queryOne<{
      ganado: number
      entregas: number
      sin_confirmar: number
      activos: number
      km: number
      comisiones: number
      mandados: number
      mandados_tarifas: number
      courier: number
      courier_tarifas: number
    }>(
      `WITH ${CTE_ENTREGAS}
       SELECT COALESCE(sum(ganancia), 0)::float8 AS ganado,
              count(*)::int AS entregas,
              count(*) FILTER (WHERE status = 'DELIVERED')::int AS sin_confirmar,
              count(DISTINCT driver_id)::int AS activos,
              COALESCE(sum(km), 0)::float8 AS km,
              COALESCE(sum(comision), 0)::float8 AS comisiones,
              count(*) FILTER (WHERE order_kind = 'ERRAND')::int AS mandados,
              COALESCE(sum(ganancia) FILTER (WHERE order_kind = 'ERRAND'), 0)::float8 AS mandados_tarifas,
              count(*) FILTER (WHERE order_kind = 'MERCHANT')::int AS courier,
              COALESCE(sum(ganancia) FILTER (WHERE order_kind = 'MERCHANT'), 0)::float8 AS courier_tarifas
         FROM entregas`,
      params,
    ),
    queryOne<{
      pagados: number
      vendido: number
      descuentos: number
      cobrado: number
      comisiones: number
      a_comercios: number
      reembolsos_comercio: number
      reembolsos_plataforma: number
    }>(
      `WITH ${CTE_COBROS}, ${CTE_REEMBOLSOS}
       SELECT (SELECT count(*) FROM cobros)::int AS pagados,
              (SELECT COALESCE(sum(items_subtotal), 0) FROM cobros)::float8 AS vendido,
              (SELECT COALESCE(sum(discount_amount), 0) FROM cobros)::float8 AS descuentos,
              (SELECT COALESCE(sum(charged_amount), 0) FROM cobros)::float8 AS cobrado,
              (SELECT COALESCE(sum(commission), 0) FROM cobros)::float8 AS comisiones,
              (SELECT COALESCE(sum(paid_to_merchant), 0) FROM cobros)::float8 AS a_comercios,
              (SELECT COALESCE(sum(amount), 0) FROM reembolsos
                WHERE status = 'DONE' AND borne_by = 'MERCHANT')::float8 AS reembolsos_comercio,
              (SELECT COALESCE(sum(amount), 0) FROM reembolsos
                WHERE status = 'DONE' AND borne_by = 'PLATFORM')::float8 AS reembolsos_plataforma`,
      params,
    ),
    queryOne<{ turnos: number; vendidos: number; cancelados: number }>(
      `SELECT COALESCE(sum(paid_amount) FILTER (WHERE status <> 'CANCELLED'), 0)::float8 AS turnos,
              count(*) FILTER (WHERE status <> 'CANCELLED')::int AS vendidos,
              COALESCE(sum(paid_amount) FILTER (WHERE status = 'CANCELLED'), 0)::float8 AS cancelados
         FROM driver_shift_subscriptions
        WHERE created_at >= $1 AND created_at < $2`,
      params,
    ),
    query<{ metodo: string; pedidos: number; monto: number }>(
      `WITH ${CTE_COBROS}
       SELECT COALESCE(metodo, 'OTRO') AS metodo, count(*)::int AS pedidos,
              sum(charged_amount)::float8 AS monto
         FROM cobros GROUP BY 1 ORDER BY monto DESC`,
      params,
    ),
    query<{ fecha: string; mandados: number; courier: number; tarifas: number; comida: number }>(
      `WITH ${CTE_ENTREGAS}, ${CTE_COBROS},
       dias AS (
         SELECT generate_series(
                  ($1::timestamptz AT TIME ZONE '${BUSINESS_TIMEZONE}')::date,
                  ($2::timestamptz AT TIME ZONE '${BUSINESS_TIMEZONE}')::date - 1,
                  interval '1 day')::date AS dia
       )
       SELECT to_char(d.dia, 'YYYY-MM-DD') AS fecha,
              (SELECT count(*) FROM entregas e WHERE e.dia = d.dia AND e.order_kind = 'ERRAND')::int AS mandados,
              (SELECT count(*) FROM entregas e WHERE e.dia = d.dia AND e.order_kind = 'MERCHANT')::int AS courier,
              (SELECT COALESCE(sum(ganancia), 0) FROM entregas e WHERE e.dia = d.dia)::float8 AS tarifas,
              (SELECT COALESCE(sum(charged_amount), 0) FROM cobros c WHERE c.dia = d.dia)::float8 AS comida
         FROM dias d ORDER BY d.dia`,
      params,
    ),
    query<{ motivo: string; nombre: string; total: number; esPerdida: boolean }>(
      `WITH ${CTE_CANCELADOS}
       SELECT motivo, nombre, count(*)::int AS total, bool_or(es_perdida) AS "esPerdida"
         FROM cancelados GROUP BY motivo, nombre ORDER BY total DESC`,
      params,
    ),
    alertas(),
  ])

  const comida = com!.cobrado
  const tarifas = rep!.ganado
  const comisiones = r2(rep!.comisiones + com!.comisiones)

  return {
    periodo: { from: p.from, to: p.to },
    volumen: {
      total: r2(comida + tarifas),
      comida,
      tarifas,
      mandados: { pedidos: rep!.mandados, tarifas: rep!.mandados_tarifas },
      courier: { pedidos: rep!.courier, comida, tarifas: rep!.courier_tarifas },
    },
    repartidores: {
      ganado: rep!.ganado,
      entregas: rep!.entregas,
      sinConfirmar: rep!.sin_confirmar,
      activos: rep!.activos,
      km: r2(rep!.km),
    },
    comercios: {
      pedidosPagados: com!.pagados,
      vendido: com!.vendido,
      descuentos: com!.descuentos,
      cobrado: com!.cobrado,
      comisiones: com!.comisiones,
      netoComercios: r2(com!.a_comercios - com!.reembolsos_comercio),
      reembolsosComercio: com!.reembolsos_comercio,
    },
    plataforma: {
      turnos: plat!.turnos,
      turnosVendidos: plat!.vendidos,
      turnosCancelados: plat!.cancelados,
      comisiones,
      reembolsosAbsorbidos: com!.reembolsos_plataforma,
      neto: r2(plat!.turnos + comisiones - com!.reembolsos_plataforma),
    },
    porMetodo,
    porDia,
    cancelaciones,
    alertas: alertasHoy,
  }
}

// ============================================================
// Repartidores
// ============================================================

export interface FilaRepartidor {
  driverId: string
  nombre: string
  placa: string | null
  estadoCuenta: string
  entregas: number
  ganado: number
  promedioPorEntrega: number
  km: number
  mandados: { entregas: number; ganado: number }
  courier: { entregas: number; ganado: number }
  turnoPagado: number
  /** Ganado − turno pagado en el período. Puede ser negativo. */
  neto: number
  diasActivos: number
  sinConfirmar: number
  abandonos: number
  pesoAbandonos24h: number
  relevosEntregados: number
  calificacion: number | null
  resenas: number
  turnoVigente: boolean
  enLinea: boolean
  ultimaPosicion: string | null
  enCurso: boolean
  custodiaAbierta: boolean
  documentosPorVencer: number
  alertas: string[]
}

/**
 * Una fila por repartidor, aunque no haya hecho nada en el período: el que
 * paga turno y no gana es justo el que hay que ver.
 */
const SQL_REPARTIDORES = `
WITH ${CTE_ENTREGAS},
por_driver AS (
  SELECT driver_id,
         count(*)::int AS entregas,
         sum(ganancia) AS ganado,
         sum(km) AS km,
         count(*) FILTER (WHERE order_kind = 'ERRAND')::int AS m_entregas,
         COALESCE(sum(ganancia) FILTER (WHERE order_kind = 'ERRAND'), 0) AS m_ganado,
         count(*) FILTER (WHERE order_kind = 'MERCHANT')::int AS c_entregas,
         COALESCE(sum(ganancia) FILTER (WHERE order_kind = 'MERCHANT'), 0) AS c_ganado,
         count(DISTINCT dia)::int AS dias,
         count(*) FILTER (WHERE status = 'DELIVERED')::int AS sin_confirmar,
         count(*) FILTER (WHERE relevo)::int AS relevos
    FROM entregas GROUP BY driver_id
),
turnos AS (
  SELECT driver_id, sum(paid_amount) AS pagado
    FROM driver_shift_subscriptions
   WHERE status <> 'CANCELLED' AND created_at >= $1 AND created_at < $2
   GROUP BY driver_id
),
abandonos AS (
  SELECT driver_id, count(*)::int AS n
    FROM deliveries
   WHERE release_reason IS NOT NULL AND released_at >= $1 AND released_at < $2
   GROUP BY driver_id
)
SELECT u.id AS "driverId",
       u.first_name || ' ' || u.last_name AS nombre,
       u.vehicle_plate AS placa,
       u.account_status AS "estadoCuenta",
       COALESCE(pd.entregas, 0) AS entregas,
       COALESCE(pd.ganado, 0)::float8 AS ganado,
       COALESCE(pd.km, 0)::float8 AS km,
       COALESCE(pd.m_entregas, 0) AS m_entregas,
       COALESCE(pd.m_ganado, 0)::float8 AS m_ganado,
       COALESCE(pd.c_entregas, 0) AS c_entregas,
       COALESCE(pd.c_ganado, 0)::float8 AS c_ganado,
       COALESCE(t.pagado, 0)::float8 AS "turnoPagado",
       COALESCE(pd.dias, 0) AS "diasActivos",
       COALESCE(pd.sin_confirmar, 0) AS "sinConfirmar",
       COALESCE(ab.n, 0) AS abandonos,
       COALESCE((SELECT peso FROM v_abandonos_por_repartidor v WHERE v.driver_id = u.id), 0)::int
         AS "pesoAbandonos24h",
       COALESCE(pd.relevos, 0) AS "relevosEntregados",
       (SELECT round(avg(rating), 1)::float8 FROM driver_reviews r WHERE r.driver_id = u.id) AS calificacion,
       (SELECT count(*) FROM driver_reviews r WHERE r.driver_id = u.id)::int AS resenas,
       EXISTS (
         SELECT 1 FROM driver_shift_subscriptions s
          WHERE s.driver_id = u.id AND s.status = 'ACTIVE' AND now() BETWEEN s.starts_at AND s.ends_at
       ) AS "turnoVigente",
       COALESCE(g.is_online, false) AS "enLinea",
       g.updated_at AT TIME ZONE 'UTC' AS "ultimaPosicion",
       EXISTS (
         SELECT 1 FROM deliveries d JOIN orders o ON o.id = d.order_id
          WHERE d.driver_id = u.id AND d.released_at IS NULL
            AND o.status IN ('ASSIGNED', 'ARRIVED_TO_PICKUP', 'PICKED_UP', 'IN_TRANSIT')
       ) AS "enCurso",
       EXISTS (
         SELECT 1 FROM deliveries d WHERE d.driver_id = u.id AND d.custody_state = 'PENDING_HANDOFF'
       ) AS "custodiaAbierta",
       (SELECT count(*) FROM driver_documents dd
         WHERE dd.driver_id = u.id AND dd.status = 'APPROVED' AND dd.expires_at IS NOT NULL
           AND dd.expires_at <= (now() AT TIME ZONE '${BUSINESS_TIMEZONE}')::date + 7)::int
         AS "documentosPorVencer"
  FROM users u
  LEFT JOIN por_driver pd ON pd.driver_id = u.id
  LEFT JOIN turnos t ON t.driver_id = u.id
  LEFT JOIN abandonos ab ON ab.driver_id = u.id
  LEFT JOIN driver_gps_track g ON g.driver_id = u.id
 WHERE (u.is_driver AND u.deleted_at IS NULL) OR pd.driver_id IS NOT NULL`

type FilaCruda = Omit<FilaRepartidor, 'mandados' | 'courier' | 'promedioPorEntrega' | 'neto' | 'alertas'> & {
  m_entregas: number
  m_ganado: number
  c_entregas: number
  c_ganado: number
}

function armarRepartidor(f: FilaCruda): FilaRepartidor {
  const { m_entregas, m_ganado, c_entregas, c_ganado, ...resto } = f
  const alertasFila: string[] = []
  if (f.turnoPagado > 0 && f.entregas === 0) alertasFila.push('paga_y_no_gana')
  if (!f.turnoVigente && f.estadoCuenta === 'ACTIVE') alertasFila.push('sin_turno')
  if (f.estadoCuenta === 'PENDING_REVIEW') alertasFila.push('en_revision')
  if (f.documentosPorVencer > 0) alertasFila.push('docs_por_vencer')
  if (f.custodiaAbierta) alertasFila.push('custodia')
  if (f.pesoAbandonos24h > 0) alertasFila.push('abandonos')
  if (f.sinConfirmar > 0) alertasFila.push('sin_confirmar')
  return {
    ...resto,
    ultimaPosicion: f.ultimaPosicion ? new Date(f.ultimaPosicion).toISOString() : null,
    km: r2(f.km),
    mandados: { entregas: m_entregas, ganado: m_ganado },
    courier: { entregas: c_entregas, ganado: c_ganado },
    promedioPorEntrega: f.entregas > 0 ? r2(f.ganado / f.entregas) : 0,
    neto: r2(f.ganado - f.turnoPagado),
    alertas: alertasFila,
  }
}

export type OrdenRepartidores = 'ganado' | 'neto' | 'entregas' | 'abandonos'

export async function repartidores(p: Periodo, orden: OrdenRepartidores = 'ganado'): Promise<FilaRepartidor[]> {
  const filas = (await query<FilaCruda>(SQL_REPARTIDORES, [p.ini, p.fin])).map(armarRepartidor)
  return filas.sort((a, b) => b[orden] - a[orden] || a.nombre.localeCompare(b.nombre))
}

export interface DetalleRepartidor extends FilaRepartidor {
  periodo: { from: string; to: string }
  entregasDetalle: {
    orderId: string
    fecha: string
    tipo: 'ERRAND' | 'MERCHANT'
    descripcion: string | null
    comercio: string | null
    km: number
    tarifa: number
    publicada: number | null
    estado: string
    relevo: boolean
  }[]
  turnos: { id: string; tipo: string; estado: string; pagado: number; desde: string; hasta: string; creado: string }[]
  porDia: { fecha: string; entregas: number; ganado: number }[]
}

export async function detalleRepartidor(p: Periodo, driverId: string): Promise<DetalleRepartidor | null> {
  const params = [p.ini, p.fin, driverId]
  const fila = await queryOne<FilaCruda>(
    `SELECT * FROM (${SQL_REPARTIDORES}) t WHERE t."driverId" = $3`,
    params,
  )
  if (!fila) return null

  const [entregasDetalle, turnosFilas, porDia] = await Promise.all([
    query<DetalleRepartidor['entregasDetalle'][number]>(
      `WITH ${CTE_ENTREGAS}
       SELECT e.order_id AS "orderId", e.entregado AS fecha, e.order_kind AS tipo,
              e.item_description AS descripcion, m.name AS comercio,
              e.km::float8 AS km, e.ganancia::float8 AS tarifa, e.publicada::float8 AS publicada,
              e.status AS estado, e.relevo
         FROM entregas e LEFT JOIN merchants m ON m.id = e.merchant_id
        WHERE e.driver_id = $3
        ORDER BY e.entregado DESC
        LIMIT 500`,
      params,
    ),
    query<DetalleRepartidor['turnos'][number]>(
      `SELECT id, shift_type AS tipo, status AS estado, paid_amount::float8 AS pagado,
              starts_at AS desde, ends_at AS hasta, created_at AS creado
         FROM driver_shift_subscriptions
        WHERE driver_id = $3 AND created_at >= $1 AND created_at < $2
        ORDER BY created_at DESC`,
      params,
    ),
    query<{ fecha: string; entregas: number; ganado: number }>(
      `WITH ${CTE_ENTREGAS}
       SELECT to_char(dia, 'YYYY-MM-DD') AS fecha, count(*)::int AS entregas, sum(ganancia)::float8 AS ganado
         FROM entregas WHERE driver_id = $3 GROUP BY dia ORDER BY dia`,
      params,
    ),
  ])

  return {
    ...armarRepartidor(fila),
    periodo: { from: p.from, to: p.to },
    entregasDetalle,
    turnos: turnosFilas,
    porDia,
  }
}

// ============================================================
// Comercios
// ============================================================

export interface FilaComercio {
  merchantId: string
  nombre: string
  grupoId: string | null
  grupo: string | null
  rubro: string
  estado: string
  modoCobro: string
  cobroConectado: boolean
  pedidos: number
  pagados: number
  vendido: number
  descuentos: number
  cobrado: number
  comision: number
  /** Lo que le llegó, menos los reembolsos que absorbió él. */
  neto: number
  ticketPromedio: number
  reembolsos: { comercio: number; plataforma: number; fallidos: number }
  cancelados: { motivo: string; total: number }[]
  prepPrometida: number | null
  prepReal: number | null
  /** Porcentaje de pedidos que estuvieron listos después de lo prometido. */
  pctTarde: number | null
  tarifasGeneradas: number
  calificacion: number | null
  alertas: string[]
}

const SQL_COMERCIOS = `
WITH ${CTE_ENTREGAS}, ${CTE_COBROS}, ${CTE_REEMBOLSOS}, ${CTE_CANCELADOS},
c AS (
  SELECT merchant_id, count(*)::int AS pagados,
         sum(items_subtotal) AS vendido, sum(discount_amount) AS descuentos,
         sum(charged_amount) AS cobrado, sum(commission) AS comision,
         sum(paid_to_merchant) AS a_comercio
    FROM cobros GROUP BY merchant_id
),
r AS (
  SELECT merchant_id,
         COALESCE(sum(amount) FILTER (WHERE status = 'DONE' AND borne_by = 'MERCHANT'), 0) AS comercio,
         COALESCE(sum(amount) FILTER (WHERE status = 'DONE' AND borne_by = 'PLATFORM'), 0) AS plataforma,
         count(*) FILTER (WHERE status = 'FAILED')::int AS fallidos
    FROM reembolsos GROUP BY merchant_id
),
k AS (
  SELECT merchant_id, json_agg(json_build_object('motivo', motivo, 'total', total) ORDER BY total DESC) AS lista
    FROM (SELECT merchant_id, motivo, count(*)::int AS total FROM cancelados
           WHERE merchant_id IS NOT NULL GROUP BY merchant_id, motivo) x
   GROUP BY merchant_id
),
prep AS (
  SELECT merchant_id,
         avg(prep_minutes)::float8 AS prometida,
         avg(extract(epoch FROM (ready_at - created_at)) / 60)::float8 AS real,
         count(*)::int AS listos,
         count(*) FILTER (WHERE ready_at > ready_eta_at)::int AS tarde
    FROM merchant_orders
   WHERE ready_at IS NOT NULL AND NOT ready_auto AND ready_at >= $1 AND ready_at < $2
   GROUP BY merchant_id
),
creados AS (
  SELECT merchant_id, count(*)::int AS n
    FROM merchant_orders WHERE created_at >= $1 AND created_at < $2
   GROUP BY merchant_id
),
t AS (
  SELECT merchant_id, sum(ganancia) AS tarifas FROM entregas
   WHERE merchant_id IS NOT NULL GROUP BY merchant_id
)
SELECT m.id AS "merchantId", m.name AS nombre, m.group_id AS "grupoId", g.name AS grupo,
       m.kind AS rubro, m.status AS estado, m.payment_mode AS "modoCobro",
       ${SQL_PUEDE_COBRAR} AS "cobroConectado",
       COALESCE(creados.n, 0) AS pedidos,
       COALESCE(c.pagados, 0) AS pagados,
       COALESCE(c.vendido, 0)::float8 AS vendido,
       COALESCE(c.descuentos, 0)::float8 AS descuentos,
       COALESCE(c.cobrado, 0)::float8 AS cobrado,
       COALESCE(c.comision, 0)::float8 AS comision,
       COALESCE(c.a_comercio, 0)::float8 AS a_comercio,
       COALESCE(r.comercio, 0)::float8 AS r_comercio,
       COALESCE(r.plataforma, 0)::float8 AS r_plataforma,
       COALESCE(r.fallidos, 0) AS r_fallidos,
       COALESCE(k.lista, '[]'::json) AS cancelados,
       round(prep.prometida::numeric, 1)::float8 AS "prepPrometida",
       round(prep.real::numeric, 1)::float8 AS "prepReal",
       prep.listos, prep.tarde,
       COALESCE(t.tarifas, 0)::float8 AS "tarifasGeneradas",
       (SELECT round(avg(rating), 1)::float8 FROM merchant_reviews mr WHERE mr.merchant_id = m.id) AS calificacion,
       EXISTS (
         SELECT 1 FROM merchant_charges mc JOIN orders o ON o.id = mc.order_id
          WHERE o.merchant_id = m.id AND mc.provider = 'QR_MANUAL'
            AND mc.status = 'PENDING' AND mc.proof_file_name IS NOT NULL
       ) AS qr_pendiente
  FROM merchants m
  LEFT JOIN merchant_groups g ON g.id = m.group_id
  LEFT JOIN c ON c.merchant_id = m.id
  LEFT JOIN r ON r.merchant_id = m.id
  LEFT JOIN k ON k.merchant_id = m.id
  LEFT JOIN prep ON prep.merchant_id = m.id
  LEFT JOIN creados ON creados.merchant_id = m.id
  LEFT JOIN t ON t.merchant_id = m.id`

type ComercioCrudo = Omit<FilaComercio, 'neto' | 'ticketPromedio' | 'reembolsos' | 'pctTarde' | 'alertas'> & {
  a_comercio: number
  r_comercio: number
  r_plataforma: number
  r_fallidos: number
  listos: number | null
  tarde: number | null
  qr_pendiente: boolean
}

/** Con menos de esto, "llega tarde" es ruido: dos pedidos no hacen un patrón. */
const MIN_MUESTRA_TARDE = 5

function armarComercio(f: ComercioCrudo): FilaComercio {
  const { a_comercio, r_comercio, r_plataforma, r_fallidos, listos, tarde, qr_pendiente, ...resto } = f
  const pctTarde = listos ? Math.round(((tarde ?? 0) / listos) * 100) : null
  const alertasFila: string[] = []
  if (f.estado === 'ACTIVE' && !f.cobroConectado) alertasFila.push('sin_cobro')
  if (qr_pendiente) alertasFila.push('qr_sin_confirmar')
  if (r_fallidos > 0) alertasFila.push('reembolso_fallido')
  if (pctTarde !== null && (listos ?? 0) >= MIN_MUESTRA_TARDE && pctTarde >= 30) alertasFila.push('tarde')
  return {
    ...resto,
    neto: r2(a_comercio - r_comercio),
    ticketPromedio: f.pagados > 0 ? r2(f.cobrado / f.pagados) : 0,
    reembolsos: { comercio: r_comercio, plataforma: r_plataforma, fallidos: r_fallidos },
    pctTarde,
    alertas: alertasFila,
  }
}

export async function comercios(p: Periodo): Promise<FilaComercio[]> {
  const filas = (await query<ComercioCrudo>(SQL_COMERCIOS, [p.ini, p.fin])).map(armarComercio)
  return filas.sort((a, b) => b.cobrado - a.cobrado || a.nombre.localeCompare(b.nombre))
}

export interface FilaGrupo {
  grupoId: string | null
  grupo: string
  locales: FilaComercio[]
  pedidos: number
  pagados: number
  vendido: number
  descuentos: number
  cobrado: number
  comision: number
  neto: number
  tarifasGeneradas: number
  reembolsos: { comercio: number; plataforma: number; fallidos: number }
  alertas: string[]
}

/**
 * Consolidado por grupo (ciclo 83): una franquicia con cinco locales es un solo
 * cliente para quien la administra. Un comercio sin grupo va solo.
 */
export function agruparPorGrupo(filas: FilaComercio[]): FilaGrupo[] {
  const grupos = new Map<string, FilaGrupo>()
  for (const f of filas) {
    const clave = f.grupoId ?? `solo:${f.merchantId}`
    const g = grupos.get(clave) ?? {
      grupoId: f.grupoId,
      grupo: f.grupo ?? f.nombre,
      locales: [],
      pedidos: 0,
      pagados: 0,
      vendido: 0,
      descuentos: 0,
      cobrado: 0,
      comision: 0,
      neto: 0,
      tarifasGeneradas: 0,
      reembolsos: { comercio: 0, plataforma: 0, fallidos: 0 },
      alertas: [],
    }
    g.locales.push(f)
    g.pedidos += f.pedidos
    g.pagados += f.pagados
    g.vendido = r2(g.vendido + f.vendido)
    g.descuentos = r2(g.descuentos + f.descuentos)
    g.cobrado = r2(g.cobrado + f.cobrado)
    g.comision = r2(g.comision + f.comision)
    g.neto = r2(g.neto + f.neto)
    g.tarifasGeneradas = r2(g.tarifasGeneradas + f.tarifasGeneradas)
    g.reembolsos.comercio = r2(g.reembolsos.comercio + f.reembolsos.comercio)
    g.reembolsos.plataforma = r2(g.reembolsos.plataforma + f.reembolsos.plataforma)
    g.reembolsos.fallidos += f.reembolsos.fallidos
    for (const a of f.alertas) if (!g.alertas.includes(a)) g.alertas.push(a)
    grupos.set(clave, g)
  }
  return [...grupos.values()].sort((a, b) => b.cobrado - a.cobrado || a.grupo.localeCompare(b.grupo))
}

export interface DetalleComercio extends FilaComercio {
  periodo: { from: string; to: string }
  productos: { nombre: string; cantidad: number; importe: number }[]
  porDia: { fecha: string; pedidos: number; cobrado: number }[]
  porMetodo: { metodo: string; pedidos: number; monto: number }[]
  reembolsosDetalle: {
    id: string
    orderId: string
    monto: number
    tipo: string
    motivo: string
    culpa: string
    absorbe: string
    estado: string
    fecha: string
  }[]
}

export async function detalleComercio(p: Periodo, merchantId: string): Promise<DetalleComercio | null> {
  const params = [p.ini, p.fin, merchantId]
  const fila = await queryOne<ComercioCrudo>(
    `SELECT * FROM (${SQL_COMERCIOS}) x WHERE x."merchantId" = $3`,
    params,
  )
  if (!fila) return null

  const [productos, porDia, porMetodo, reembolsosDetalle] = await Promise.all([
    // Por `name_snapshot` y no por id: el producto puede haberse borrado o
    // renombrado, y lo que se vendió aquel día fue lo que decía la línea.
    query<DetalleComercio['productos'][number]>(
      `WITH ${CTE_COBROS}
       SELECT i.name_snapshot AS nombre, sum(i.quantity)::int AS cantidad, sum(i.line_total)::float8 AS importe
         FROM cobros c JOIN merchant_order_items i ON i.order_id = c.order_id
        WHERE c.merchant_id = $3
        GROUP BY i.name_snapshot ORDER BY cantidad DESC, importe DESC LIMIT 20`,
      params,
    ),
    query<DetalleComercio['porDia'][number]>(
      `WITH ${CTE_COBROS}
       SELECT to_char(dia, 'YYYY-MM-DD') AS fecha, count(*)::int AS pedidos, sum(charged_amount)::float8 AS cobrado
         FROM cobros WHERE merchant_id = $3 GROUP BY dia ORDER BY dia`,
      params,
    ),
    query<DetalleComercio['porMetodo'][number]>(
      `WITH ${CTE_COBROS}
       SELECT COALESCE(metodo, 'OTRO') AS metodo, count(*)::int AS pedidos, sum(charged_amount)::float8 AS monto
         FROM cobros WHERE merchant_id = $3 GROUP BY 1 ORDER BY monto DESC`,
      params,
    ),
    query<DetalleComercio['reembolsosDetalle'][number]>(
      `WITH ${CTE_REEMBOLSOS}
       SELECT id, order_id AS "orderId", amount::float8 AS monto, kind AS tipo, reason AS motivo,
              fault AS culpa, borne_by AS absorbe, status AS estado, created_at AS fecha
         FROM reembolsos WHERE merchant_id = $3 ORDER BY created_at DESC`,
      params,
    ),
  ])

  return {
    ...armarComercio(fila),
    periodo: { from: p.from, to: p.to },
    productos,
    porDia,
    porMetodo,
    reembolsosDetalle,
  }
}
