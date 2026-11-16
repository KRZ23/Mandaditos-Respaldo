import { Router, Request, Response } from 'express'
import { z } from 'zod'
import type { PoolClient } from 'pg'
import { query, queryOne, withTransaction } from '../db'
import { requireAuth } from '../middleware/auth'
import { requireMerchantMember, puedeEditarBiblioteca } from '../middleware/merchant'
import { cartaDelLocal, cartaPublicadaDelLocal, cartasDelLocal, localUnicoDelProducto } from '../services/catalogo'
import { comprobarDisponibilidad } from '../services/merchantAvailability'
import { promosVigentes, aplicarPromo, vendibleAhora } from '../services/menuPricing'
import { BUSINESS_TIMEZONE } from '../config/merchants'
import { getIo } from '../ws/io'
import { borrarImagenDeUrl } from './merchantImages'
import { configTarifa } from '../config/gatewayFee'
import { avisarPromoNueva } from '../services/promoAvisos'

const router = Router()

/** Notifica al panel web que la carta cambió. Fire-and-forget. */
function emitMenuUpdated(merchantId: string): void {
  queryOne<{ menu_version: number }>(
    'SELECT menu_version FROM merchants WHERE id = $1',
    [merchantId],
  )
    .then((m) => {
      if (m) {
        getIo().to(`merchant:${merchantId}`).emit('merchant:menu:updated', {
          merchantId,
          menuVersion: m.menu_version,
          timestamp: new Date().toISOString(),
        })
      }
    })
    .catch(() => {})
}

// ============================================================
// MANDADITOS SAC - La carta (ciclo 44)
// ============================================================
// La escribe el panel web, la lee el móvil. Dos vistas del mismo dato y no son
// intercambiables:
//
//   · El COMERCIO ve todo: lo agotado, lo oculto, el stock, los precios de lista.
//   · El CLIENTE ve lo que puede pedir ahora, con el precio que va a pagar.
//
// Mezclarlas —"devuelvo todo y que el móvil filtre"— pondría en manos del
// cliente decidir qué se puede vender, incluida la franja horaria del alcohol.

// ============================================================
// CARTA PÚBLICA — lo que ve el cliente
// ============================================================

/**
 * La carta de un comercio, lista para pintar.
 *
 * Devuelve `menuVersion` porque el carrito tiene que guardarla: es lo que el
 * checkout compara para detectar que el precio cambió mientras el cliente
 * decidía, y responder 409 con el diff en vez de cobrar lo que no vio.
 */
router.get('/merchants/:id/menu', requireAuth, async (req: Request, res: Response) => {
  try {
    const m = await queryOne<{ id: string; menu_version: number; status: string; payment_mode: string }>(
      'SELECT id, menu_version, status, payment_mode FROM merchants WHERE id = $1',
      [req.params.id],
    )
    if (!m || m.status !== 'ACTIVE') {
      res.status(404).json({ error: 'Comercio no encontrado' })
      return
    }
    // Plan 84: la app nueva pide UNA carta del local. Sin `listId`, como siempre.
    const listIdParam = typeof req.query.listId === 'string' ? req.query.listId : null
    let carta: { id: string; name: string; logo_file_name: string | null } | null = null
    if (listIdParam !== null) {
      carta = /^[0-9a-f-]{36}$/i.test(listIdParam) ? await cartaPublicadaDelLocal(m.id, listIdParam) : null
      if (!carta) {
        res.status(404).json({ code: 'carta_no_disponible', error: 'Este local no tiene esa carta' })
        return
      }
    }

    const [cartas, categorias, items, promos, disponibilidad, ahora] = await Promise.all([
      cartasDelLocal(m.id),
      // Ciclo 83: las categorías son de las cartas que vende el local.
      query<{ id: string; name: string; list_id: string }>(
        `SELECT c.id, c.name, c.list_id
           FROM menu_categories c
           JOIN merchant_menu_lists ml ON ml.list_id = c.list_id AND ml.merchant_id = $1
           JOIN menu_lists l ON l.id = c.list_id
          WHERE c.is_visible = true
            AND ($2::uuid IS NULL OR c.list_id = $2)
          ORDER BY l.sort_order, l.created_at, c.sort_order, c.name`,
        [m.id, carta?.id ?? null],
      ),
      // Con carta: la carta más lo exclusivo del local, que no está en ninguna
      // y el checkout acepta con cualquiera de sus cartas.
      carta
        ? Promise.all([cartaDelLocal(m.id, { listId: carta.id }), cartaDelLocal(m.id)]).then(([deLaCarta, todo]) => [
            ...deLaCarta,
            ...todo.filter((i) => i.list_id === null && i.owner_merchant_id === m.id),
          ])
        : cartaDelLocal(m.id),
      promosVigentes(m.id, req.user!.userId),
      comprobarDisponibilidad(m.id),
      queryOne<{ hora: string }>(
        `SELECT to_char(now() AT TIME ZONE $1, 'HH24:MI:SS') AS hora`,
        [BUSINESS_TIMEZONE],
      ),
    ])

    const horaLocal = ahora?.hora ?? '00:00:00'
    const conOpciones = new Set(
      (
        await query<{ item_id: string }>(
          'SELECT DISTINCT item_id FROM menu_option_groups WHERE item_id = ANY($1)',
          [items.map((i) => i.item_id)],
        )
      ).map((f) => f.item_id),
    )

    const productos = items
      // Lo agotado y lo fuera de su franja no se lista: si se enviara "para que
      // el móvil lo pinte en gris", una app modificada podría pedirlo igual.
      .filter((i) =>
        vendibleAhora(i.is_available, i.stock, i.sale_starts_at, i.sale_ends_at, horaLocal),
      )
      .map((i) => {
        const precio = aplicarPromo(Number(i.price), i.category_id, i.item_id, promos)
        return {
          id: i.item_id,
          categoryId: i.category_id,
          name: i.name,
          description: i.description,
          photoUrl: i.photo_url,
          listPrice: precio.listPrice,
          price: precio.unitPrice,
          promo: precio.promo ?? null,
          // El cliente tiene que saberlo ANTES de pagar: si nadie mayor de edad
          // recibe, no se entrega y el repartidor dispone del producto.
          requiresAgeCheck: i.requires_age_check,
          hasOptions: conOpciones.has(i.item_id),
        }
      })

    // Con varias cartas, una categoría puede quedar vacía porque sus productos
    // ya salieron en la primera carta que los lleva: no se manda una cabecera
    // sin nada debajo. Con una sola carta, como siempre.
    const visibles =
      cartas.length > 1 && !carta
        ? categorias.filter((c) => productos.some((p) => p.categoryId === c.id))
        : categorias

    res.json({
      merchantId: m.id,
      menuVersion: m.menu_version,
      ...(carta ? { listId: carta.id, listName: carta.name, listLogoFileName: carta.logo_file_name } : {}),
      available: disponibilidad,
      // 2026-11-15: para mostrar los precios con la comisión incluida.
      serviceFee: configTarifa(m.payment_mode),
      // Las de PEDIDO no cuelgan de ningún producto: son las del carrusel.
      orderPromos: promos
        .filter((p) => p.scope === 'PEDIDO')
        .map((p) => ({
          id: p.id,
          name: p.name,
          conditionsText: p.conditionsText,
          minOrder: p.minOrder,
          endsAt: p.endsAt,
          bannerUrl: p.bannerUrl,
        })),
      // 2026-11-15: todas las vigentes, de cualquier alcance, para el
      // carrusel de la ficha del comercio. `orderPromos` se queda por las
      // builds que ya lo leen.
      promotions: promos.map((p) => ({
        id: p.id,
        name: p.name,
        scope: p.scope,
        targetId: p.targetId,
        redemptionMode: p.redemptionMode, maxPerOrder: p.maxPerOrder, maxPerCustomer: p.maxPerCustomer,
        remainingTotal: p.remainingTotal, remainingCustomer: p.remainingCustomer,
        conditionsText: p.conditionsText,
        minOrder: p.minOrder,
        endsAt: p.endsAt,
        bannerUrl: p.bannerUrl,
      })),
      categories: visibles.map((c) => ({
        id: c.id,
        name: c.name,
        items: productos.filter((p) => p.categoryId === c.id),
      })),
      // Un producto sin categoría no puede desaparecer de la carta por un
      // descuido al organizarla.
      uncategorized: productos.filter((p) => p.categoryId === null),
    })
  } catch (err) {
    console.error('[Menu] carta pública:', err)
    res.status(500).json({ error: 'No pudimos cargar la carta' })
  }
})

/**
 * Las opciones de un producto. Se piden al abrirlo, no con la carta entera.
 *
 * Ciclo 83: lo agotado y el recargo pueden ser del local. `?merchantId=` lo
 * dice; la app publicada no lo manda, y entonces se usa el único local del
 * grupo (todos los de hoy). El checkout revalida igual contra el local real.
 */
router.get('/menu-items/:id/options', requireAuth, async (req: Request, res: Response) => {
  try {
    const itemId = String(req.params.id)
    const local =
      typeof req.query.merchantId === 'string' && /^[0-9a-f-]{36}$/i.test(req.query.merchantId)
        ? req.query.merchantId
        : await localUnicoDelProducto(itemId)
    const grupos = await query<any>(
      `SELECT g.id, g.name, g.min_select, g.max_select, g.sort_order
         FROM menu_option_groups g
         JOIN menu_items i ON i.id = g.item_id
        WHERE g.item_id = $1
          AND EXISTS (SELECT 1 FROM merchants m WHERE m.group_id = i.group_id AND m.status = 'ACTIVE')
        ORDER BY g.sort_order, g.name`,
      [itemId],
    )
    if (grupos.length === 0) {
      res.json({ groups: [] })
      return
    }
    const opciones = await query<any>(
      `SELECT o.id, o.group_id, o.name, COALESCE(lo.price_delta, o.price_delta) AS price_delta, o.sort_order
         FROM menu_options o
         LEFT JOIN menu_option_local_overrides lo ON lo.option_id = o.id AND lo.merchant_id = $2
        WHERE o.group_id = ANY($1) AND o.is_available = true AND NOT COALESCE(lo.sold_out, false)
        ORDER BY o.sort_order, o.name`,
      [grupos.map((g) => g.id), local],
    )
    res.json({
      groups: grupos.map((g) => ({
        id: g.id,
        name: g.name,
        minSelect: g.min_select,
        maxSelect: g.max_select,
        options: opciones
          .filter((o) => o.group_id === g.id)
          .map((o) => ({ id: o.id, name: o.name, priceDelta: Number(o.price_delta) })),
      })),
    })
  } catch (err) {
    console.error('[Menu] opciones:', err)
    res.status(500).json({ error: 'No pudimos cargar las opciones' })
  }
})

// ============================================================
// PANEL — lo que escribe el comercio
// ============================================================
// Ciclo 83: el producto es del GRUPO y la carta también. Lo que el panel ve
// desde un local es la carta de ese local; lo que puede tocar depende de quién
// es:
//
//   · Quien edita la biblioteca (el grupo, o cualquiera del local mientras el
//     grupo tenga uno solo): todo, como siempre.
//   · El franquiciado: sus exclusivos enteros, y sobre los del grupo solo lo
//     del local — precio (si no está bloqueado), oculto, agotado, stock.
router.use('/merchant/:merchantId', requireAuth, requireMerchantMember)

/** No es de su grupo, o no es suyo para editarlo entero. */
async function productoDelGrupo(
  req: Request,
  itemId: string,
): Promise<{ id: string; owner_merchant_id: string | null; price_locked: boolean; comandas_product_id: string | null } | null> {
  return queryOne(
    'SELECT id, owner_merchant_id, price_locked, comandas_product_id FROM menu_items WHERE id = $1 AND group_id = $2',
    [itemId, req.merchant!.groupId],
  )
}

/**
 * Ciclo 82: con la carta vinculada a Comandas, nombre, precio base y PLU se
 * editan allá, y en un local emparejado con una sede también si se vende y si
 * está agotado. Se responde 409 en vez de ignorarlo en silencio.
 */
function editadoEnComandas(res: Response, que: string): void {
  res.status(409).json({ error: `${que} se edita en Comandas`, code: 'se_edita_en_comandas' })
}

async function localEmparejado(merchantId: string): Promise<boolean> {
  return !!(await queryOne('SELECT 1 FROM merchant_location_links WHERE merchant_id = $1', [merchantId]))
}

function editableEntero(req: Request, item: { owner_merchant_id: string | null }): boolean {
  return puedeEditarBiblioteca(req) || item.owner_merchant_id === req.merchant!.id
}

function sinPermisoDeGrupo(res: Response): void {
  res.status(403).json({
    error: 'Este producto es del grupo. Desde tu local puedes cambiar su precio (si no está bloqueado), ocultarlo o marcarlo agotado.',
    code: 'producto_del_grupo',
  })
}

/**
 * La carta completa para el panel: incluye lo agotado y lo oculto.
 *
 * Sin esto el comercio no podría volver a encender un producto que apagó, que
 * es la mitad del uso del botón "se acabó".
 */
router.get('/merchant/:merchantId/menu', async (req: Request, res: Response) => {
  try {
    const [cartas, categorias, items] = await Promise.all([
      cartasDelLocal(req.merchant!.id),
      query<any>(
        `SELECT c.id, c.name, c.sort_order, c.is_visible, c.list_id
           FROM menu_categories c
           JOIN merchant_menu_lists ml ON ml.list_id = c.list_id AND ml.merchant_id = $1
           JOIN menu_lists l ON l.id = c.list_id
          ORDER BY l.sort_order, l.created_at, c.sort_order, c.name`,
        [req.merchant!.id],
      ),
      cartaDelLocal(req.merchant!.id, { incluirOcultos: true }),
    ])
    const extra = await query<{ id: string; plu: string | null; grupos: number; comandas_product_id: string | null; delivery_price: string | null; precio_base: string }>(
      `SELECT i.id, i.plu, (SELECT count(*)::int FROM menu_option_groups g WHERE g.item_id = i.id) AS grupos,
              i.comandas_product_id, i.delivery_price::text, i.price::text AS precio_base
         FROM menu_items i WHERE i.id = ANY($1)`,
      [items.map((i) => i.item_id)],
    )
    const extraPorId = new Map(extra.map((e) => [e.id, e]))
    const biblioteca = puedeEditarBiblioteca(req)

    res.json({
      lists: cartas,
      permissions: {
        library: biblioteca,
        groupRole: req.merchant!.groupRole,
        // Agotado y oculto los manda Comandas en un local emparejado con una sede
        comandasLocal: await localEmparejado(req.merchant!.id),
      },
      categories: categorias.map((c) => ({
        id: c.id,
        name: c.name,
        sortOrder: c.sort_order,
        isVisible: c.is_visible,
        listId: c.list_id,
      })),
      items: items.map((i) => ({
        id: i.item_id,
        categoryId: i.category_id,
        listId: i.list_id,
        name: i.name,
        description: i.description,
        // El precio que paga el cliente en ESTE local; `basePrice` es el del
        // grupo y `localPrice` la excepción del local, si la hay.
        price: Number(i.price),
        basePrice: Number(i.base_price),
        localPrice: i.local_price === null ? null : Number(i.local_price),
        priceLocked: i.price_locked,
        photoUrl: i.photo_url,
        isAvailable: i.is_available,
        isHidden: i.is_hidden,
        stock: i.stock,
        prepMinutesOverride: i.prep_minutes_override,
        requiresAgeCheck: i.requires_age_check,
        saleStartsAt: i.sale_starts_at?.slice(0, 5) ?? null,
        saleEndsAt: i.sale_ends_at?.slice(0, 5) ?? null,
        sortOrder: i.sort_order,
        optionGroups: extraPorId.get(i.item_id)?.grupos ?? 0,
        plu: extraPorId.get(i.item_id)?.plu ?? null,
        // Ciclo 82: vinculado a Comandas, con su precio de allá y el de delivery de aquí
        linked: !!extraPorId.get(i.item_id)?.comandas_product_id,
        comandasPrice: extraPorId.get(i.item_id)?.comandas_product_id ? Number(extraPorId.get(i.item_id)!.precio_base) : null,
        deliveryPrice: extraPorId.get(i.item_id)?.delivery_price ? Number(extraPorId.get(i.item_id)!.delivery_price) : null,
        isExclusive: i.owner_merchant_id !== null,
        editable: biblioteca || i.owner_merchant_id === req.merchant!.id,
      })),
    })
  } catch (err) {
    console.error('[Menu] carta del panel:', err)
    res.status(500).json({ error: 'No pudimos cargar la carta' })
  }
})

// ── Categorías ──
// Son de la carta. Las edita quien edita la biblioteca, y solo las de cartas
// que vende el local desde el que se mira.

const categoriaSchema = z.object({
  name: z.string().trim().min(2).max(80),
  sortOrder: z.number().int().min(0).max(999).optional(),
  isVisible: z.boolean().optional(),
  listId: z.string().uuid().optional(),
})

/** La carta a la que va algo nuevo: la pedida, o la única que vende el local. */
async function cartaDestino(req: Request, listId?: string | null): Promise<string | null> {
  const cartas = await cartasDelLocal(req.merchant!.id)
  if (listId) return cartas.some((c) => c.id === listId) ? listId : null
  return cartas.length === 1 ? cartas[0].id : null
}

router.post('/merchant/:merchantId/categories', async (req: Request, res: Response) => {
  const parsed = categoriaSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Nombre de categoría inválido' })
    return
  }
  if (!puedeEditarBiblioteca(req)) {
    res.status(403).json({ error: 'Las categorías son de la carta del grupo', code: 'carta_del_grupo' })
    return
  }
  try {
    const listId = await cartaDestino(req, parsed.data.listId)
    if (!listId) {
      res.status(400).json({ error: 'Elige en qué carta va la categoría', code: 'elige_carta' })
      return
    }
    const fila = await queryOne<{ id: string }>(
      `INSERT INTO menu_categories (merchant_id, list_id, name, sort_order, is_visible)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [
        req.merchant!.id,
        listId,
        parsed.data.name,
        parsed.data.sortOrder ?? 0,
        parsed.data.isVisible ?? true,
      ],
    )
    res.status(201).json({ id: fila!.id })
    emitMenuUpdated(req.merchant!.id)
  } catch (err) {
    console.error('[Menu] crear categoría:', err)
    res.status(500).json({ error: 'No pudimos crear la categoría' })
  }
})

router.put('/merchant/:merchantId/categories/:categoryId', async (req: Request, res: Response) => {
  const parsed = categoriaSchema.omit({ listId: true }).partial().safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos inválidos' })
    return
  }
  if (!puedeEditarBiblioteca(req)) {
    res.status(403).json({ error: 'Las categorías son de la carta del grupo', code: 'carta_del_grupo' })
    return
  }
  try {
    // La categoría tiene que ser de una carta que vende ESTE local: sin el
    // join, quien pertenece a un comercio editaría la de otro pasando su id.
    const fila = await queryOne<{ id: string }>(
      `UPDATE menu_categories c
          SET name = COALESCE($3, name),
              sort_order = COALESCE($4, sort_order),
              is_visible = COALESCE($5, is_visible)
         FROM merchant_menu_lists ml
        WHERE c.id = $1 AND ml.list_id = c.list_id AND ml.merchant_id = $2
        RETURNING c.id`,
      [
        req.params.categoryId,
        req.merchant!.id,
        parsed.data.name ?? null,
        parsed.data.sortOrder ?? null,
        parsed.data.isVisible ?? null,
      ],
    )
    if (!fila) {
      res.status(404).json({ error: 'Categoría no encontrada' })
      return
    }
    res.json({ ok: true })
    emitMenuUpdated(req.merchant!.id)
  } catch (err) {
    console.error('[Menu] editar categoría:', err)
    res.status(500).json({ error: 'No pudimos guardar la categoría' })
  }
})

/**
 * Borrar una categoría NO borra sus productos.
 *
 * `ON DELETE SET NULL` los deja sin categoría en esa carta y la carta pública
 * los sigue mostrando en `uncategorized`. Borrar en cascada convertiría
 * "quería reorganizar la carta" en "perdí veinte platos".
 */
router.delete('/merchant/:merchantId/categories/:categoryId', async (req: Request, res: Response) => {
  if (!puedeEditarBiblioteca(req)) {
    res.status(403).json({ error: 'Las categorías son de la carta del grupo', code: 'carta_del_grupo' })
    return
  }
  try {
    const fila = await queryOne<{ id: string }>(
      `DELETE FROM menu_categories c
        USING merchant_menu_lists ml
        WHERE c.id = $1 AND ml.list_id = c.list_id AND ml.merchant_id = $2
        RETURNING c.id`,
      [req.params.categoryId, req.merchant!.id],
    )
    if (!fila) {
      res.status(404).json({ error: 'Categoría no encontrada' })
      return
    }
    res.json({ ok: true })
    emitMenuUpdated(req.merchant!.id)
  } catch (err) {
    console.error('[Menu] borrar categoría:', err)
    res.status(500).json({ error: 'No pudimos borrar la categoría' })
  }
})

// ── Productos ──

const HORA = /^([01]\d|2[0-3]):([0-5]\d)$/
const itemSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).nullish(),
  price: z.number().positive().max(9999),
  categoryId: z.string().uuid().nullish(),
  photoUrl: z.string().url().max(500).nullish(),
  stock: z.number().int().min(0).max(9999).nullish(),
  prepMinutesOverride: z.number().int().min(1).max(180).nullish(),
  requiresAgeCheck: z.boolean().optional(),
  saleStartsAt: z.string().regex(HORA).nullish(),
  saleEndsAt: z.string().regex(HORA).nullish(),
  sortOrder: z.number().int().min(0).max(999).optional(),
  // Ciclo 83
  priceLocked: z.boolean().optional(),
  plu: z.string().trim().min(1).max(40).nullish(),
  /** Ciclo 82: precio propio de delivery; null = el de Comandas (o el base). */
  deliveryPrice: z.number().positive().max(9999).nullable().optional(),
  /** Solo de este local. Para quien no edita la biblioteca, siempre. */
  exclusive: z.boolean().optional(),
  /** Cartas donde entra, si no lo dice la categoría y el local vende varias. */
  listIds: z.array(z.string().uuid()).max(20).optional(),
})

/** La franja del producto es cosa de dos: o están las dos horas, o ninguna. */
function franjaValida(inicio?: string | null, fin?: string | null): boolean {
  if (!inicio && !fin) return true
  if (!inicio || !fin) return false
  return fin > inicio
}

/** La categoría tiene que ser de una carta que vende el local. Devuelve su carta. */
async function cartaDeCategoria(req: Request, categoryId: string): Promise<string | null> {
  const fila = await queryOne<{ list_id: string }>(
    `SELECT c.list_id FROM menu_categories c
       JOIN merchant_menu_lists ml ON ml.list_id = c.list_id AND ml.merchant_id = $2
      WHERE c.id = $1`,
    [categoryId, req.merchant!.id],
  )
  return fila?.list_id ?? null
}

/** Stock y agotado son del local: van a su excepción, se crea si no existe. */
async function guardarExcepcionLocal(
  client: PoolClient | null,
  merchantId: string,
  itemId: string,
  cambios: { price?: number | null; isHidden?: boolean; soldOut?: boolean; stock?: number | null },
): Promise<void> {
  const sql = `INSERT INTO menu_item_local_overrides (merchant_id, item_id, price, is_hidden, sold_out, stock)
     VALUES ($1, $2, $3, COALESCE($4, false), COALESCE($5, false), $6)
     ON CONFLICT (merchant_id, item_id) DO UPDATE SET
       price     = CASE WHEN $7 THEN EXCLUDED.price ELSE menu_item_local_overrides.price END,
       is_hidden = COALESCE($4, menu_item_local_overrides.is_hidden),
       sold_out  = COALESCE($5, menu_item_local_overrides.sold_out),
       stock     = CASE WHEN $8 THEN EXCLUDED.stock ELSE menu_item_local_overrides.stock END`
  const params = [
    merchantId,
    itemId,
    cambios.price ?? null,
    cambios.isHidden ?? null,
    cambios.soldOut ?? null,
    cambios.stock ?? null,
    cambios.price !== undefined,
    cambios.stock !== undefined,
  ]
  if (client) await client.query(sql, params)
  else await query(sql, params)
}

router.post('/merchant/:merchantId/items', async (req: Request, res: Response) => {
  const parsed = itemSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos del producto inválidos' })
    return
  }
  const d = parsed.data
  if (!franjaValida(d.saleStartsAt, d.saleEndsAt)) {
    res.status(400).json({
      error: 'La franja de venta necesita hora de inicio y de fin, y el fin debe ser posterior.',
      code: 'franja_invalida',
    })
    return
  }
  const biblioteca = puedeEditarBiblioteca(req)
  // Quien no edita la biblioteca solo crea productos de su local.
  const exclusivo = !biblioteca || d.exclusive === true
  if (!biblioteca && d.priceLocked) {
    res.status(403).json({ error: 'Bloquear precios es del grupo', code: 'carta_del_grupo' })
    return
  }

  try {
    // Dónde entra: la carta de su categoría, las pedidas, o la única del local.
    let cartas: string[] = []
    if (d.categoryId) {
      const lista = await cartaDeCategoria(req, d.categoryId)
      if (!lista) {
        res.status(404).json({ error: 'Categoría no encontrada' })
        return
      }
      cartas = [lista]
    } else if (d.listIds) {
      const delLocal = new Set((await cartasDelLocal(req.merchant!.id)).map((c) => c.id))
      if (!d.listIds.every((id) => delLocal.has(id))) {
        res.status(404).json({ error: 'Carta no encontrada' })
        return
      }
      cartas = d.listIds
    } else {
      const unica = await cartaDestino(req, null)
      if (unica) cartas = [unica]
    }

    const id = await withTransaction(async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO menu_items
           (merchant_id, group_id, owner_merchant_id, name, description, price, photo_url,
            prep_minutes_override, requires_age_check, sale_starts_at, sale_ends_at, sort_order,
            price_locked, plu)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
        [
          req.merchant!.id,
          req.merchant!.groupId,
          exclusivo ? req.merchant!.id : null,
          d.name,
          d.description ?? null,
          d.price,
          d.photoUrl ?? null,
          d.prepMinutesOverride ?? null,
          d.requiresAgeCheck ?? false,
          d.saleStartsAt ?? null,
          d.saleEndsAt ?? null,
          d.sortOrder ?? 0,
          d.priceLocked ?? false,
          d.plu ?? null,
        ],
      )
      const itemId = rows[0].id
      for (const listId of cartas) {
        await client.query(
          `INSERT INTO menu_list_items (list_id, item_id, category_id, sort_order) VALUES ($1, $2, $3, $4)`,
          [listId, itemId, d.categoryId ?? null, d.sortOrder ?? 0],
        )
      }
      if (d.stock !== undefined && d.stock !== null) {
        await guardarExcepcionLocal(client, req.merchant!.id, itemId, { stock: d.stock })
      }
      return itemId
    })
    res.status(201).json({ id })
    emitMenuUpdated(req.merchant!.id)
  } catch (err: any) {
    if (err?.code === '23505') {
      res.status(409).json({ error: 'Ese código PLU ya lo usa otro producto del grupo', code: 'plu_repetido' })
      return
    }
    console.error('[Menu] crear producto:', err)
    res.status(500).json({ error: 'No pudimos crear el producto' })
  }
})

router.put('/merchant/:merchantId/items/:itemId', async (req: Request, res: Response) => {
  const parsed = itemSchema.omit({ exclusive: true, listIds: true }).partial().safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos del producto inválidos' })
    return
  }
  const d = parsed.data
  if (d.saleStartsAt !== undefined || d.saleEndsAt !== undefined) {
    if (!franjaValida(d.saleStartsAt, d.saleEndsAt)) {
      res.status(400).json({ error: 'Franja de venta inválida', code: 'franja_invalida' })
      return
    }
  }

  try {
    const item = await productoDelGrupo(req, String(req.params.itemId))
    if (!item) {
      res.status(404).json({ error: 'Producto no encontrado' })
      return
    }

    // El franquiciado sobre un producto del grupo: solo lo de su local.
    if (!editableEntero(req, item)) {
      const soloLocal = Object.entries(d).every(([k, v]) => v === undefined || k === 'price' || k === 'stock')
      if (!soloLocal) {
        sinPermisoDeGrupo(res)
        return
      }
      if (d.price !== undefined && item.price_locked) {
        res.status(409).json({ error: 'El grupo bloqueó el precio de este producto', code: 'precio_bloqueado' })
        return
      }
      await guardarExcepcionLocal(null, req.merchant!.id, item.id, {
        ...(d.price !== undefined ? { price: d.price } : {}),
        ...(d.stock !== undefined ? { stock: d.stock } : {}),
      })
      res.json({ ok: true })
      emitMenuUpdated(req.merchant!.id)
      return
    }
    if (d.priceLocked !== undefined && !puedeEditarBiblioteca(req)) {
      res.status(403).json({ error: 'Bloquear precios es del grupo', code: 'carta_del_grupo' })
      return
    }
    if (item.comandas_product_id && (d.name !== undefined || d.price !== undefined || d.plu !== undefined)) {
      editadoEnComandas(res, 'El nombre y el precio de este producto')
      return
    }

    let cartaNueva: string | null = null
    if (d.categoryId) {
      cartaNueva = await cartaDeCategoria(req, d.categoryId)
      if (!cartaNueva) {
        res.status(404).json({ error: 'Categoría no encontrada' })
        return
      }
    }

    const columnas: Record<string, unknown> = {
      name: d.name,
      description: d.description,
      price: d.price,
      photo_url: d.photoUrl,
      prep_minutes_override: d.prepMinutesOverride,
      requires_age_check: d.requiresAgeCheck,
      sale_starts_at: d.saleStartsAt,
      sale_ends_at: d.saleEndsAt,
      sort_order: d.sortOrder,
      price_locked: d.priceLocked,
      plu: d.plu,
      delivery_price: d.deliveryPrice,
    }
    const sets: string[] = []
    const valores: unknown[] = [item.id]
    for (const [col, val] of Object.entries(columnas)) {
      if (val === undefined) continue
      valores.push(val)
      sets.push(`${col} = $${valores.length}`)
    }
    if (sets.length === 0 && d.categoryId === undefined && d.stock === undefined && d.deliveryPrice === undefined) {
      res.status(400).json({ error: 'Nada que actualizar' })
      return
    }

    await withTransaction(async (client) => {
      if (sets.length > 0) {
        await client.query(`UPDATE menu_items SET ${sets.join(', ')} WHERE id = $1`, valores)
      }
      if (d.categoryId !== undefined) {
        if (d.categoryId === null) {
          // Sin categoría en las cartas de ESTE local; las demás no se tocan.
          await client.query(
            `UPDATE menu_list_items li SET category_id = NULL
               FROM merchant_menu_lists ml
              WHERE li.item_id = $1 AND ml.list_id = li.list_id AND ml.merchant_id = $2`,
            [item.id, req.merchant!.id],
          )
        } else {
          await client.query(
            `INSERT INTO menu_list_items (list_id, item_id, category_id, sort_order)
             VALUES ($1, $2, $3, COALESCE($4, 0))
             ON CONFLICT (list_id, item_id) DO UPDATE SET category_id = EXCLUDED.category_id`,
            [cartaNueva, item.id, d.categoryId, d.sortOrder ?? null],
          )
        }
      }
      if (d.sortOrder !== undefined) {
        await client.query(
          `UPDATE menu_list_items li SET sort_order = $3
             FROM merchant_menu_lists ml
            WHERE li.item_id = $1 AND ml.list_id = li.list_id AND ml.merchant_id = $2`,
          [item.id, req.merchant!.id, d.sortOrder],
        )
      }
      if (d.stock !== undefined) {
        await guardarExcepcionLocal(client, req.merchant!.id, item.id, { stock: d.stock })
      }
    })
    res.json({ ok: true })
    emitMenuUpdated(req.merchant!.id)
  } catch (err: any) {
    if (err?.code === '23505') {
      res.status(409).json({ error: 'Ese código PLU ya lo usa otro producto del grupo', code: 'plu_repetido' })
      return
    }
    console.error('[Menu] editar producto:', err)
    res.status(500).json({ error: 'No pudimos guardar el producto' })
  }
})

/**
 * Lo del local sobre un producto: precio propio y oculto. Ciclo 83.
 *
 * `price: null` vuelve al precio de la carta. Ocultar no borra: el producto
 * sigue en el grupo y en los demás locales.
 */
router.put('/merchant/:merchantId/items/:itemId/local', async (req: Request, res: Response) => {
  const parsed = z
    .object({ price: z.number().positive().max(9999).nullable().optional(), isHidden: z.boolean().optional() })
    .safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos inválidos' })
    return
  }
  try {
    const item = await productoDelGrupo(req, String(req.params.itemId))
    if (!item) {
      res.status(404).json({ error: 'Producto no encontrado' })
      return
    }
    if (parsed.data.price !== undefined && parsed.data.price !== null && item.price_locked) {
      res.status(409).json({ error: 'El grupo bloqueó el precio de este producto', code: 'precio_bloqueado' })
      return
    }
    if (parsed.data.isHidden !== undefined && item.comandas_product_id && (await localEmparejado(req.merchant!.id))) {
      editadoEnComandas(res, 'Si este local lo vende')
      return
    }
    await guardarExcepcionLocal(null, req.merchant!.id, item.id, parsed.data)
    res.json({ ok: true })
    emitMenuUpdated(req.merchant!.id)
  } catch (err) {
    console.error('[Menu] excepción del local:', err)
    res.status(500).json({ error: 'No pudimos guardar el cambio' })
  }
})

/**
 * El botón "se acabó". Es el que más se va a usar de toda la carta.
 *
 * Endpoint propio y no un `PUT /items/:id` con un campo: tiene que ser un toque
 * desde la lista, sin abrir el editor ni mandar el producto entero. Si cuesta
 * más que eso, a las nueve de la noche nadie lo aprieta y el local vende lo que
 * no tiene — que es exactamente el incumplimiento que el diseño intenta evitar.
 *
 * Lo puede hacer quien atiende, no solo el dueño. Ciclo 83: es del LOCAL. Si se
 * acaba la chicha en el Centro, se acaba en todas sus cartas, y no en Paita.
 */
router.put('/merchant/:merchantId/items/:itemId/availability', async (req: Request, res: Response) => {
  const parsed = z.object({ isAvailable: z.boolean() }).safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Falta el estado' })
    return
  }
  try {
    const item = await productoDelGrupo(req, String(req.params.itemId))
    if (!item) {
      res.status(404).json({ error: 'Producto no encontrado' })
      return
    }
    if (item.comandas_product_id && (await localEmparejado(req.merchant!.id))) {
      editadoEnComandas(res, 'El agotado de este producto')
      return
    }
    const encender = parsed.data.isAvailable
    await withTransaction(async (client) => {
      await guardarExcepcionLocal(client, req.merchant!.id, item.id, { soldOut: !encender })
      // Volver a encender un producto con stock 0 lo dejaría disponible y sin
      // existencias: el stock manda cuando existe.
      if (encender) {
        await client.query(
          `UPDATE menu_item_local_overrides SET stock = NULL
            WHERE merchant_id = $1 AND item_id = $2 AND stock = 0`,
          [req.merchant!.id, item.id],
        )
      }
    })
    const [fila] = await cartaDelLocal(req.merchant!.id, { incluirOcultos: true, itemIds: [item.id] })
    res.json({ ok: true, isAvailable: fila?.is_available ?? encender })
    emitMenuUpdated(req.merchant!.id)
  } catch (err) {
    console.error('[Menu] disponibilidad:', err)
    res.status(500).json({ error: 'No pudimos cambiar la disponibilidad' })
  }
})

router.delete('/merchant/:merchantId/items/:itemId', async (req: Request, res: Response) => {
  try {
    const item = await productoDelGrupo(req, String(req.params.itemId))
    if (!item) {
      res.status(404).json({ error: 'Producto no encontrado' })
      return
    }
    if (!editableEntero(req, item)) {
      sinPermisoDeGrupo(res)
      return
    }
    if (item.comandas_product_id) {
      // Se borra en Comandas, y aquí se archiva solo (sin perder el historial)
      editadoEnComandas(res, 'Quitar este producto')
      return
    }
    await query('DELETE FROM menu_items WHERE id = $1', [item.id])
    // Las líneas de pedidos viejos NO se van con él: `merchant_order_items`
    // guarda una fotografía del nombre y el precio, y su FK es ON DELETE SET
    // NULL. Lo que se cobró aquel día no puede cambiar porque hoy se limpie la
    // carta.
    res.json({ ok: true })
    emitMenuUpdated(req.merchant!.id)
  } catch (err) {
    console.error('[Menu] borrar producto:', err)
    res.status(500).json({ error: 'No pudimos borrar el producto' })
  }
})

// ── Grupos de opciones ──

const grupoSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    minSelect: z.number().int().min(0).max(20),
    maxSelect: z.number().int().min(1).max(20),
    sortOrder: z.number().int().min(0).max(999).optional(),
  })
  // Un mínimo mayor que el máximo es un grupo que nadie puede completar: el
  // producto entero queda imposible de pedir y el comercio no entiende por qué.
  .refine((g) => g.minSelect <= g.maxSelect, {
    message: 'El mínimo no puede ser mayor que el máximo',
  })

router.post('/merchant/:merchantId/items/:itemId/option-groups', async (req: Request, res: Response) => {
  const parsed = grupoSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Grupo inválido' })
    return
  }
  try {
    const item = await productoDelGrupo(req, String(req.params.itemId))
    if (!item) {
      res.status(404).json({ error: 'Producto no encontrado' })
      return
    }
    if (!editableEntero(req, item)) {
      sinPermisoDeGrupo(res)
      return
    }
    const fila = await queryOne<{ id: string }>(
      `INSERT INTO menu_option_groups (item_id, name, min_select, max_select, sort_order)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [
        item.id,
        parsed.data.name,
        parsed.data.minSelect,
        parsed.data.maxSelect,
        parsed.data.sortOrder ?? 0,
      ],
    )
    res.status(201).json({ id: fila!.id })
    emitMenuUpdated(req.merchant!.id)
  } catch (err) {
    console.error('[Menu] crear grupo:', err)
    res.status(500).json({ error: 'No pudimos crear el grupo de opciones' })
  }
})

const opcionSchema = z.object({
  name: z.string().trim().min(1).max(80),
  priceDelta: z.number().min(-999).max(999).optional(),
  isAvailable: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
})

/** El producto dueño de un grupo de opciones, si es del grupo del local. */
async function productoDeOpciones(req: Request, groupId: string) {
  return queryOne<{ id: string; owner_merchant_id: string | null; price_locked: boolean }>(
    `SELECT i.id, i.owner_merchant_id, i.price_locked FROM menu_option_groups g
       JOIN menu_items i ON i.id = g.item_id
      WHERE g.id = $1 AND i.group_id = $2`,
    [groupId, req.merchant!.groupId],
  )
}

router.post('/merchant/:merchantId/option-groups/:groupId/options', async (req: Request, res: Response) => {
  const parsed = opcionSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Opción inválida' })
    return
  }
  try {
    // El grupo tiene que ser de un producto de ESTE grupo de locales. Sin el
    // join, el id de un grupo ajeno bastaría para escribirle opciones a otro.
    const item = await productoDeOpciones(req, String(req.params.groupId))
    if (!item) {
      res.status(404).json({ error: 'Grupo no encontrado' })
      return
    }
    if (!editableEntero(req, item)) {
      sinPermisoDeGrupo(res)
      return
    }
    const fila = await queryOne<{ id: string }>(
      `INSERT INTO menu_options (group_id, name, price_delta, sort_order)
       VALUES ($1,$2,$3,$4) RETURNING id`,
      [
        req.params.groupId,
        parsed.data.name,
        parsed.data.priceDelta ?? 0,
        parsed.data.sortOrder ?? 0,
      ],
    )
    // "Disponible" es del local, como el agotado de los productos.
    if (parsed.data.isAvailable === false) {
      await query(
        `INSERT INTO menu_option_local_overrides (merchant_id, option_id, sold_out) VALUES ($1, $2, true)`,
        [req.merchant!.id, fila!.id],
      )
    }
    res.status(201).json({ id: fila!.id })
    emitMenuUpdated(req.merchant!.id)
  } catch (err) {
    console.error('[Menu] crear opción:', err)
    res.status(500).json({ error: 'No pudimos crear la opción' })
  }
})

/** Agotado por variante, en este local: se acabó el 1/4 de pollo, no el entero. */
router.put('/merchant/:merchantId/options/:optionId/availability', async (req: Request, res: Response) => {
  const parsed = z.object({ isAvailable: z.boolean() }).safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Falta el estado' })
    return
  }
  try {
    const fila = await queryOne<{ id: string }>(
      `SELECT o.id FROM menu_options o
         JOIN menu_option_groups g ON g.id = o.group_id
         JOIN menu_items i ON i.id = g.item_id
        WHERE o.id = $1 AND i.group_id = $2`,
      [req.params.optionId, req.merchant!.groupId],
    )
    if (!fila) {
      res.status(404).json({ error: 'Opción no encontrada' })
      return
    }
    await query(
      `INSERT INTO menu_option_local_overrides (merchant_id, option_id, sold_out) VALUES ($1, $2, $3)
       ON CONFLICT (merchant_id, option_id) DO UPDATE SET sold_out = EXCLUDED.sold_out`,
      [req.merchant!.id, fila.id, !parsed.data.isAvailable],
    )
    res.json({ ok: true, isAvailable: parsed.data.isAvailable })
    emitMenuUpdated(req.merchant!.id)
  } catch (err) {
    console.error('[Menu] disponibilidad de opción:', err)
    res.status(500).json({ error: 'No pudimos cambiar la disponibilidad' })
  }
})

router.delete('/merchant/:merchantId/option-groups/:groupId', async (req: Request, res: Response) => {
  try {
    const item = await productoDeOpciones(req, String(req.params.groupId))
    if (!item) {
      res.status(404).json({ error: 'Grupo no encontrado' })
      return
    }
    if (!editableEntero(req, item)) {
      sinPermisoDeGrupo(res)
      return
    }
    await query('DELETE FROM menu_option_groups WHERE id = $1', [req.params.groupId])
    res.json({ ok: true })
    emitMenuUpdated(req.merchant!.id)
  } catch (err) {
    console.error('[Menu] borrar grupo:', err)
    res.status(500).json({ error: 'No pudimos borrar el grupo' })
  }
})

router.delete('/merchant/:merchantId/options/:optionId', async (req: Request, res: Response) => {
  try {
    const item = await queryOne<{ id: string; owner_merchant_id: string | null }>(
      `SELECT i.id, i.owner_merchant_id FROM menu_options o
         JOIN menu_option_groups g ON g.id = o.group_id
         JOIN menu_items i ON i.id = g.item_id
        WHERE o.id = $1 AND i.group_id = $2`,
      [req.params.optionId, req.merchant!.groupId],
    )
    if (!item) {
      res.status(404).json({ error: 'Opción no encontrada' })
      return
    }
    if (!editableEntero(req, item)) {
      sinPermisoDeGrupo(res)
      return
    }
    await query('DELETE FROM menu_options WHERE id = $1', [req.params.optionId])
    res.json({ ok: true })
    emitMenuUpdated(req.merchant!.id)
  } catch (err) {
    console.error('[Menu] borrar opción:', err)
    res.status(500).json({ error: 'No pudimos borrar la opción' })
  }
})

// ============================================================
// PROMOCIONES — CRUD del comercio (ciclo 62)
// ============================================================
// Las promos las pone y las cubre el comercio. La plataforma solo informa.
// El motor de precios (menuPricing.ts) ya las aplica al menú y al checkout.

const promoCreateSchema = z.object({
  name: z.string().min(2).max(80),
  kind: z.enum(['PORCENTAJE', 'MONTO', 'PRECIO_FIJO', 'CANTIDAD']),
  value: z.number().positive().optional(),
  buyQty: z.number().int().positive().optional(),
  payQty: z.number().int().positive().optional(),
  scope: z.enum(['ITEM', 'CATEGORIA', 'PEDIDO']),
  targetId: z.string().uuid().optional(),
  minOrder: z.number().min(0).optional(),
  weekdays: z.array(z.number().int().min(0).max(6)).min(1).optional(),
  startsAt: z.string().optional(),
  endsAt: z.string().optional(),
  maxRedemptions: z.number().int().positive().max(32767).nullable().optional(),
  maxPerOrder: z.number().int().min(1).max(32767).nullable().optional(),
  maxPerCustomer: z.number().int().min(1).max(32767).nullable().optional(),
  conditionsText: z.string().min(10).max(200),
  // `null` quita la imagen (el panel la deja borrar).
  bannerUrl: z.string().url().max(500).nullable().optional(),
})

const promoUpdateSchema = promoCreateSchema.partial()

/** DB row → API response. Reusable en GET, POST y PUT. */
function mapPromoRow(f: any, redemptionsUsed = 0) {
  return {
    id: f.id,
    merchantId: f.merchant_id,
    name: f.name,
    kind: f.kind,
    value: f.value === null ? null : Number(f.value),
    buyQty: f.buy_qty,
    payQty: f.pay_qty,
    scope: f.scope,
    targetId: f.target_id,
    minOrder: f.min_order === null ? null : Number(f.min_order),
    weekdays: f.weekdays,
    startsAt: f.starts_at,
    endsAt: f.ends_at,
    maxRedemptions: f.max_redemptions === null ? null : Number(f.max_redemptions),
    redemptionMode: f.redemption_mode,
    maxPerOrder: f.max_per_order, maxPerCustomer: f.max_per_customer,
    conditionsText: f.conditions_text,
    isActive: f.is_active,
    bannerUrl: f.banner_url,
    createdAt: f.created_at,
    redemptionsUsed,
  }
}

/** Valida coherencia entre tipo, valor y alcance. */
function validarPromo(body: Record<string, any>, isNew: boolean): string | null {
  const kind = body.kind
  const scope = body.scope

  if (kind === 'CANTIDAD' && scope === 'PEDIDO') return 'Las ofertas por cantidad deben aplicarse a productos o categorías.'
  if (kind === 'CANTIDAD') {
    if (!body.buyQty || !body.payQty) return 'CANTIDAD requiere buyQty y payQty'
    if (body.buyQty <= body.payQty) return 'buyQty debe ser mayor que payQty'
  } else {
    if (isNew && body.value == null) return `${kind} requiere un valor`
    if (body.value != null && body.value <= 0) return 'El valor debe ser mayor a 0'
    if (kind === 'PORCENTAJE' && body.value != null && body.value > 100)
      return 'El porcentaje no puede superar 100'
  }

  if ((scope === 'ITEM' || scope === 'CATEGORIA') && !body.targetId)
    return `${scope} requiere un targetId`

  if (scope === 'PEDIDO' && body.targetId)
    return 'PEDIDO no debe tener targetId'

  if (body.conditionsText && body.conditionsText.length < 10)
    return 'El texto de condiciones debe tener al menos 10 caracteres'

  return null
}

/**
 * GET /merchant/:merchantId/promotions
 * Lista todas las promos del comercio (activas e inactivas).
 */
router.get('/merchant/:merchantId/promotions', async (req: Request, res: Response) => {
  try {
    const filas = await query<any>(
      `SELECT p.id, p.name, p.kind, p.value, p.buy_qty, p.pay_qty,
              p.scope, p.target_id, p.min_order, p.weekdays,
              p.starts_at, p.ends_at, p.max_redemptions, p.redemption_mode, p.max_per_order, p.max_per_customer,
              p.conditions_text, p.is_active, p.banner_url, p.created_at
         FROM menu_promotions p
        WHERE p.merchant_id = $1
        ORDER BY p.created_at DESC`,
      [req.merchant!.id],
    )

    // Consumo de cupo por promo
    const ids = filas.map((f: any) => f.id)
    const cupos = ids.length
      ? await query<any>(
          `SELECT p.id AS promotion_id,
            CASE WHEN p.redemption_mode='LEGACY' THEN
              (SELECT count(*)::int FROM promo_redemptions r JOIN orders o ON o.id=r.order_id WHERE r.promotion_id=p.id AND o.status<>'CANCELLED')
              ELSE COALESCE(sum(u.uses),0)::int END used,
            COALESCE(sum(u.uses) FILTER (WHERE NOT u.consumed),0)::int reserved,
            COALESCE(sum(u.uses) FILTER (WHERE u.consumed),0)::int consumed
            FROM menu_promotions p LEFT JOIN promo_usage u ON u.promotion_id=p.id
            WHERE p.id=ANY($1) GROUP BY p.id`,
          [ids],
        )
      : []
    const cupoMap = new Map(cupos.map((c: any) => [c.promotion_id, c]))

    res.json({
      promotions: filas.map((f: any) => ({ ...mapPromoRow(f, cupoMap.get(f.id)?.used ?? 0), redemptionsReserved: cupoMap.get(f.id)?.reserved ?? 0, redemptionsConsumed: cupoMap.get(f.id)?.consumed ?? 0 })),
    })
  } catch (err) {
    console.error('[Promos] listar:', err)
    res.status(500).json({ error: 'No pudimos cargar las promociones' })
  }
})

/**
 * POST /merchant/:merchantId/promotions
 * Crea una promo.
 */
router.post('/merchant/:merchantId/promotions', async (req: Request, res: Response) => {
  try {
    const parsed = promoCreateSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() })
      return
    }

    const err = validarPromo(parsed.data, true)
    if (err) {
      res.status(400).json({ error: err })
      return
    }

    const d = parsed.data
    const fila = await queryOne<any>(
      `INSERT INTO menu_promotions
         (merchant_id, name, kind, value, buy_qty, pay_qty,
          scope, target_id, min_order, weekdays, starts_at, ends_at,
          max_redemptions, conditions_text, banner_url, redemption_mode, max_per_order, max_per_customer)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'APPLICATIONS',$16,$17)
       RETURNING id, name, kind, value, buy_qty, pay_qty,
                 scope, target_id, min_order, weekdays,
                 starts_at, ends_at, max_redemptions, redemption_mode, max_per_order, max_per_customer,
                 conditions_text, is_active, banner_url, created_at`,
      [
        req.merchant!.id, d.name, d.kind,
        d.kind === 'CANTIDAD' ? null : d.value,
        d.kind === 'CANTIDAD' ? d.buyQty ?? null : null,
        d.kind === 'CANTIDAD' ? d.payQty ?? null : null,
        d.scope, d.targetId ?? null, d.minOrder ?? null,
        d.weekdays ?? null, d.startsAt ?? null, d.endsAt ?? null,
        d.maxRedemptions ?? null, d.conditionsText, d.bannerUrl ?? null,
        d.maxPerOrder === undefined ? 1 : d.maxPerOrder, d.maxPerCustomer === undefined ? 1 : d.maxPerCustomer,
      ],
    )

    res.status(201).json(mapPromoRow(fila!))
    void avisarPromoNueva(fila!.id).catch((e) => console.error('[Promos] aviso de promo nueva:', e))
    emitMenuUpdated(req.merchant!.id)
  } catch (err) {
    console.error('[Promos] crear:', err)
    res.status(500).json({ error: 'No pudimos crear la promoción' })
  }
})

/**
 * PUT /merchant/:merchantId/promotions/:promoId
 * Edita una promo (parcial).
 */
router.put('/merchant/:merchantId/promotions/:promoId', async (req: Request, res: Response) => {
  try {
    let editada: ReturnType<typeof mapPromoRow> | null = null
    let imagenAnterior: string | null = null
    let imagenCambiada = false
    await withTransaction(async client => {
      const queryOne = async <T = Record<string, unknown>>(sql: string, values: any[]): Promise<T | null> => (await client.query(sql,values)).rows[0] ?? null
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[String(req.params.promoId)])
      const parsed = promoUpdateSchema.safeParse(req.body)
      if (!parsed.success) {
        res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() })
        return
      }

      // Verificar que la promo pertenece al comercio
      const existente = await queryOne<any>(
        `SELECT * FROM menu_promotions WHERE id = $1 AND merchant_id = $2`,
        [req.params.promoId, req.merchant!.id],
      )
      if (!existente) {
        res.status(404).json({ error: 'Promoción no encontrada' })
        return
      }

      if (existente.redemption_mode === 'LEGACY' && (parsed.data.maxPerOrder !== undefined || parsed.data.maxPerCustomer !== undefined)) {
        res.status(409).json({ error: 'Esta promoción conserva reglas anteriores. Crea una nueva para configurar límites por pedido y cliente.' }); return
      }
      const usada = await queryOne('SELECT 1 FROM promo_redemptions WHERE promotion_id=$1 LIMIT 1',[existente.id])
      if (usada && existente.redemption_mode === 'APPLICATIONS' &&
        ['kind','scope','targetId','buyQty','payQty'].some(k => Object.hasOwn(parsed.data,k) && (parsed.data as any)[k] !== mapPromoRow(existente)[k as keyof ReturnType<typeof mapPromoRow>])) {
        res.status(409).json({ error: 'Esta promoción ya tiene usos. Crea otra para cambiar su tipo, productos o cantidad.' }); return
      }
      const err = validarPromo({ ...mapPromoRow(existente), ...parsed.data }, false)
      if (err) {
        res.status(400).json({ error: err })
        return
      }

      const d = parsed.data
      const sets: string[] = []
      const vals: any[] = []
      let idx = 1

      const add = (col: string, val: any) => {
        sets.push(`${col} = $${idx++}`)
        vals.push(val)
      }

      // Mapa: DB column → valor del body (camelCase). Solo campos que existen en el body.
      const fieldMap: [string, any][] = [
        ['name', d.name],
        ['kind', d.kind],
        ['value', d.value],
        ['buy_qty', d.buyQty],
        ['pay_qty', d.payQty],
        ['scope', d.scope],
        ['target_id', d.targetId],
        ['min_order', d.minOrder],
        ['weekdays', d.weekdays],
        ['starts_at', d.startsAt],
        ['ends_at', d.endsAt],
        ['max_redemptions', d.maxRedemptions],
        ['max_per_order', d.maxPerOrder],
        ['max_per_customer', d.maxPerCustomer],
        ['conditions_text', d.conditionsText],
        ['banner_url', d.bannerUrl],
      ]

      for (const [col, val] of fieldMap) {
        if (val !== undefined) add(col, val ?? null)
      }

      if (sets.length === 0) {
        res.status(400).json({ error: 'Nada que actualizar' })
        return
      }

      vals.push(req.params.promoId, req.merchant!.id)
      const fila = await queryOne<any>(
        `UPDATE menu_promotions SET ${sets.join(', ')}
          WHERE id = $${idx++} AND merchant_id = $${idx}
          RETURNING id, name, kind, value, buy_qty, pay_qty,
                    scope, target_id, min_order, weekdays,
                    starts_at, ends_at, max_redemptions, redemption_mode, max_per_order, max_per_customer,
                    conditions_text, is_active, banner_url, created_at`,
        vals,
      )

      editada = mapPromoRow(fila!)
      imagenCambiada = d.bannerUrl !== undefined && existente.banner_url !== d.bannerUrl
      imagenAnterior = existente.banner_url
    })
    // Publicar el resultado y retirar la imagen anterior solo después del COMMIT.
    if (!editada) return
    if (imagenCambiada) await borrarImagenDeUrl(imagenAnterior)
    res.json(editada)
    emitMenuUpdated(req.merchant!.id)
  } catch (err) {
    console.error('[Promos] editar:', err)
    res.status(500).json({ error: 'No pudimos actualizar la promoción' })
  }
})

/**
 * PATCH /merchant/:merchantId/promotions/:promoId/toggle
 * Activa o desactiva una promo.
 */
router.patch(
  '/merchant/:merchantId/promotions/:promoId/toggle',
  async (req: Request, res: Response) => {
    try {
      const fila = await queryOne<{ is_active: boolean }>(
        `UPDATE menu_promotions
           SET is_active = NOT is_active
         WHERE id = $1 AND merchant_id = $2
         RETURNING is_active`,
        [req.params.promoId, req.merchant!.id],
      )
      if (!fila) {
        res.status(404).json({ error: 'Promoción no encontrada' })
        return
      }
      res.json({ isActive: fila.is_active })
      emitMenuUpdated(req.merchant!.id)
      if (fila.is_active) {
        void avisarPromoNueva(String(req.params.promoId)).catch((e) => console.error('[Promos] aviso al reactivar:', e))
      }
    } catch (err) {
      console.error('[Promos] toggle:', err)
      res.status(500).json({ error: 'No pudimos cambiar el estado' })
    }
  },
)

/**
 * DELETE /merchant/:merchantId/promotions/:promoId
 * Borra una promo. No se puede borrar si tiene canjes.
 */
router.delete(
  '/merchant/:merchantId/promotions/:promoId',
  async (req: Request, res: Response) => {
    try {
      // Verificar canjes existentes
      const canjes = await queryOne<{ count: number }>(
        `SELECT count(*)::int AS count
           FROM promo_redemptions r
           JOIN orders o ON o.id = r.order_id
          WHERE r.promotion_id = $1 AND o.status <> 'CANCELLED'`,
        [req.params.promoId],
      )
      if (canjes && canjes.count > 0) {
        res.status(409).json({
          error: 'No se puede borrar una promoción con canjes activos. Desactívala en su lugar.',
        })
        return
      }

      const fila = await queryOne<{ id: string; banner_url: string | null }>(
        `DELETE FROM menu_promotions
          WHERE id = $1 AND merchant_id = $2
          RETURNING id, banner_url`,
        [req.params.promoId, req.merchant!.id],
      )
      if (!fila) {
        res.status(404).json({ error: 'Promoción no encontrada' })
        return
      }
      await borrarImagenDeUrl(fila.banner_url)
      res.json({ ok: true })
      emitMenuUpdated(req.merchant!.id)
    } catch (err) {
      console.error('[Promos] borrar:', err)
      res.status(500).json({ error: 'No pudimos borrar la promoción' })
    }
  },
)

export default router
