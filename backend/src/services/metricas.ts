import { timingSafeEqual } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client'
import { ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3'
import { pool, query } from '../db'

/**
 * Métricas para Grafana (observación O-02 del APF3, 2026-12-03).
 *
 * `GET /metrics` en formato Prometheus. Lo lee un Prometheus por la red privada
 * (en local, `infra/monitoring`; en Railway, su propio servicio) y Grafana lo
 * grafica. Tres familias:
 *
 * - **Del proceso** (CPU, memoria, event loop): `collectDefaultMetrics`.
 * - **De la API**: duración y código de cada petición, por ruta. La ruta es el
 *   patrón de Express (`/orders/:id`), nunca la URL: con ids en la etiqueta
 *   cada pedido sería una serie nueva y Prometheus se llenaría.
 * - **Del negocio**: repartidores en línea, mandados por estado, cancelados,
 *   vencidos sin ofertas y alertas a los admins. Se leen de la base al momento
 *   de cada lectura, con una caché corta para que dos lectores no dupliquen las
 *   consultas.
 *
 * **Sin `METRICS_TOKEN` el endpoint no existe** (404): las métricas dicen
 * cuánta gente usa la app y a qué hora, y eso no se publica. Con el token, se
 * pide `Authorization: Bearer <token>`.
 */

export const registro = new Registry()
registro.setDefaultLabels({ app: 'mandaditos-backend' })
collectDefaultMetrics({ register: registro, prefix: 'mandaditos_' })

const duracion = new Histogram({
  name: 'mandaditos_http_request_duration_seconds',
  help: 'Duración de las peticiones HTTP, por método, ruta y código',
  labelNames: ['method', 'route', 'status'] as const,
  // Cortes alrededor de la línea base (p50 432 ms) y de los umbrales del
  // tablero (800 ms y 1,5 s).
  buckets: [0.05, 0.1, 0.25, 0.5, 0.8, 1, 1.5, 2.5, 5, 10],
  registers: [registro],
})

const alertasAdmin = new Counter({
  name: 'mandaditos_admin_alerts_total',
  help: 'Alertas push enviadas a los administradores, por tipo',
  labelNames: ['type'] as const,
  registers: [registro],
})

const copiaArchivos = new Gauge({
  name: 'mandaditos_uploads_backup_last_success_timestamp_seconds',
  help: 'Cuándo terminó bien la última copia cifrada de los archivos subidos (epoch)',
  registers: [registro],
})

const copiaArchivosErrores = new Counter({
  name: 'mandaditos_uploads_backup_failures_total',
  help: 'Copias de archivos subidos que fallaron o se frenaron',
  registers: [registro],
})

/** La ruta como la declaró Express, o una etiqueta fija si no hubo ruta. */
function rutaDe(req: Request): string {
  const patron = (req.route as { path?: unknown } | undefined)?.path
  if (typeof patron === 'string') return `${req.baseUrl}${patron}` || '/'
  return 'sin_ruta'
}

/** Middleware: mide cada petición al terminar. `/metrics` no se mide a sí misma. */
export function medirPeticiones(req: Request, res: Response, next: NextFunction): void {
  if (req.path === '/metrics') return next()
  const fin = duracion.startTimer()
  res.on('finish', () => {
    fin({ method: req.method, route: rutaDe(req), status: String(res.statusCode) })
  })
  next()
}

export function contarAlertaAdmin(tipo: unknown): void {
  alertasAdmin.inc({ type: typeof tipo === 'string' && tipo ? tipo : 'sin_tipo' })
}

export function registrarCopiaArchivos(ok: boolean): void {
  if (ok) copiaArchivos.setToCurrentTime()
  else copiaArchivosErrores.inc()
}

// ── Negocio ──

const CACHE_MS = 15_000
let ultimaLectura = 0
let lectura: Promise<void> | null = null

const repartidoresEnLinea = new Gauge({
  name: 'mandaditos_drivers_online',
  help: 'Repartidores con el interruptor en línea',
  registers: [registro],
})
const repartidoresConGps = new Gauge({
  name: 'mandaditos_drivers_online_fresh_gps',
  help: 'Repartidores en línea que reportaron su posición en los últimos 10 minutos',
  registers: [registro],
})
const pedidosAbiertos = new Gauge({
  name: 'mandaditos_orders_open',
  help: 'Pedidos vivos por estado y rubro (ERRAND = mandado, MERCHANT = comercio)',
  labelNames: ['status', 'kind'] as const,
  registers: [registro],
})
const pedidosUrgentes = new Gauge({
  name: 'mandaditos_orders_urgent',
  help: 'Traspasos urgentes esperando repartidor',
  registers: [registro],
})
const canceladosUltimaHora = new Gauge({
  name: 'mandaditos_orders_cancelled_last_hour',
  help: 'Pedidos cancelados en la última hora, por motivo',
  labelNames: ['reason'] as const,
  registers: [registro],
})
const completadosUltimaHora = new Gauge({
  name: 'mandaditos_orders_completed_last_hour',
  help: 'Pedidos completados en la última hora',
  registers: [registro],
})
const conexionesBase = new Gauge({
  name: 'mandaditos_db_pool_connections',
  help: 'Conexiones del pool de Postgres, por estado',
  labelNames: ['state'] as const,
  registers: [registro],
})
const lecturaNegocioOk = new Gauge({
  name: 'mandaditos_business_metrics_up',
  help: '1 si la última lectura de métricas del negocio salió bien',
  registers: [registro],
})

async function leerNegocio(): Promise<void> {
  try {
    const [g] = await query<{ en_linea: number; con_gps: number }>(
      `SELECT count(*) FILTER (WHERE is_online)::int AS en_linea,
              count(*) FILTER (WHERE is_online AND updated_at > (now() AT TIME ZONE 'UTC') - interval '10 minutes')::int AS con_gps
         FROM driver_gps_track`,
    )
    repartidoresEnLinea.set(g?.en_linea ?? 0)
    repartidoresConGps.set(g?.con_gps ?? 0)

    const abiertos = await query<{ status: string; kind: string; n: number }>(
      `SELECT status, COALESCE(order_kind, 'ERRAND') AS kind, count(*)::int AS n
         FROM orders
        WHERE status NOT IN ('COMPLETED_CONFIRMED', 'CANCELLED')
        GROUP BY 1, 2`,
    )
    pedidosAbiertos.reset()
    for (const f of abiertos) pedidosAbiertos.set({ status: f.status, kind: f.kind }, f.n)

    const [u] = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM orders WHERE urgent_at IS NOT NULL AND status = 'PENDING_ASSIGNMENT'`,
    )
    pedidosUrgentes.set(u?.n ?? 0)

    // Los cancelados se borran de `orders`: el hecho del DW los conserva con su motivo.
    const cancelados = await query<{ motivo: string; n: number }>(
      `SELECT COALESCE(m.codigo_motivo, 'SIN_MOTIVO') AS motivo, count(*)::int AS n
         FROM fact_pedidos f
         LEFT JOIN dim_motivos_cancelacion m ON m.motivo_key = f.motivo_cancelacion_key
        WHERE f.fue_cancelado
          AND f.fecha_actualizacion > (now() AT TIME ZONE 'UTC') - interval '1 hour'
        GROUP BY 1`,
    )
    canceladosUltimaHora.reset()
    for (const f of cancelados) canceladosUltimaHora.set({ reason: f.motivo }, f.n)

    const [c] = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM orders
        WHERE status = 'COMPLETED_CONFIRMED' AND closed_at > now() - interval '1 hour'`,
    )
    completadosUltimaHora.set(c?.n ?? 0)
    lecturaNegocioOk.set(1)
  } catch (err) {
    lecturaNegocioOk.set(0)
    console.error('[Metricas] no se pudieron leer las métricas del negocio:', err instanceof Error ? err.message : err)
  }
}

async function refrescar(): Promise<void> {
  conexionesBase.set({ state: 'total' }, pool.totalCount)
  conexionesBase.set({ state: 'idle' }, pool.idleCount)
  conexionesBase.set({ state: 'waiting' }, pool.waitingCount)
  if (Date.now() - ultimaLectura < CACHE_MS) return
  if (!lectura) {
    lectura = leerNegocio().finally(() => {
      ultimaLectura = Date.now()
      lectura = null
    })
  }
  await lectura
}

function tokenValido(cabecera: string | undefined, esperado: string): boolean {
  const dado = Buffer.from(cabecera?.startsWith('Bearer ') ? cabecera.slice(7) : '')
  const bueno = Buffer.from(esperado)
  return dado.length === bueno.length && timingSafeEqual(dado, bueno)
}

/** `GET /metrics`. 404 sin `METRICS_TOKEN`; 401 con un token que no coincide. */
export async function servirMetricas(req: Request, res: Response): Promise<void> {
  const esperado = process.env.METRICS_TOKEN
  if (!esperado) {
    res.status(404).json({ error: 'Not found' })
    return
  }
  if (!tokenValido(req.headers.authorization, esperado)) {
    res.status(401).json({ error: 'Unauthorized' })
    return
  }
  await refrescar()
  res.set('Content-Type', registro.contentType)
  res.send(await registro.metrics())
}

// ── Respaldo de la base (RPO medido) ──
//
// El dump nocturno lo hace otro servicio (`backup-db`), así que el backend no se
// entera solo de cuándo corrió. Cada 10 min mira el bucket: el `LastModified`
// del dump más nuevo de `diario/` es, restado a la hora actual, cuántos datos se
// perderían si la base se rompiera ahora. Ese es el RPO real, contra el
// objetivo de 24 h.

const ultimoDump = new Gauge({
  name: 'mandaditos_db_backup_last_timestamp_seconds',
  help: 'Cuándo se subió el dump más reciente de la base a R2 (epoch)',
  registers: [registro],
})
const tamanoDump = new Gauge({
  name: 'mandaditos_db_backup_last_size_bytes',
  help: 'Tamaño del dump más reciente de la base en R2',
  registers: [registro],
})
const dumpsDiarios = new Gauge({
  name: 'mandaditos_db_backup_daily_count',
  help: 'Dumps de la base en el prefijo diario/ (retención de 7 días)',
  registers: [registro],
})
const revisionRespaldoOk = new Gauge({
  name: 'mandaditos_db_backup_check_up',
  help: '1 si la última revisión del bucket de respaldos salió bien',
  registers: [registro],
})

export async function revisarRespaldoBase(): Promise<void> {
  const { R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env
  if (!R2_ENDPOINT || !R2_BUCKET || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) return
  const s3 = new S3Client({
    region: 'auto',
    endpoint: R2_ENDPOINT,
    credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
  })
  try {
    let token: string | undefined
    let ultimo: { fecha: Date; tamano: number } | null = null
    let cuantos = 0
    do {
      const r = await s3.send(new ListObjectsV2Command({ Bucket: R2_BUCKET, Prefix: 'diario/', ContinuationToken: token }))
      for (const o of r.Contents ?? []) {
        if (!o.Key?.endsWith('.dump.age') || !o.LastModified) continue
        cuantos++
        if (!ultimo || o.LastModified > ultimo.fecha) ultimo = { fecha: o.LastModified, tamano: o.Size ?? 0 }
      }
      token = r.IsTruncated ? r.NextContinuationToken : undefined
    } while (token)
    dumpsDiarios.set(cuantos)
    if (ultimo) {
      ultimoDump.set(ultimo.fecha.getTime() / 1000)
      tamanoDump.set(ultimo.tamano)
    }
    revisionRespaldoOk.set(1)
  } catch (err) {
    revisionRespaldoOk.set(0)
    console.error('[Metricas] no se pudo revisar el bucket de respaldos:', err instanceof Error ? err.message : err)
  } finally {
    s3.destroy()
  }
}

export function startRespaldoMetricas(): NodeJS.Timeout | null {
  if (!process.env.R2_ENDPOINT || !process.env.R2_BUCKET) return null
  void revisarRespaldoBase()
  const timer = setInterval(() => void revisarRespaldoBase(), 10 * 60 * 1000)
  timer.unref()
  return timer
}
