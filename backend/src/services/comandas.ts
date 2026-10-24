import { query, queryOne } from '../db'
import { abrir } from './secretBox'
import { notifyUsers } from './notifications'
import { getIo } from '../ws/io'

// ============================================================
// MANDADITOS SAC - La comanda automática en Comandas (ciclo 82, parte 1)
// ============================================================
// Un pedido de comida pagado de un local emparejado con una sede de Comandas
// sale solo por las comanderas de esa sede. El camino:
//
//   anunciarPedidoPagado ─► fila CREATE en merchant_order_dispatch
//   cancelación / borrado ─► fila CANCEL (trigger de la 80)
//   barrido (10 s) ─► POST a Comandas, con reintentos y espera creciente
//
// Comandas es idempotente por `external_id` (= order_id): reintentar después de
// un timeout devuelve la misma orden, nunca imprime dos comandas.
//
// Si un local acumula comandas que no salen, se PAUSA solo (`paused_until`):
// vender lo que la cocina no ve es peor que dejar de vender un rato. Al volver
// a imprimir, la pausa que puso la integración se levanta sola.

const TIMEOUT_MS = Number(process.env.COMANDAS_TIMEOUT_MS ?? 8000)
const MAX_INTENTOS = Number(process.env.COMANDAS_MAX_INTENTOS ?? 8)
/** Comandas seguidas sin imprimir antes de pausar el local. */
const PAUSA_TRAS_FALLOS = Number(process.env.COMANDAS_PAUSA_FALLOS ?? 2)
/** Una comanda que lleva esto sin salir por la impresora cuenta como fallida. */
const MINUTOS_SIN_IMPRIMIR = Number(process.env.COMANDAS_PAUSA_MIN ?? 5)
const DURACION_PAUSA_MIN = Number(process.env.COMANDAS_PAUSA_DURACION_MIN ?? 30)

export class ComandasError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message)
  }

  /** 401/403: el token ya no vale. 5xx, 408, 429 o red: reintentable. */
  get reintentable(): boolean {
    return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500
  }
}

export interface Conexion {
  baseUrl: string
  token: string
}

/**
 * La URL de Comandas la escribe el dueño del grupo, y el servidor la llama: en
 * producción solo `https` y nunca una dirección interna, para que el campo no
 * sirva para sondear la red de Railway.
 */
export function urlDeComandasValida(raw: string): string | null {
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    return null
  }
  const produccion = process.env.NODE_ENV === 'production'
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && !produccion)) return null
  const host = u.hostname.toLowerCase()
  if (produccion) {
    const interno =
      host === 'localhost' ||
      host.endsWith('.internal') ||
      host.endsWith('.local') ||
      /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
      host.includes(':')
    if (interno) return null
  }
  return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`
}

export async function llamar<T>(c: Conexion, metodo: string, ruta: string, cuerpo?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${c.baseUrl}/api/integrations/mandaditos${ruta}`, {
      method: metodo,
      headers: {
        Authorization: `Bearer ${c.token}`,
        Accept: 'application/json',
        ...(cuerpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (err) {
    throw new ComandasError(0, `Comandas no respondió: ${(err as Error).message}`)
  }
  const texto = await res.text()
  let datos: any = null
  try {
    datos = texto ? JSON.parse(texto) : null
  } catch {
    datos = null
  }
  if (!res.ok) {
    throw new ComandasError(res.status, String(datos?.message ?? `Comandas respondió ${res.status}`).slice(0, 300), datos?.code)
  }
  // Un 200 que no es JSON (un proxy, una página de error) no puede tomarse por una respuesta:
  // se reintenta como si Comandas no hubiera contestado
  if (datos === null || typeof datos !== 'object') {
    throw new ComandasError(502, 'Comandas respondió algo que no es JSON')
  }
  return datos as T
}

export interface SedeDeComandas {
  id: string
  name: string
}

/** Comprueba el token y trae las sedes para emparejar. */
export async function sedesDeComandas(c: Conexion): Promise<{ tenantName: string | null; locations: SedeDeComandas[] }> {
  const r = await llamar<{ tenant?: { name?: string }; locations: SedeDeComandas[] }>(c, 'GET', '/locations')
  return { tenantName: r.tenant?.name ?? null, locations: r.locations ?? [] }
}

/** La conexión del grupo de un local, ya descifrada. */
export async function conexionDelGrupo(groupId: string): Promise<Conexion | null> {
  const fila = await queryOne<{ base_url: string; token_sealed: string }>(
    'SELECT base_url, token_sealed FROM group_integrations WHERE group_id = $1',
    [groupId],
  )
  return fila ? { baseUrl: fila.base_url, token: abrir(fila.token_sealed) } : null
}

// ── Encolar ──────────────────────────────────────────────────────

/**
 * El pedido pagado entra a la cola si su local está emparejado con una sede.
 * Idempotente: el webhook y la conciliación pueden anunciar el mismo pago.
 */
export async function encolarComanda(orderId: string): Promise<boolean> {
  const filas = await query<{ id: string }>(
    `INSERT INTO merchant_order_dispatch (order_id, merchant_id, kind)
     SELECT o.id, o.merchant_id, 'CREATE'
       FROM orders o
       JOIN merchant_location_links l ON l.merchant_id = o.merchant_id
      WHERE o.id = $1 AND o.order_kind = 'MERCHANT'
     ON CONFLICT (order_id, kind) DO NOTHING
     RETURNING id`,
    [orderId],
  )
  if (filas.length > 0) void barrerComandas().catch(() => {})
  return filas.length > 0
}

// ── Entregar ─────────────────────────────────────────────────────

interface FilaCola {
  id: string
  order_id: string
  merchant_id: string | null
  kind: 'CREATE' | 'CANCEL'
  attempts: number
}

interface ResumenComandas {
  id: string
  cancelled: boolean
  print: { status: 'none' | 'pending' | 'printed' | 'failed'; errors?: string[] }
}

export function codigoDelTablero(orderId: string): string {
  return orderId.slice(-4).toUpperCase()
}

/** Lo que viaja: sin dirección ni teléfono del cliente; la cocina no los necesita. */
async function cuerpoDeComanda(orderId: string, locationId: string) {
  const pedido = await queryOne<{ prep_minutes: number | null; carta: string | null; local: string }>(
    `SELECT mo.prep_minutes, l.name AS carta, m.name AS local
       FROM orders o
       JOIN merchants m ON m.id = o.merchant_id
       LEFT JOIN merchant_orders mo ON mo.order_id = o.id
       LEFT JOIN menu_lists l ON l.id = o.menu_list_id
      WHERE o.id = $1`,
    [orderId],
  )
  if (!pedido) return null
  const lineas = await query<{
    name_snapshot: string
    quantity: number
    line_total: string
    options_snapshot: { grupo: string; opcion: string }[] | null
    note: string | null
  }>(
    `SELECT name_snapshot, quantity, line_total, options_snapshot, note
       FROM merchant_order_items WHERE order_id = $1 ORDER BY name_snapshot`,
    [orderId],
  )
  return {
    external_id: orderId,
    // El mismo código que el tablero del panel (#C155): la cocina cruza la comanda con él
    code: codigoDelTablero(orderId),
    location_id: locationId,
    // Con una sola carta en el local, su nombre; si la app vieja no la dijo, el del local
    menu_name: (pedido.carta ?? pedido.local).slice(0, 80),
    prep_minutes: pedido.prep_minutes ?? undefined,
    items: lineas.map((l) => ({
      name: l.name_snapshot.slice(0, 100),
      quantity: l.quantity,
      // Lo que pagó el cliente por unidad (opciones y promoción incluidas)
      unit_price: Math.round((Number(l.line_total) / l.quantity) * 100) / 100,
      modifiers: (l.options_snapshot ?? []).map((o) => o.opcion).filter(Boolean).slice(0, 12).map((o) => String(o).slice(0, 60)),
      notes: l.note?.slice(0, 255) ?? null,
    })),
  }
}

async function enlaceDelLocal(merchantId: string | null) {
  if (!merchantId) return null
  return queryOne<{ group_id: string; comandas_location_id: string; auto_paused_at: Date | null }>(
    `SELECT l.group_id, l.comandas_location_id, l.auto_paused_at
       FROM merchant_location_links l WHERE l.merchant_id = $1`,
    [merchantId],
  )
}

async function marcarConexion(groupId: string, error: ComandasError | null): Promise<void> {
  if (error) {
    await query(
      `UPDATE group_integrations SET last_error = $2::text, status = CASE WHEN $3::boolean THEN 'ERROR' ELSE status END WHERE group_id = $1`,
      [groupId, error.message, error.status === 401 || error.status === 403],
    )
  } else {
    await query(`UPDATE group_integrations SET last_ok_at = now(), last_error = NULL, status = 'ACTIVE' WHERE group_id = $1`, [groupId])
  }
}

function esperaTras(intentos: number): number {
  // 15 s, 30 s, 1 min, 2 min… hasta 10 min
  return Math.min(15 * 2 ** intentos, 600)
}

async function procesar(f: FilaCola): Promise<void> {
  const enlace = await enlaceDelLocal(f.merchant_id)
  const conexion = enlace ? await conexionDelGrupo(enlace.group_id) : null
  if (!enlace || !conexion) {
    // Se desconectó o se desemparejó mientras esperaba: el tablero del panel sigue funcionando
    await query(`UPDATE merchant_order_dispatch SET status = 'SKIPPED', last_error = 'Local sin sede de Comandas' WHERE id = $1`, [f.id])
    return
  }

  try {
    if (f.kind === 'CREATE') {
      const cuerpo = await cuerpoDeComanda(f.order_id, enlace.comandas_location_id)
      if (!cuerpo || cuerpo.items.length === 0) {
        await query(`UPDATE merchant_order_dispatch SET status = 'SKIPPED', last_error = 'El pedido ya no existe' WHERE id = $1`, [f.id])
        return
      }
      const r = await llamar<ResumenComandas>(conexion, 'POST', '/orders', cuerpo)
      await query(
        `UPDATE merchant_order_dispatch
            SET status = 'SENT', sent_at = now(), last_error = NULL, comandas_order_id = $2,
                print_status = $3::text, printed_at = CASE WHEN $3::text = 'printed' THEN now() END
          WHERE id = $1`,
        [f.id, r.id, r.print.status],
      )
    } else {
      // Si la comanda todavía no había salido, no hay nada que anular en la cocina
      const creada = await queryOne<{ status: string }>(
        `SELECT status FROM merchant_order_dispatch WHERE order_id = $1 AND kind = 'CREATE'`,
        [f.order_id],
      )
      if (creada?.status !== 'SENT') {
        await query(
          `UPDATE merchant_order_dispatch SET status = 'SKIPPED'
            WHERE order_id = $1 AND (kind = 'CANCEL' OR (kind = 'CREATE' AND status IN ('PENDING','FAILED')))`,
          [f.order_id],
        )
        return
      }
      await llamar<ResumenComandas>(conexion, 'POST', `/orders/${f.order_id}/cancel`, { reason: 'Cancelado en Mandaditos' })
      await query(`UPDATE merchant_order_dispatch SET status = 'SENT', sent_at = now(), last_error = NULL WHERE id = $1`, [f.id])
    }
    await marcarConexion(enlace.group_id, null)
  } catch (err) {
    const e = err instanceof ComandasError ? err : new ComandasError(0, (err as Error).message)
    await marcarConexion(enlace.group_id, e)
    const agotado = f.attempts + 1 >= MAX_INTENTOS || (!e.reintentable && e.status !== 401 && e.status !== 403)
    await query(
      `UPDATE merchant_order_dispatch
          SET attempts = attempts + 1, last_error = $2::text,
              status = CASE WHEN $3::boolean THEN 'FAILED' ELSE status END,
              next_attempt_at = now() + make_interval(secs => $4::int)
        WHERE id = $1`,
      [f.id, e.message, agotado, esperaTras(f.attempts + 1)],
    )
  }
}

/** Pregunta a Comandas si las comandas recién enviadas ya salieron por la impresora. */
async function seguirImpresion(): Promise<void> {
  const enviadas = await query<{ id: string; order_id: string; merchant_id: string | null }>(
    `SELECT id, order_id, merchant_id FROM merchant_order_dispatch
      WHERE kind = 'CREATE' AND status = 'SENT' AND print_status IN ('pending','none')
        AND sent_at > now() - interval '30 minutes'
      ORDER BY sent_at LIMIT 30`,
  )
  for (const f of enviadas) {
    try {
      const enlace = await enlaceDelLocal(f.merchant_id)
      const conexion = enlace ? await conexionDelGrupo(enlace.group_id) : null
      if (!conexion) continue
      const r = await llamar<ResumenComandas>(conexion, 'GET', `/orders/${f.order_id}`)
      await query(
        `UPDATE merchant_order_dispatch SET print_status = $2::text,
                printed_at = CASE WHEN $2::text = 'printed' THEN COALESCE(printed_at, now()) ELSE printed_at END,
                last_error = CASE WHEN $2::text = 'failed' THEN $3::text ELSE last_error END
          WHERE id = $1`,
        [f.id, r.print.status, (r.print.errors ?? []).join('; ').slice(0, 300) || 'La comanda no se pudo imprimir'],
      )
    } catch {
      // El siguiente barrido vuelve a preguntar
    }
  }
}

/**
 * Pausa sola a los locales cuyas últimas comandas no salen, y levanta la pausa
 * que ella misma puso cuando vuelven a salir.
 */
async function vigilarLocales(): Promise<void> {
  const locales = await query<{
    merchant_id: string
    name: string
    fallidas: number
    imprimio: boolean
    auto_paused_at: Date | null
  }>(
    `SELECT l.merchant_id, m.name, l.auto_paused_at,
            (SELECT count(*)::int FROM (
               SELECT d.status, d.print_status, d.sent_at, d.created_at
                 FROM merchant_order_dispatch d
                WHERE d.merchant_id = l.merchant_id AND d.kind = 'CREATE' AND d.status <> 'SKIPPED'
                ORDER BY d.created_at DESC LIMIT $1
             ) u
              WHERE u.status = 'FAILED'
                 OR u.print_status = 'failed'
                 OR (u.status = 'PENDING' AND u.created_at < now() - make_interval(mins => $2))
                 OR (u.status = 'SENT' AND u.print_status IN ('pending','none') AND u.sent_at < now() - make_interval(mins => $2))
            ) AS fallidas,
            EXISTS (
              SELECT 1 FROM merchant_order_dispatch d
               WHERE d.merchant_id = l.merchant_id AND d.kind = 'CREATE' AND d.print_status = 'printed'
                 AND d.printed_at > COALESCE(l.auto_paused_at, '-infinity')
            ) AS imprimio
       FROM merchant_location_links l JOIN merchants m ON m.id = l.merchant_id`,
    [PAUSA_TRAS_FALLOS, MINUTOS_SIN_IMPRIMIR],
  )

  for (const l of locales) {
    if (!l.auto_paused_at && l.fallidas >= PAUSA_TRAS_FALLOS) {
      const pausado = await queryOne<{ id: string }>(
        `UPDATE merchants SET paused_until = now() + make_interval(mins => $2)
          WHERE id = $1 AND (paused_until IS NULL OR paused_until < now()) RETURNING id`,
        [l.merchant_id, DURACION_PAUSA_MIN],
      )
      if (!pausado) continue // el dueño ya lo había pausado: su pausa manda
      await query('UPDATE merchant_location_links SET auto_paused_at = now() WHERE merchant_id = $1', [l.merchant_id])
      avisarPausa(l.merchant_id, l.name).catch(() => {})
    } else if (l.auto_paused_at && l.imprimio) {
      // Volvió a imprimir: se levanta la pausa que puso la integración (si sigue vigente)
      await query(
        `UPDATE merchants SET paused_until = NULL WHERE id = $1 AND paused_until > now()`,
        [l.merchant_id],
      )
      await query('UPDATE merchant_location_links SET auto_paused_at = NULL WHERE merchant_id = $1', [l.merchant_id])
      getIo().to(`merchant:${l.merchant_id}`).emit('merchant:comandas', { merchantId: l.merchant_id, paused: false })
    }
  }
}

async function avisarPausa(merchantId: string, nombre: string): Promise<void> {
  getIo().to(`merchant:${merchantId}`).emit('merchant:comandas', { merchantId, paused: true })
  const duenos = await query<{ user_id: string }>(
    `SELECT user_id FROM merchant_users WHERE merchant_id = $1 AND (merchant_role = 'OWNER' OR is_on_call)`,
    [merchantId],
  )
  if (duenos.length === 0) return
  await notifyUsers(
    duenos.map((d) => d.user_id),
    'Local en pausa: las comandas no salen',
    `${nombre} no está imprimiendo los pedidos en Comandas. Lo pausamos ${DURACION_PAUSA_MIN} min para no vender lo que la cocina no ve. Revisa el agente de impresión.`,
    { type: 'merchant_comandas_paused', merchantId },
  )
}

/**
 * Los pasos van en fila, nunca dos a la vez: el encolado dispara uno en el acto
 * y el intervalo otro, y saltarse el segundo dejaría lo recién encolado
 * esperando al próximo intervalo.
 */
let cadena: Promise<void> = Promise.resolve()

/** Un paso del barrido. Exportado para las pruebas y para entregar en el acto al encolar. */
export function barrerComandas(): Promise<void> {
  const paso = cadena.then(pasoDelBarrido)
  cadena = paso.catch(() => {})
  return paso
}

async function pasoDelBarrido(): Promise<void> {
  // Reclamar: el próximo intento se corre un minuto para que otra instancia no la tome a la vez
  const filas = await query<FilaCola>(
    `UPDATE merchant_order_dispatch d SET next_attempt_at = now() + interval '1 minute'
       FROM (SELECT id FROM merchant_order_dispatch
              WHERE status = 'PENDING' AND next_attempt_at <= now()
              ORDER BY created_at
              LIMIT 20 FOR UPDATE SKIP LOCKED) c
      WHERE d.id = c.id
      RETURNING d.id, d.order_id, d.merchant_id, d.kind, d.attempts`,
  )
  // Primero las creaciones: una anulación de un pedido que todavía no salió no imprime nada
  for (const f of filas.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'CREATE' ? -1 : 1))) {
    // Un grupo con un problema propio (token ilegible tras rotar PAYMENT_TOKEN_KEY,
    // por ejemplo) no puede frenar las comandas de los demás
    await procesar(f).catch(async (err) => {
      console.error('[Comandas] fila', f.id, err)
      await query(
        `UPDATE merchant_order_dispatch SET attempts = attempts + 1, last_error = $2::text,
                next_attempt_at = now() + make_interval(secs => $3::int)
          WHERE id = $1`,
        [f.id, String((err as Error).message).slice(0, 300), esperaTras(f.attempts + 1)],
      ).catch(() => {})
    })
  }
  await seguirImpresion()
  await vigilarLocales()
}

const RECONCILIAR_CADA_MIN = Number(process.env.COMANDAS_RECONCILIAR_MIN ?? 15)

/**
 * La carta entera de cada grupo vinculado, por si se perdió un aviso de
 * Comandas. Un grupo que falla no frena a los demás.
 */
export async function reconciliarCartas(): Promise<void> {
  const { reconciliarGrupo } = await import('./cartaComandas')
  const grupos = await query<{ group_id: string }>(
    `SELECT group_id FROM group_integrations
      WHERE menu_linked_at IS NOT NULL
        AND (menu_reconciled_at IS NULL OR menu_reconciled_at < now() - make_interval(mins => $1::int))`,
    [RECONCILIAR_CADA_MIN],
  )
  for (const g of grupos) {
    await reconciliarGrupo(g.group_id).catch((err) => console.error('[Comandas] reconciliar', g.group_id, err))
  }
}

export function startComandasSweep(): NodeJS.Timeout {
  const timer = setInterval(() => {
    barrerComandas().catch((err) => console.error('[Comandas] barrido:', err))
  }, 10_000)
  timer.unref?.()
  const carta = setInterval(() => {
    reconciliarCartas().catch((err) => console.error('[Comandas] reconciliación:', err))
  }, 60_000)
  carta.unref?.()
  return timer
}
