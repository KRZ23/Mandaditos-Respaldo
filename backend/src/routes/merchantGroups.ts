import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { query, queryOne, withTransaction } from '../db'
import { requireAuth } from '../middleware/auth'
import { requireMerchantMember, requireGroupManager } from '../middleware/merchant'
import { despachoInmediatoPorRubro, BUSINESS_TIMEZONE } from '../config/merchants'
import { notifyAdmins } from '../services/notifications'
import { getIo } from '../ws/io'

// ============================================================
// MANDADITOS SAC - El grupo: cartas, biblioteca y locales (ciclo 83)
// ============================================================
// Todo comercio es un local de un grupo, aunque sea el único. Estas rutas son
// las del GRUPO y se llaman desde cualquier local suyo (`/merchant/:merchantId/
// group/...`): el panel siempre tiene un local abierto, y así la pertenencia se
// comprueba con el mismo middleware de siempre.
//
// Lo que es del local —cobro, documentos, horario, personal— NO está acá: el
// grupo no conecta cuentas de cobro ajenas. Ver plan/83.

const router = Router()
router.use('/merchant/:merchantId/group', requireAuth, requireMerchantMember)

/** Cada local del grupo recibe el aviso de que su carta cambió. */
async function avisarCartaCambiada(groupId: string): Promise<void> {
  const locales = await query<{ id: string; menu_version: number }>(
    'SELECT id, menu_version FROM merchants WHERE group_id = $1',
    [groupId],
  )
  for (const l of locales) {
    getIo().to(`merchant:${l.id}`).emit('merchant:menu:updated', {
      merchantId: l.id,
      menuVersion: l.menu_version,
      timestamp: new Date().toISOString(),
    })
  }
}

function soloDuenoDelGrupo(req: Request, res: Response): boolean {
  if (req.merchant!.groupRole !== 'GROUP_OWNER') {
    res.status(403).json({ error: 'Solo el dueño del grupo puede hacer esto' })
    return false
  }
  return true
}

/**
 * ¿Algún local quedaría sin carta? Un local sin carta no vende nada y no hay
 * forma de verlo desde la app: sale vacío. Mismo freno que en Comandas.
 */
async function localesSinCarta(
  groupId: string,
  cambio: { listId: string; merchantIds: string[] | null },
): Promise<string[]> {
  const filas = await query<{ name: string }>(
    `SELECT m.name
       FROM merchants m
      WHERE m.group_id = $1
        AND NOT EXISTS (
          SELECT 1 FROM merchant_menu_lists ml
           WHERE ml.merchant_id = m.id AND ml.list_id <> $2
        )
        AND NOT (m.id = ANY(COALESCE($3::uuid[], '{}')))`,
    [groupId, cambio.listId, cambio.merchantIds],
  )
  return filas.map((f) => f.name)
}

// ── El grupo de un vistazo ──

router.get('/merchant/:merchantId/group', async (req: Request, res: Response) => {
  try {
    const g = req.merchant!
    const grupo = await queryOne<{ id: string; name: string }>(
      'SELECT id, name FROM merchant_groups WHERE id = $1',
      [g.groupId],
    )
    // El franquiciado ve su local, no los demás.
    const locales = await query<any>(
      `SELECT m.id, m.name, m.status, m.address, m.is_open,
              COALESCE(array_agg(ml.list_id) FILTER (WHERE ml.list_id IS NOT NULL), '{}') AS list_ids
         FROM merchants m
         LEFT JOIN merchant_menu_lists ml ON ml.merchant_id = m.id
        WHERE m.group_id = $1 AND ($2::boolean OR m.id = $3)
        GROUP BY m.id
        ORDER BY m.name`,
      [g.groupId, g.groupRole !== null, g.id],
    )
    const cartas = await query<any>(
      `SELECT l.id, l.name, l.is_published, l.sort_order, l.logo_file_name,
              (SELECT count(*)::int FROM menu_list_items li WHERE li.list_id = l.id) AS items,
              COALESCE((SELECT array_agg(ml.merchant_id) FROM merchant_menu_lists ml WHERE ml.list_id = l.id), '{}') AS merchant_ids
         FROM menu_lists l
        WHERE l.group_id = $1
        ORDER BY l.sort_order, l.created_at`,
      [g.groupId],
    )
    res.json({
      group: grupo,
      role: g.groupRole,
      locals: locales.map((l) => ({
        id: l.id,
        name: l.name,
        status: l.status,
        address: l.address,
        isOpen: l.is_open,
        listIds: l.list_ids,
      })),
      lists: cartas.map((c) => ({
        id: c.id,
        name: c.name,
        isPublished: c.is_published,
        // Plan 84: la tarjeta de la carta en la app.
        logoFileName: c.logo_file_name,
        sortOrder: c.sort_order,
        itemsCount: c.items,
        merchantIds: c.merchant_ids,
      })),
    })
  } catch (err) {
    console.error('[Grupo] resumen:', err)
    res.status(500).json({ error: 'No pudimos cargar el grupo' })
  }
})

router.put('/merchant/:merchantId/group', async (req: Request, res: Response) => {
  if (!soloDuenoDelGrupo(req, res)) return
  const parsed = z.object({ name: z.string().trim().min(2).max(120) }).safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Nombre inválido' })
    return
  }
  try {
    await query('UPDATE merchant_groups SET name = $2 WHERE id = $1', [req.merchant!.groupId, parsed.data.name])
    res.json({ ok: true })
  } catch (err) {
    console.error('[Grupo] renombrar:', err)
    res.status(500).json({ error: 'No pudimos guardar el nombre' })
  }
})

// ── Cartas ──

const cartaSchema = z.object({
  name: z.string().trim().min(2).max(120),
  isPublished: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
  merchantIds: z.array(z.string().uuid()).max(200).optional(),
  /** Crear a partir de otra: copia sus categorías y productos (sin copiarlos). */
  copyFromListId: z.string().uuid().optional(),
})

router.post('/merchant/:merchantId/group/lists', requireGroupManager, async (req: Request, res: Response) => {
  const parsed = cartaSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos de la carta inválidos' })
    return
  }
  const d = parsed.data
  const groupId = req.merchant!.groupId
  try {
    const id = await withTransaction(async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO menu_lists (group_id, name, is_published, sort_order)
         VALUES ($1, $2, COALESCE($3, true), COALESCE($4, (SELECT COALESCE(max(sort_order), 0) + 1 FROM menu_lists WHERE group_id = $1)))
         RETURNING id`,
        [groupId, d.name, d.isPublished ?? null, d.sortOrder ?? null],
      )
      const listId = rows[0].id
      if (d.copyFromListId) {
        // Las categorías se copian (son de la carta); los productos se
        // REFERENCIAN: la Inca Kola sigue siendo una sola.
        const { rows: origen } = await client.query<{ id: string }>(
          'SELECT id FROM menu_lists WHERE id = $1 AND group_id = $2',
          [d.copyFromListId, groupId],
        )
        if (origen.length === 0) throw new Error('carta_origen')
        await client.query(
          `WITH cats AS (
             INSERT INTO menu_categories (merchant_id, list_id, name, sort_order, is_visible)
             SELECT c.merchant_id, $1, c.name, c.sort_order, c.is_visible
               FROM menu_categories c WHERE c.list_id = $2
             RETURNING id, name
           )
           INSERT INTO menu_list_items (list_id, item_id, category_id, sort_order, price_override)
           SELECT $1, li.item_id, nc.id, li.sort_order, li.price_override
             FROM menu_list_items li
             LEFT JOIN menu_categories oc ON oc.id = li.category_id
             LEFT JOIN cats nc ON nc.name = oc.name
            WHERE li.list_id = $2`,
          [listId, d.copyFromListId],
        )
      }
      for (const merchantId of d.merchantIds ?? []) {
        await client.query(
          'INSERT INTO merchant_menu_lists (merchant_id, list_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [merchantId, listId],
        )
      }
      return listId
    })
    res.status(201).json({ id })
    void avisarCartaCambiada(groupId)
  } catch (err: any) {
    if (err?.code === '23505') {
      res.status(409).json({ error: 'Ya hay una carta con ese nombre', code: 'carta_repetida' })
      return
    }
    if (err?.code === '23514' || err?.message === 'carta_origen') {
      res.status(404).json({ error: 'Local o carta no encontrados' })
      return
    }
    console.error('[Grupo] crear carta:', err)
    res.status(500).json({ error: 'No pudimos crear la carta' })
  }
})

router.put('/merchant/:merchantId/group/lists/:listId', requireGroupManager, async (req: Request, res: Response) => {
  const parsed = cartaSchema.omit({ copyFromListId: true }).partial().safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos de la carta inválidos' })
    return
  }
  const d = parsed.data
  const groupId = req.merchant!.groupId
  const listId = String(req.params.listId)
  try {
    const carta = await queryOne<{ id: string }>('SELECT id FROM menu_lists WHERE id = $1 AND group_id = $2', [listId, groupId])
    if (!carta) {
      res.status(404).json({ error: 'Carta no encontrada' })
      return
    }
    if (d.merchantIds) {
      const sinCarta = await localesSinCarta(groupId, { listId, merchantIds: d.merchantIds })
      if (sinCarta.length > 0) {
        res.status(409).json({
          error: `${sinCarta.join(', ')} se quedaría sin carta. Asígnale otra antes.`,
          code: 'local_sin_carta',
        })
        return
      }
    }
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE menu_lists SET name = COALESCE($2, name), is_published = COALESCE($3, is_published),
                sort_order = COALESCE($4, sort_order)
          WHERE id = $1`,
        [listId, d.name ?? null, d.isPublished ?? null, d.sortOrder ?? null],
      )
      if (d.merchantIds) {
        await client.query(
          'DELETE FROM merchant_menu_lists WHERE list_id = $1 AND NOT (merchant_id = ANY($2::uuid[]))',
          [listId, d.merchantIds],
        )
        for (const merchantId of d.merchantIds) {
          await client.query(
            'INSERT INTO merchant_menu_lists (merchant_id, list_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
            [merchantId, listId],
          )
        }
      }
    })
    res.json({ ok: true })
    void avisarCartaCambiada(groupId)
  } catch (err: any) {
    if (err?.code === '23505') {
      res.status(409).json({ error: 'Ya hay una carta con ese nombre', code: 'carta_repetida' })
      return
    }
    if (err?.code === '23514') {
      res.status(404).json({ error: 'Local no encontrado' })
      return
    }
    console.error('[Grupo] editar carta:', err)
    res.status(500).json({ error: 'No pudimos guardar la carta' })
  }
})

/** Borrar una carta no borra productos: siguen en la biblioteca y en las otras. */
router.delete('/merchant/:merchantId/group/lists/:listId', requireGroupManager, async (req: Request, res: Response) => {
  const groupId = req.merchant!.groupId
  const listId = String(req.params.listId)
  try {
    const carta = await queryOne<{ id: string }>('SELECT id FROM menu_lists WHERE id = $1 AND group_id = $2', [listId, groupId])
    if (!carta) {
      res.status(404).json({ error: 'Carta no encontrada' })
      return
    }
    const sinCarta = await localesSinCarta(groupId, { listId, merchantIds: null })
    if (sinCarta.length > 0) {
      res.status(409).json({
        error: `${sinCarta.join(', ')} se quedaría sin carta. Asígnale otra antes.`,
        code: 'local_sin_carta',
      })
      return
    }
    await query('DELETE FROM menu_lists WHERE id = $1', [listId])
    res.json({ ok: true })
    void avisarCartaCambiada(groupId)
  } catch (err) {
    console.error('[Grupo] borrar carta:', err)
    res.status(500).json({ error: 'No pudimos borrar la carta' })
  }
})

// ── Biblioteca ──

/** Todos los productos del grupo y en qué cartas están. */
router.get('/merchant/:merchantId/group/library', requireGroupManager, async (req: Request, res: Response) => {
  try {
    const groupId = req.merchant!.groupId
    const [items, enCartas, categorias] = await Promise.all([
      query<any>(
        `SELECT i.id, i.name, i.price, i.photo_url, i.price_locked, i.plu, i.is_available,
                i.owner_merchant_id, m.name AS owner_name
           FROM menu_items i
           LEFT JOIN merchants m ON m.id = i.owner_merchant_id
          WHERE i.group_id = $1
          ORDER BY i.name`,
        [groupId],
      ),
      query<any>(
        `SELECT li.item_id, li.list_id, li.category_id, li.sort_order, li.price_override
           FROM menu_list_items li JOIN menu_lists l ON l.id = li.list_id
          WHERE l.group_id = $1`,
        [groupId],
      ),
      query<any>(
        `SELECT c.id, c.name, c.list_id, c.sort_order
           FROM menu_categories c JOIN menu_lists l ON l.id = c.list_id
          WHERE l.group_id = $1
          ORDER BY c.sort_order, c.name`,
        [groupId],
      ),
    ])
    res.json({
      items: items.map((i) => ({
        id: i.id,
        name: i.name,
        price: Number(i.price),
        photoUrl: i.photo_url,
        priceLocked: i.price_locked,
        plu: i.plu,
        isActive: i.is_available,
        ownerMerchantId: i.owner_merchant_id,
        ownerName: i.owner_name,
        lists: enCartas
          .filter((e) => e.item_id === i.id)
          .map((e) => ({
            listId: e.list_id,
            categoryId: e.category_id,
            sortOrder: e.sort_order,
            priceOverride: e.price_override === null ? null : Number(e.price_override),
          })),
      })),
      categories: categorias.map((c) => ({ id: c.id, name: c.name, listId: c.list_id, sortOrder: c.sort_order })),
    })
  } catch (err) {
    console.error('[Grupo] biblioteca:', err)
    res.status(500).json({ error: 'No pudimos cargar los productos del grupo' })
  }
})

const lineaCartaSchema = z.object({
  itemId: z.string().uuid(),
  categoryId: z.string().uuid().nullable().optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
  priceOverride: z.number().positive().max(9999).nullable().optional(),
})

/**
 * Qué productos lleva una carta. Se reemplaza el conjunto entero: elegir de
 * una lista con casillas es eso, y hacerlo con altas y bajas sueltas deja la
 * carta a medias si algo falla en el camino.
 */
router.put('/merchant/:merchantId/group/lists/:listId/items', requireGroupManager, async (req: Request, res: Response) => {
  const parsed = z.object({ items: z.array(lineaCartaSchema).max(1000) }).safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Productos inválidos' })
    return
  }
  const groupId = req.merchant!.groupId
  const listId = String(req.params.listId)
  try {
    const carta = await queryOne<{ id: string }>('SELECT id FROM menu_lists WHERE id = $1 AND group_id = $2', [listId, groupId])
    if (!carta) {
      res.status(404).json({ error: 'Carta no encontrada' })
      return
    }
    const ids = parsed.data.items.map((l) => l.itemId)
    await withTransaction(async (client) => {
      await client.query('DELETE FROM menu_list_items WHERE list_id = $1 AND NOT (item_id = ANY($2::uuid[]))', [listId, ids])
      for (const l of parsed.data.items) {
        await client.query(
          `INSERT INTO menu_list_items (list_id, item_id, category_id, sort_order, price_override)
           VALUES ($1, $2, $3, COALESCE($4, 0), $5)
           ON CONFLICT (list_id, item_id) DO UPDATE SET
             category_id = EXCLUDED.category_id,
             sort_order = COALESCE($4, menu_list_items.sort_order),
             price_override = EXCLUDED.price_override`,
          [listId, l.itemId, l.categoryId ?? null, l.sortOrder ?? null, l.priceOverride ?? null],
        )
      }
    })
    res.json({ ok: true, count: ids.length })
    void avisarCartaCambiada(groupId)
  } catch (err: any) {
    // El trigger de la 79 rechaza productos o categorías de otro grupo.
    if (err?.code === '23514') {
      res.status(404).json({ error: 'Producto o categoría no encontrados' })
      return
    }
    console.error('[Grupo] productos de la carta:', err)
    res.status(500).json({ error: 'No pudimos guardar los productos de la carta' })
  }
})

// ── Locales ──

const localSchema = z.object({
  name: z.string().trim().min(2).max(120),
  address: z.string().trim().min(5).max(200),
  phone: z.string().trim().min(8).max(20).optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  listIds: z.array(z.string().uuid()).min(1).max(20),
})

/**
 * Abrir otro local del grupo.
 *
 * Nace en PENDING_REVIEW como cualquier comercio: el admin le revisa licencia y
 * carné sanitario de ESE local, y no aparece en la app hasta que conecte SU
 * cuenta de cobro. Lo único que hereda es la carta, y el horario del local
 * desde el que se abre como punto de partida.
 */
router.post('/merchant/:merchantId/group/locals', async (req: Request, res: Response) => {
  if (!soloDuenoDelGrupo(req, res)) return
  const parsed = localSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Datos del local inválidos' })
    return
  }
  const d = parsed.data
  const groupId = req.merchant!.groupId
  try {
    const origen = await queryOne<any>(
      `SELECT kind, default_prep_minutes, close_margin_minutes, delivery_radius_km
         FROM merchants WHERE id = $1`,
      [req.merchant!.id],
    )
    const id = await withTransaction(async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO merchants (group_id, name, kind, address, phone, lat, lng, status,
                                default_prep_minutes, close_margin_minutes, delivery_radius_km, immediate_dispatch)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDING_REVIEW',$8,$9,$10,$11) RETURNING id`,
        [
          groupId,
          d.name,
          origen.kind,
          d.address,
          d.phone ?? null,
          d.lat,
          d.lng,
          origen.default_prep_minutes,
          origen.close_margin_minutes,
          origen.delivery_radius_km,
          despachoInmediatoPorRubro(origen.kind),
        ],
      )
      const nuevo = rows[0].id
      for (const listId of d.listIds) {
        await client.query('INSERT INTO merchant_menu_lists (merchant_id, list_id) VALUES ($1, $2)', [nuevo, listId])
      }
      await client.query(
        `INSERT INTO merchant_hours (merchant_id, weekday, opens_at, closes_at)
         SELECT $1, weekday, opens_at, closes_at FROM merchant_hours WHERE merchant_id = $2`,
        [nuevo, req.merchant!.id],
      )
      // Quien lo abre es su dueño hasta que lo pase a otra persona.
      await client.query(
        `INSERT INTO merchant_users (merchant_id, user_id, merchant_role, is_on_call) VALUES ($1, $2, 'OWNER', true)`,
        [nuevo, req.user!.userId],
      )
      return nuevo
    })
    void notifyAdmins('Local nuevo por revisar', `${d.name} (grupo) espera revisión de documentos.`, {
      type: 'merchant_pending',
      merchantId: id,
    }).catch(() => {})
    res.status(201).json({ id, status: 'PENDING_REVIEW' })
  } catch (err: any) {
    if (err?.code === '23514') {
      res.status(404).json({ error: 'Carta no encontrada' })
      return
    }
    console.error('[Grupo] abrir local:', err)
    res.status(500).json({ error: 'No pudimos abrir el local' })
  }
})

// ── Equipo del grupo ──

router.get('/merchant/:merchantId/group/users', async (req: Request, res: Response) => {
  if (!soloDuenoDelGrupo(req, res)) return
  try {
    const filas = await query<any>(
      `SELECT u.id, u.email, u.first_name, u.last_name, gu.group_role
         FROM group_users gu JOIN users u ON u.id = gu.user_id
        WHERE gu.group_id = $1
        ORDER BY gu.group_role, u.first_name`,
      [req.merchant!.groupId],
    )
    res.json({
      users: filas.map((f) => ({
        id: f.id,
        email: f.email,
        name: `${f.first_name} ${f.last_name}`.trim(),
        role: f.group_role,
      })),
    })
  } catch (err) {
    console.error('[Grupo] equipo:', err)
    res.status(500).json({ error: 'No pudimos cargar el equipo del grupo' })
  }
})

/** Sumar a alguien que ya tiene cuenta. No se crean cuentas desde acá. */
router.post('/merchant/:merchantId/group/users', async (req: Request, res: Response) => {
  if (!soloDuenoDelGrupo(req, res)) return
  const parsed = z
    .object({ email: z.string().email().trim().toLowerCase(), role: z.enum(['GROUP_OWNER', 'GROUP_MANAGER']) })
    .safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Correo o papel inválidos' })
    return
  }
  try {
    const u = await queryOne<{ id: string }>(
      `SELECT id FROM users WHERE lower(email) = $1 AND deleted_at IS NULL AND role IN ('MERCHANT','CLIENT')`,
      [parsed.data.email],
    )
    if (!u) {
      res.status(404).json({ error: 'No hay una cuenta con ese correo', code: 'sin_cuenta' })
      return
    }
    await query(
      `INSERT INTO group_users (group_id, user_id, group_role) VALUES ($1, $2, $3)
       ON CONFLICT (group_id, user_id) DO UPDATE SET group_role = EXCLUDED.group_role`,
      [req.merchant!.groupId, u.id, parsed.data.role],
    )
    res.status(201).json({ ok: true })
  } catch (err) {
    console.error('[Grupo] sumar al equipo:', err)
    res.status(500).json({ error: 'No pudimos sumarlo al grupo' })
  }
})

router.delete('/merchant/:merchantId/group/users/:userId', async (req: Request, res: Response) => {
  if (!soloDuenoDelGrupo(req, res)) return
  const userId = String(req.params.userId)
  try {
    // El grupo no se queda sin dueño.
    const duenos = await queryOne<{ n: number; es: boolean }>(
      `SELECT count(*) FILTER (WHERE group_role = 'GROUP_OWNER')::int AS n,
              bool_or(user_id = $2 AND group_role = 'GROUP_OWNER') AS es
         FROM group_users WHERE group_id = $1`,
      [req.merchant!.groupId, userId],
    )
    if (duenos?.es && duenos.n <= 1) {
      res.status(409).json({ error: 'El grupo necesita al menos un dueño', code: 'ultimo_dueno' })
      return
    }
    await query('DELETE FROM group_users WHERE group_id = $1 AND user_id = $2', [req.merchant!.groupId, userId])
    res.json({ ok: true })
  } catch (err) {
    console.error('[Grupo] quitar del equipo:', err)
    res.status(500).json({ error: 'No pudimos quitarlo del grupo' })
  }
})

// ── Ventas consolidadas ──

const rangoSchema = z.object({
  desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
})

/**
 * Las ventas del grupo, por local y por carta. Mismas reglas que
 * `/merchant/:id/sales`: se cuenta por `paid_at`, lo pendiente aparte.
 */
router.get('/merchant/:merchantId/group/sales', requireGroupManager, async (req: Request, res: Response) => {
  const parsed = rangoSchema.safeParse(req.query)
  if (!parsed.success) {
    res.status(400).json({ error: 'Las fechas van en formato AAAA-MM-DD' })
    return
  }
  try {
    const filas = await query<any>(
      `WITH rango AS (
         SELECT COALESCE($2::date, (now() AT TIME ZONE $4)::date - 29) AS desde,
                COALESCE($3::date, (now() AT TIME ZONE $4)::date)      AS hasta
       )
       SELECT m.id AS merchant_id, m.name AS merchant_name,
              l.id AS list_id, l.name AS list_name,
              count(*) FILTER (WHERE mc.status = 'PAID')::int AS pedidos,
              COALESCE(sum(mc.charged_amount) FILTER (WHERE mc.status = 'PAID'), 0)::float8 AS ventas,
              COALESCE(sum(mc.discount_amount) FILTER (WHERE mc.status = 'PAID'), 0)::float8 AS descuentos,
              count(*) FILTER (WHERE mc.status = 'PENDING')::int AS pendientes
         FROM merchant_charges mc
         JOIN merchant_orders mo ON mo.order_id = mc.order_id
         JOIN merchants m ON m.id = mo.merchant_id
         LEFT JOIN orders o ON o.id = mc.order_id
         LEFT JOIN menu_lists l ON l.id = o.menu_list_id
        CROSS JOIN rango r
        WHERE m.group_id = $1
          AND mc.status IN ('PAID','PENDING')
          AND (COALESCE(mc.paid_at, mc.created_at) AT TIME ZONE $4)::date BETWEEN r.desde AND r.hasta
        GROUP BY m.id, m.name, l.id, l.name`,
      [req.merchant!.groupId, parsed.data.desde ?? null, parsed.data.hasta ?? null, BUSINESS_TIMEZONE],
    )

    const agrupar = (clave: (f: any) => string | null, nombre: (f: any) => string) => {
      const mapa = new Map<string, { id: string | null; name: string; pedidos: number; ventas: number; descuentos: number; pendientes: number }>()
      for (const f of filas) {
        const k = clave(f) ?? '∅'
        const a = mapa.get(k) ?? { id: clave(f), name: nombre(f), pedidos: 0, ventas: 0, descuentos: 0, pendientes: 0 }
        a.pedidos += f.pedidos
        a.ventas = Number((a.ventas + f.ventas).toFixed(2))
        a.descuentos = Number((a.descuentos + f.descuentos).toFixed(2))
        a.pendientes += f.pendientes
        mapa.set(k, a)
      }
      return [...mapa.values()]
        .map((a) => ({ ...a, ticketPromedio: a.pedidos > 0 ? Number((a.ventas / a.pedidos).toFixed(2)) : 0 }))
        .sort((x, y) => y.ventas - x.ventas)
    }

    const porLocal = agrupar((f) => f.merchant_id, (f) => f.merchant_name)
    const pedidos = porLocal.reduce((s, l) => s + l.pedidos, 0)
    const ventas = Number(porLocal.reduce((s, l) => s + l.ventas, 0).toFixed(2))
    res.json({
      timezone: BUSINESS_TIMEZONE,
      total: {
        pedidos,
        ventas,
        descuentos: Number(porLocal.reduce((s, l) => s + l.descuentos, 0).toFixed(2)),
        pendientes: porLocal.reduce((s, l) => s + l.pendientes, 0),
        ticketPromedio: pedidos > 0 ? Number((ventas / pedidos).toFixed(2)) : 0,
      },
      porLocal,
      // Los pedidos de antes del ciclo 83, o de un local con varias cartas
      // pedidos desde la app vieja, no tienen carta: salen como "Sin carta".
      porCarta: agrupar((f) => f.list_id, (f) => f.list_name ?? 'Sin carta'),
    })
  } catch (err) {
    console.error('[Grupo] ventas:', err)
    res.status(500).json({ error: 'No pudimos cargar las ventas del grupo' })
  }
})

export default router
