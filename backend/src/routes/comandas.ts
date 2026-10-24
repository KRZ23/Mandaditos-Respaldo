import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { query, queryOne, withTransaction } from '../db'
import { requireAuth } from '../middleware/auth'
import { requireMerchantMember, requireGroupManager } from '../middleware/merchant'
import { createHash, createHmac, timingSafeEqual } from 'crypto'
import { sellar } from '../services/secretBox'
import { marcarListo } from '../services/merchantOrders'
import {
  ComandasError,
  barrerComandas,
  conexionDelGrupo,
  sedesDeComandas,
  urlDeComandasValida,
} from '../services/comandas'
import {
  aplicarAsistente,
  desvincularCarta,
  propuestaDelGrupo,
  reconciliarGrupo,
  sincronizarProducto,
} from '../services/cartaComandas'
import { abrir } from '../services/secretBox'

// ============================================================
// MANDADITOS SAC - Conectar Comandas (ciclo 82, parte 1)
// ============================================================
// El dueño del grupo conecta Comandas UNA vez (dirección + token que genera
// Comandas en Ajustes → Integraciones) y empareja cada local con una sede. Un
// local sin sede sigue como hoy: el tablero del panel es su único camino.

const router = Router()
router.use('/merchant/:merchantId/group/comandas', requireAuth, requireMerchantMember)
router.use('/merchant/:merchantId/comandas', requireAuth, requireMerchantMember)

function soloDueno(req: Request, res: Response): boolean {
  if (req.merchant!.groupRole !== 'GROUP_OWNER') {
    res.status(403).json({ error: 'Solo el dueño del grupo puede conectar Comandas' })
    return false
  }
  return true
}

function errorDeComandas(res: Response, err: unknown): void {
  if (err instanceof ComandasError) {
    const porToken = err.status === 401 || err.status === 403
    res.status(porToken ? 400 : 502).json({
      error: porToken
        ? 'Comandas no aceptó el token. Genera uno nuevo en Comandas (Ajustes → Integraciones) y pégalo aquí.'
        : `No pudimos hablar con Comandas: ${err.message}`,
      code: porToken ? 'token_invalido' : 'comandas_no_responde',
    })
    return
  }
  console.error('[Comandas] panel:', err)
  res.status(500).json({ error: 'No pudimos completar la conexión con Comandas' })
}

/** Estado de la conexión y de cada local del grupo. */
router.get('/merchant/:merchantId/group/comandas', requireGroupManager, async (req: Request, res: Response) => {
  try {
    const g = await queryOne<any>(
      `SELECT base_url, tenant_name, status, linked_at, last_ok_at, last_error, menu_linked_at, menu_reconciled_at
         FROM group_integrations WHERE group_id = $1`,
      [req.merchant!.groupId],
    )
    const locales = await query<any>(
      `SELECT m.id, m.name, l.comandas_location_id, l.comandas_location_name, l.auto_paused_at,
              (SELECT count(*)::int FROM merchant_order_dispatch d
                WHERE d.merchant_id = m.id AND d.kind = 'CREATE'
                  AND (d.status = 'FAILED' OR d.print_status = 'failed')
                  AND d.created_at > now() - interval '24 hours') AS fallidas_24h
         FROM merchants m
         LEFT JOIN merchant_location_links l ON l.merchant_id = m.id
        WHERE m.group_id = $1
        ORDER BY m.name`,
      [req.merchant!.groupId],
    )
    res.json({
      connected: !!g,
      baseUrl: g?.base_url ?? null,
      tenantName: g?.tenant_name ?? null,
      status: g?.status ?? null,
      linkedAt: g?.linked_at ?? null,
      lastOkAt: g?.last_ok_at ?? null,
      lastError: g?.last_error ?? null,
      menuLinkedAt: g?.menu_linked_at ?? null,
      menuReconciledAt: g?.menu_reconciled_at ?? null,
      locals: locales.map((l) => ({
        merchantId: l.id,
        name: l.name,
        locationId: l.comandas_location_id,
        locationName: l.comandas_location_name,
        autoPaused: l.auto_paused_at !== null,
        failedLast24h: l.fallidas_24h,
      })),
    })
  } catch (err) {
    console.error('[Comandas] estado:', err)
    res.status(500).json({ error: 'No pudimos cargar la conexión con Comandas' })
  }
})

/** Las sedes de Comandas, en vivo, para elegir con cuál va cada local. */
router.get('/merchant/:merchantId/group/comandas/locations', requireGroupManager, async (req: Request, res: Response) => {
  try {
    const c = await conexionDelGrupo(req.merchant!.groupId)
    if (!c) {
      res.status(404).json({ error: 'Comandas no está conectado', code: 'sin_conexion' })
      return
    }
    res.json(await sedesDeComandas(c))
  } catch (err) {
    errorDeComandas(res, err)
  }
})

const conectarSchema = z.object({
  baseUrl: z.string().trim().min(8).max(300),
  token: z.string().trim().min(20).max(200),
})

/**
 * Conectar (o cambiar el token). Se comprueba contra Comandas ANTES de guardar:
 * un token mal pegado no puede quedar como "conectado".
 */
router.put('/merchant/:merchantId/group/comandas', async (req: Request, res: Response) => {
  if (!soloDueno(req, res)) return
  const parsed = conectarSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Falta la dirección de Comandas o el token' })
    return
  }
  const baseUrl = urlDeComandasValida(parsed.data.baseUrl)
  if (!baseUrl) {
    res.status(400).json({ error: 'La dirección de Comandas tiene que ser https://…', code: 'url_invalida' })
    return
  }
  try {
    const conexion = { baseUrl, token: parsed.data.token }
    const r = await sedesDeComandas(conexion)
    await query(
      `INSERT INTO group_integrations (group_id, base_url, token_sealed, tenant_name, linked_by, last_ok_at)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (group_id) DO UPDATE SET
         base_url = EXCLUDED.base_url, token_sealed = EXCLUDED.token_sealed, tenant_name = EXCLUDED.tenant_name,
         linked_by = EXCLUDED.linked_by, last_ok_at = now(), last_error = NULL, status = 'ACTIVE'`,
      [req.merchant!.groupId, baseUrl, sellar(parsed.data.token), r.tenantName, req.user!.userId],
    )
    // Si con un solo local hay una sola sede, se emparejan solas: el caso de casi todos
    const locales = await query<{ id: string }>('SELECT id FROM merchants WHERE group_id = $1', [req.merchant!.groupId])
    if (locales.length === 1 && r.locations.length === 1) {
      await query(
        `INSERT INTO merchant_location_links (merchant_id, group_id, comandas_location_id, comandas_location_name)
         VALUES ($1, $2, $3, $4) ON CONFLICT (merchant_id) DO NOTHING`,
        [locales[0].id, req.merchant!.groupId, r.locations[0].id, r.locations[0].name],
      )
    }
    res.json({ ok: true, tenantName: r.tenantName, locations: r.locations })
  } catch (err) {
    errorDeComandas(res, err)
  }
})

const enlacesSchema = z.object({
  links: z
    .array(z.object({ merchantId: z.string().uuid(), locationId: z.string().uuid().nullable() }))
    .max(200),
})

/** Emparejar locales con sedes. `locationId: null` quita la comanda automática de ese local. */
router.put('/merchant/:merchantId/group/comandas/links', async (req: Request, res: Response) => {
  if (!soloDueno(req, res)) return
  const parsed = enlacesSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Emparejamiento inválido' })
    return
  }
  const groupId = req.merchant!.groupId
  try {
    const c = await conexionDelGrupo(groupId)
    if (!c) {
      res.status(404).json({ error: 'Comandas no está conectado', code: 'sin_conexion' })
      return
    }
    const { locations } = await sedesDeComandas(c)
    const sedes = new Map(locations.map((l) => [l.id, l.name]))
    const elegidas = parsed.data.links.filter((l) => l.locationId).map((l) => l.locationId!)
    if (elegidas.some((id) => !sedes.has(id))) {
      res.status(404).json({ error: 'Esa sede no existe en Comandas', code: 'sede_invalida' })
      return
    }
    if (new Set(elegidas).size !== elegidas.length) {
      res.status(409).json({ error: 'Dos locales no pueden usar la misma sede', code: 'sede_repetida' })
      return
    }
    const delGrupo = new Set(
      (await query<{ id: string }>('SELECT id FROM merchants WHERE group_id = $1', [groupId])).map((m) => m.id),
    )
    if (parsed.data.links.some((l) => !delGrupo.has(l.merchantId))) {
      res.status(404).json({ error: 'Local no encontrado' })
      return
    }
    await withTransaction(async (client) => {
      for (const l of parsed.data.links) {
        await client.query('DELETE FROM merchant_location_links WHERE merchant_id = $1', [l.merchantId])
      }
      for (const l of parsed.data.links) {
        if (!l.locationId) continue
        await client.query(
          `INSERT INTO merchant_location_links (merchant_id, group_id, comandas_location_id, comandas_location_name)
           VALUES ($1, $2, $3, $4)`,
          [l.merchantId, groupId, l.locationId, sedes.get(l.locationId)],
        )
      }
    })
    res.json({ ok: true })
  } catch (err: any) {
    // La sede ya la usa otro local que no venía en esta petición
    if (err?.code === '23505') {
      res.status(409).json({ error: 'Esa sede ya está emparejada con otro local', code: 'sede_repetida' })
      return
    }
    errorDeComandas(res, err)
  }
})

/**
 * Desconectar. Lo pendiente no se manda: el tablero del panel sigue siendo el
 * camino de esos pedidos.
 */
router.delete('/merchant/:merchantId/group/comandas', async (req: Request, res: Response) => {
  if (!soloDueno(req, res)) return
  try {
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE merchant_order_dispatch SET status = 'SKIPPED', last_error = 'Comandas desconectado'
          WHERE status = 'PENDING' AND merchant_id IN (SELECT id FROM merchants WHERE group_id = $1)`,
        [req.merchant!.groupId],
      )
      // Una pausa que puso la integración se levanta: sin integración no tiene motivo
      await client.query(
        `UPDATE merchants m SET paused_until = NULL
           FROM merchant_location_links l
          WHERE l.merchant_id = m.id AND l.group_id = $1 AND l.auto_paused_at IS NOT NULL AND m.paused_until > now()`,
        [req.merchant!.groupId],
      )
      // La carta se queda con la última copia de cada producto y vuelve a ser editable aquí
      await desvincularCarta(client, req.merchant!.groupId, req.user!.userId)
      await client.query('DELETE FROM group_integrations WHERE group_id = $1', [req.merchant!.groupId])
    })
    res.json({ ok: true })
  } catch (err) {
    console.error('[Comandas] desconectar:', err)
    res.status(500).json({ error: 'No pudimos desconectar Comandas' })
  }
})

// ── Desde el local ──

/** Estado de la comanda de los pedidos recientes del local, para el tablero. */
router.get('/merchant/:merchantId/comandas', async (req: Request, res: Response) => {
  try {
    const enlace = await queryOne<{ comandas_location_name: string | null; auto_paused_at: Date | null }>(
      'SELECT comandas_location_name, auto_paused_at FROM merchant_location_links WHERE merchant_id = $1',
      [req.merchant!.id],
    )
    const filas = await query<any>(
      `SELECT order_id, status, print_status, last_error, attempts, sent_at, printed_at
         FROM merchant_order_dispatch
        WHERE merchant_id = $1 AND kind = 'CREATE' AND created_at > now() - interval '24 hours'
        ORDER BY created_at DESC LIMIT 100`,
      [req.merchant!.id],
    )
    res.json({
      linked: !!enlace,
      locationName: enlace?.comandas_location_name ?? null,
      autoPaused: !!enlace?.auto_paused_at,
      orders: filas.map((f) => ({
        orderId: f.order_id,
        // printed | sending | failed: lo único que la cocina necesita saber
        state:
          f.print_status === 'printed'
            ? 'printed'
            : f.status === 'FAILED' || f.print_status === 'failed'
              ? 'failed'
              : f.status === 'SKIPPED'
                ? 'skipped'
                : 'sending',
        error: f.last_error,
      })),
    })
  } catch (err) {
    console.error('[Comandas] estado del local:', err)
    res.status(500).json({ error: 'No pudimos cargar el estado de las comandas' })
  }
})

/** Reintentar una comanda que no salió. Lo puede hacer quien atiende. */
router.post('/merchant/:merchantId/comandas/:orderId/retry', async (req: Request, res: Response) => {
  try {
    const fila = await queryOne<{ id: string }>(
      `UPDATE merchant_order_dispatch
          SET status = 'PENDING', attempts = 0, next_attempt_at = now(), last_error = NULL,
              print_status = NULL
        WHERE order_id = $1 AND merchant_id = $2 AND kind = 'CREATE' AND status = 'FAILED'
        RETURNING id`,
      [req.params.orderId, req.merchant!.id],
    )
    if (!fila) {
      res.status(409).json({
        error: 'Esa comanda no está fallida. Si no salió por la impresora, reimprímela desde Comandas.',
        code: 'no_reintentable',
      })
      return
    }
    void barrerComandas().catch(() => {})
    res.json({ ok: true })
  } catch (err) {
    console.error('[Comandas] reintentar:', err)
    res.status(500).json({ error: 'No pudimos reintentar la comanda' })
  }
})

// ── La carta: el asistente y la reconciliación ──

/** Qué propone emparejar el asistente. No escribe nada. */
router.get('/merchant/:merchantId/group/comandas/menu/proposal', requireGroupManager, async (req: Request, res: Response) => {
  try {
    res.json(await propuestaDelGrupo(req.merchant!.groupId))
  } catch (err) {
    errorDeComandas(res, err)
  }
})

const decisionesSchema = z.object({
  vincular: z.array(z.object({ itemId: z.string().uuid(), productId: z.string().uuid() })).max(1000).default([]),
  importar: z.array(z.string().uuid()).max(1000).default([]),
  exportar: z.array(z.object({ itemId: z.string().uuid(), category: z.enum(['food', 'drink']) })).max(1000).default([]),
})

/**
 * Aplicar lo que el local decidió en el asistente. Lo dudoso que no eligió no
 * viene: queda sin vincular, que es la opción segura.
 */
router.post('/merchant/:merchantId/group/comandas/menu/apply', requireGroupManager, async (req: Request, res: Response) => {
  const parsed = decisionesSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Decisiones inválidas' })
    return
  }
  try {
    const r = await aplicarAsistente(req.merchant!.groupId, req.user!.userId, parsed.data)
    res.json({ ok: true, ...r })
  } catch (err) {
    errorDeComandas(res, err)
  }
})

/** Sincronizar ahora (lo mismo que hace el barrido cada 15 min). */
router.post('/merchant/:merchantId/group/comandas/menu/reconcile', requireGroupManager, async (req: Request, res: Response) => {
  try {
    res.json({ ok: true, ...(await reconciliarGrupo(req.merchant!.groupId)) })
  } catch (err) {
    errorDeComandas(res, err)
  }
})

// ── La vuelta: lo que pasó en la cocina de Comandas ──

const avisoSchema = z.union([
  z.object({
    event: z.enum(['ready', 'prep', 'printed']),
    external_id: z.string().uuid(),
    prep_minutes: z.number().int().min(1).max(180).nullable().optional(),
  }),
  z.object({
    event: z.literal('product'),
    product_id: z.string().uuid(),
    version: z.number().int().min(0),
  }),
])

/** Ventana de la firma: un aviso más viejo se descarta (no se puede repetir uno capturado). */
const VENTANA_FIRMA_S = 300

/**
 * La firma es HMAC-SHA256 de `timestamp.evento.pedido.minutos` con el SHA-256 del
 * token como clave: Comandas guarda solo ese hash y aquí está el token, así que
 * los dos la conocen sin un secreto más que custodiar.
 */
export function firmaDeComandasValida(
  token: string,
  timestamp: string,
  evento: string,
  pedido: string,
  minutos: number | null | undefined,
  firma: string,
): boolean {
  const ts = Number(timestamp)
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > VENTANA_FIRMA_S) return false
  const clave = createHash('sha256').update(token).digest('hex')
  const esperada = createHmac('sha256', clave)
    .update(`${timestamp}.${evento}.${pedido}.${minutos ?? ''}`)
    .digest('hex')
  const recibida = firma.replace(/^sha256=/, '')
  return recibida.length === esperada.length && timingSafeEqual(Buffer.from(recibida), Buffer.from(esperada))
}

/**
 * Aviso de Comandas: la cocina marcó listo, cambió los minutos o la comanda
 * salió por la impresora. Tiene el mismo efecto que tocarlo en el panel.
 */
router.post('/webhooks/comandas', async (req: Request, res: Response) => {
  const parsed = avisoSchema.safeParse(req.body)
  const timestamp = String(req.header('x-comandas-timestamp') ?? '')
  const firma = String(req.header('x-comandas-signature') ?? '')
  if (!parsed.success || !timestamp || !firma) {
    res.status(400).json({ error: 'Aviso inválido' })
    return
  }
  const a = parsed.data
  try {
    if (a.event === 'product') {
      // El producto puede ser nuevo y no estar aquí todavía: el grupo se reconoce por la firma
      const grupos = await query<{ group_id: string; token_sealed: string }>('SELECT group_id, token_sealed FROM group_integrations')
      const grupo = grupos.find((g) => {
        try {
          return firmaDeComandasValida(abrir(g.token_sealed), timestamp, a.event, a.product_id, a.version, firma)
        } catch {
          return false
        }
      })
      if (!grupo) {
        res.status(401).json({ error: 'Firma inválida' })
        return
      }
      res.json({ ok: true, result: await sincronizarProducto(grupo.group_id, a.product_id) })
      return
    }
    const pedido = await queryOne<{ merchant_id: string; group_id: string }>(
      `SELECT o.merchant_id, l.group_id
         FROM orders o JOIN merchant_location_links l ON l.merchant_id = o.merchant_id
        WHERE o.id = $1 AND o.order_kind = 'MERCHANT'`,
      [a.external_id],
    )
    // Cancelado y borrado, o el local se desemparejó: nada que hacer, y 200 para que no reintente
    if (!pedido) {
      res.json({ ok: true, ignored: 'sin_pedido' })
      return
    }
    const c = await conexionDelGrupo(pedido.group_id)
    if (!c || !firmaDeComandasValida(c.token, timestamp, a.event, a.external_id, a.prep_minutes, firma)) {
      res.status(401).json({ error: 'Firma inválida' })
      return
    }

    if (a.event === 'ready') {
      const r = await marcarListo(pedido.merchant_id, a.external_id, 'comandas')
      res.json({ ok: true, ...(r.ok ? {} : { ignored: r.error }) })
      return
    }
    if (a.event === 'prep') {
      if (!a.prep_minutes) {
        res.status(400).json({ error: 'Faltan los minutos' })
        return
      }
      const fila = await queryOne<{ order_id: string }>(
        `UPDATE merchant_orders
            SET prep_minutes = $3::smallint, ready_eta_at = now() + make_interval(mins => $3::int)
          WHERE order_id = $1 AND merchant_id = $2 AND status = 'PREPARING'
          RETURNING order_id`,
        [a.external_id, pedido.merchant_id, a.prep_minutes],
      )
      res.json({ ok: true, ...(fila ? {} : { ignored: 'mal_estado' }) })
      return
    }
    await query(
      `UPDATE merchant_order_dispatch SET print_status = 'printed', printed_at = COALESCE(printed_at, now())
        WHERE order_id = $1 AND kind = 'CREATE'`,
      [a.external_id],
    )
    res.json({ ok: true })
  } catch (err) {
    console.error('[Comandas] aviso:', err)
    res.status(500).json({ error: 'No pudimos procesar el aviso' })
  }
})

export default router
