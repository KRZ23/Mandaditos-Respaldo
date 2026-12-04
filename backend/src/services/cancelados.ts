import { query } from '../db'

/**
 * El desglose de los cancelados de un día (2026-12-02).
 *
 * La tarjeta "cancelados" del Resumen decía cuántos, pero no por qué: para saber
 * si un cancelado fue una prueba, un error del cliente o un mandado que nadie
 * atendió había que leer la base a mano. Acá se cruza lo que queda de cada uno
 * —el pedido se borra al cancelarse—: el hecho del DW (ofertas, tiempos, motivo),
 * la foto de `order_audit` (qué pidió, si llegó a la flota, la nota del cliente)
 * y la cuenta del cliente (si es nueva, si ya completó algo antes).
 *
 * El día es el mismo con el que la tarjeta los cuenta (`dim_tiempo` de la
 * creación), para que la lista y el número coincidan.
 */

export type TipoLectura =
  | 'ANTES_DE_PUBLICAR'
  | 'TRAS_ASIGNAR'
  | 'CON_OFERTAS'
  | 'SIN_RESPUESTA'
  | 'SISTEMA'

export interface DatosLectura {
  responsable: string | null
  nombreMotivo: string | null
  anunciado: boolean
  ofertas: number
  asignado: boolean
  segundosEspera: number | null
}

const duracion = (s: number | null): string => {
  if (s == null) return ''
  if (s < 60) return `${Math.round(s)} s`
  const min = Math.round(s / 60)
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`
}

/**
 * Una frase que diga qué pasó, sacada solo de los hechos: nunca adivina la
 * intención del cliente. "Probable prueba o error" sale solo cuando el mandado
 * ni siquiera llegó a los repartidores.
 */
export function lecturaCancelacion(d: DatosLectura): { tipo: TipoLectura; texto: string } {
  const espera = duracion(d.segundosEspera)
  if (d.responsable && d.responsable !== 'CLIENTE') {
    const motivo = d.nombreMotivo ?? 'Lo canceló el sistema'
    return { tipo: 'SISTEMA', texto: espera ? `${motivo}: se cerró a los ${espera}.` : `${motivo}.` }
  }
  if (!d.anunciado) {
    return {
      tipo: 'ANTES_DE_PUBLICAR',
      texto: `Canceló${espera ? ` a los ${espera}` : ''}, antes de que llegara a los repartidores. Probable prueba o error.`,
    }
  }
  if (d.asignado) {
    return { tipo: 'TRAS_ASIGNAR', texto: 'Eligió a un repartidor y después canceló.' }
  }
  if (d.ofertas > 0) {
    const n = d.ofertas === 1 ? '1 oferta' : `${d.ofertas} ofertas`
    return {
      tipo: 'CON_OFERTAS',
      texto: `Recibió ${n} y canceló igual: no fue por falta de respuesta.`,
    }
  }
  return {
    tipo: 'SIN_RESPUESTA',
    texto: `Nadie ofertó${espera ? ` en los ${espera} que esperó` : ''}.`,
  }
}

interface Fila {
  id: string
  creado_en: Date
  cancelado_en: Date | null
  anunciado_en: string | null
  descripcion: string | null
  recojo: string | null
  entrega: string | null
  km: string | null
  tarifa: string
  ofertas: number
  segundos_primera_oferta: string | null
  tipo_pedido: string | null
  notas: string | null
  motivo_codigo: string | null
  motivo_nombre: string | null
  responsable: string | null
  cancelado_por_rol: string | null
  cliente_id: string | null
  cliente_nombre: string | null
  cliente_registro: Date | null
  cliente_completados: number
  cliente_cancelados: number
  repartidor_nombre: string | null
}

export interface Cancelado {
  id: string
  creadoEn: string
  canceladoEn: string | null
  segundosEspera: number | null
  descripcion: string | null
  recojo: string | null
  entrega: string | null
  km: number | null
  tarifa: number
  tipoPedido: string
  anunciado: boolean
  ofertas: number
  segundosPrimeraOferta: number | null
  repartidor: string | null
  motivo: { codigo: string | null; nombre: string | null; responsable: string | null }
  canceladoPor: string | null
  notas: string | null
  cliente: {
    id: string | null
    nombre: string | null
    registradoEn: string | null
    /** Se registró menos de 24 h antes de pedir. */
    cuentaNueva: boolean
    completados: number
    cancelados: number
  }
  lectura: { tipo: TipoLectura; texto: string }
}

export async function canceladosDelDia(fecha: string): Promise<Cancelado[]> {
  const filas = await query<Fila>(
    `SELECT p.pedido_id_original::text AS id,
            -- fecha_carga es cuándo entró al DW; la hora de creación real va en la foto.
            COALESCE((a.snapshot->>'created_at')::timestamp, p.fecha_carga) AS creado_en,
            COALESCE(a.created_at, p.fecha_actualizacion) AS cancelado_en,
            a.snapshot->>'announced_at' AS anunciado_en,
            a.snapshot->>'item_description' AS descripcion,
            a.snapshot->>'pickup_address' AS recojo,
            a.snapshot->>'delivery_address' AS entrega,
            a.snapshot->>'route_km' AS km,
            p.tarifa_delivery::text AS tarifa,
            p.ofertas_recibidas::int AS ofertas,
            p.segundos_primera_oferta::text AS segundos_primera_oferta,
            a.snapshot->>'order_kind' AS tipo_pedido,
            COALESCE(a.snapshot->>'cancel_notes', a.reason_notes) AS notas,
            m.codigo_motivo AS motivo_codigo,
            m.nombre_motivo AS motivo_nombre,
            m.responsable,
            quien.role AS cancelado_por_rol,
            u.usuario_id::text AS cliente_id,
            trim(concat(u.nombres, ' ', u.apellidos)) AS cliente_nombre,
            u.fecha_registro AS cliente_registro,
            (SELECT count(*) FROM orders o
              WHERE o.client_id = u.usuario_id AND o.status = 'COMPLETED_CONFIRMED')::int AS cliente_completados,
            (SELECT count(*) FROM fact_pedidos f2
              WHERE f2.usuario_key = p.usuario_key AND f2.fue_cancelado)::int AS cliente_cancelados,
            CASE WHEN r.id IS NOT NULL
                 THEN trim(concat(r.first_name, ' ', left(r.last_name, 1), '.')) END AS repartidor_nombre
       FROM fact_pedidos p
       JOIN dim_tiempo t ON t.tiempo_key = p.tiempo_creacion_key
       JOIN dim_estados_pedido e ON e.estado_key = p.estado_pedido_key
       LEFT JOIN dim_motivos_cancelacion m ON m.motivo_key = p.motivo_cancelacion_key
       LEFT JOIN dim_usuarios u ON u.usuario_key = p.usuario_key
       LEFT JOIN users r ON r.id = p.conductor_id_original
       LEFT JOIN LATERAL (
              SELECT x.created_at, x.snapshot, x.reason_notes, x.cancelled_by
                FROM order_audit x
               WHERE x.order_id = p.pedido_id_original
               ORDER BY x.created_at DESC
               LIMIT 1
            ) a ON true
       LEFT JOIN users quien ON quien.id = a.cancelled_by
      WHERE e.categoria = 'CANCELADO'
        AND t.fecha_completa = $1::date
      ORDER BY 2`,
    [fecha],
  )

  return filas.map((f) => {
    const creado = f.creado_en
    const cancelado = f.cancelado_en
    const segundosEspera =
      cancelado && creado ? Math.max(0, (cancelado.getTime() - creado.getTime()) / 1000) : null
    const anunciado = f.anunciado_en != null
    const asignado = f.repartidor_nombre != null
    const registro = f.cliente_registro
    const cuentaNueva = registro != null && creado.getTime() - registro.getTime() < 24 * 3600 * 1000
    return {
      id: f.id,
      creadoEn: creado.toISOString(),
      canceladoEn: cancelado ? cancelado.toISOString() : null,
      segundosEspera,
      descripcion: f.descripcion,
      recojo: f.recojo,
      entrega: f.entrega,
      km: f.km != null ? Number(f.km) : null,
      tarifa: Number(f.tarifa),
      tipoPedido: f.tipo_pedido ?? 'ERRAND',
      anunciado,
      ofertas: f.ofertas,
      segundosPrimeraOferta: f.segundos_primera_oferta != null ? Number(f.segundos_primera_oferta) : null,
      repartidor: f.repartidor_nombre,
      motivo: { codigo: f.motivo_codigo, nombre: f.motivo_nombre, responsable: f.responsable },
      canceladoPor: f.cancelado_por_rol,
      notas: f.notas,
      cliente: {
        id: f.cliente_id,
        nombre: f.cliente_nombre || null,
        registradoEn: registro ? registro.toISOString() : null,
        cuentaNueva,
        completados: f.cliente_completados,
        cancelados: f.cliente_cancelados,
      },
      lectura: lecturaCancelacion({
        responsable: f.responsable,
        nombreMotivo: f.motivo_nombre,
        anunciado,
        ofertas: f.ofertas,
        asignado,
        segundosEspera,
      }),
    }
  })
}
