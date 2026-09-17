import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { query, queryOne } from '../db'
import { requireAuth } from '../middleware/auth'
import { requireMerchantMember } from '../middleware/merchant'
import { comprobarDisponibilidad } from '../services/merchantAvailability'
import { promosVigentes, aplicarPromo, vendibleAhora } from '../services/menuPricing'
import { BUSINESS_TIMEZONE } from '../config/merchants'
import { getIo } from '../ws/io'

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
    const m = await queryOne<{ id: string; menu_version: number; status: string }>(
      'SELECT id, menu_version, status FROM merchants WHERE id = $1',
      [req.params.id],
    )
    if (!m || m.status !== 'ACTIVE') {
      res.status(404).json({ error: 'Comercio no encontrado' })
      return
    }

    const [categorias, items, promos, disponibilidad, ahora] = await Promise.all([
      query<{ id: string; name: string; sort_order: number }>(
        `SELECT id, name, sort_order FROM menu_categories
          WHERE merchant_id = $1 AND is_visible = true ORDER BY sort_order, name`,
        [m.id],
      ),
      query<any>(
        `SELECT i.id, i.category_id, i.name, i.description, i.price, i.photo_url,
                i.is_available, i.stock, i.requires_age_check,
                i.sale_starts_at::text, i.sale_ends_at::text, i.sort_order,
                EXISTS (SELECT 1 FROM menu_option_groups g WHERE g.item_id = i.id) AS tiene_opciones
           FROM menu_items i
          WHERE i.merchant_id = $1
          ORDER BY i.sort_order, i.name`,
        [m.id],
      ),
      promosVigentes(m.id),
      comprobarDisponibilidad(m.id),
      queryOne<{ hora: string }>(
        `SELECT to_char(now() AT TIME ZONE $1, 'HH24:MI:SS') AS hora`,
        [BUSINESS_TIMEZONE],
      ),
    ])

    const horaLocal = ahora?.hora ?? '00:00:00'

    const productos = items
      // Lo agotado y lo fuera de su franja no se lista: si se enviara "para que
      // el móvil lo pinte en gris", una app modificada podría pedirlo igual.
      .filter((i) =>
        vendibleAhora(i.is_available, i.stock, i.sale_starts_at, i.sale_ends_at, horaLocal),
      )
      .map((i) => {
        const precio = aplicarPromo(Number(i.price), i.category_id, i.id, promos)
        return {
          id: i.id,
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
          hasOptions: i.tiene_opciones,
        }
      })

    res.json({
      merchantId: m.id,
      menuVersion: m.menu_version,
      available: disponibilidad,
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
      categories: categorias.map((c) => ({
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

/** Las opciones de un producto. Se piden al abrirlo, no con la carta entera. */
router.get('/menu-items/:id/options', requireAuth, async (req: Request, res: Response) => {
  try {
    const grupos = await query<any>(
      `SELECT g.id, g.name, g.min_select, g.max_select, g.sort_order
         FROM menu_option_groups g
         JOIN menu_items i ON i.id = g.item_id
         JOIN merchants m ON m.id = i.merchant_id
        WHERE g.item_id = $1 AND m.status = 'ACTIVE'
        ORDER BY g.sort_order, g.name`,
      [req.params.id],
    )
    if (grupos.length === 0) {
      res.json({ groups: [] })
      return
    }
    const opciones = await query<any>(
      `SELECT id, group_id, name, price_delta, sort_order
         FROM menu_options
        WHERE group_id = ANY($1) AND is_available = true
        ORDER BY sort_order, name`,
      [grupos.map((g) => g.id)],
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
router.use('/merchant/:merchantId', requireAuth, requireMerchantMember)

/**
 * La carta completa para el panel: incluye lo agotado y lo oculto.
 *
 * Sin esto el comercio no podría volver a encender un producto que apagó, que
 * es la mitad del uso del botón "se acabó".
 */
router.get('/merchant/:merchantId/menu', async (req: Request, res: Response) => {
  try {
    const [categorias, items] = await Promise.all([
      query<any>(
        `SELECT id, name, sort_order, is_visible FROM menu_categories
          WHERE merchant_id = $1 ORDER BY sort_order, name`,
        [req.merchant!.id],
      ),
      query<any>(
        `SELECT i.id, i.category_id, i.name, i.description, i.price, i.photo_url,
                i.is_available, i.stock, i.prep_minutes_override, i.requires_age_check,
                i.sale_starts_at::text, i.sale_ends_at::text, i.sort_order,
                (SELECT count(*) FROM menu_option_groups g WHERE g.item_id = i.id) AS grupos
           FROM menu_items i WHERE i.merchant_id = $1
          ORDER BY i.sort_order, i.name`,
        [req.merchant!.id],
      ),
    ])
    res.json({
      categories: categorias.map((c) => ({
        id: c.id,
        name: c.name,
        sortOrder: c.sort_order,
        isVisible: c.is_visible,
      })),
      items: items.map((i) => ({
        id: i.id,
        categoryId: i.category_id,
        name: i.name,
        description: i.description,
        price: Number(i.price),
        photoUrl: i.photo_url,
        isAvailable: i.is_available,
        stock: i.stock,
        prepMinutesOverride: i.prep_minutes_override,
        requiresAgeCheck: i.requires_age_check,
        saleStartsAt: i.sale_starts_at?.slice(0, 5) ?? null,
        saleEndsAt: i.sale_ends_at?.slice(0, 5) ?? null,
        sortOrder: i.sort_order,
        optionGroups: Number(i.grupos),
      })),
    })
  } catch (err) {
    console.error('[Menu] carta del panel:', err)
    res.status(500).json({ error: 'No pudimos cargar la carta' })
  }
})

// ── Categorías ──

const categoriaSchema = z.object({
  name: z.string().trim().min(2).max(80),
  sortOrder: z.number().int().min(0).max(999).optional(),
  isVisible: z.boolean().optional(),
})

router.post('/merchant/:merchantId/categories', async (req: Request, res: Response) => {
  const parsed = categoriaSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Nombre de categoría inválido' })
    return
  }
  try {
    const fila = await queryOne<{ id: string }>(
      `INSERT INTO menu_categories (merchant_id, name, sort_order, is_visible)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [
        req.merchant!.id,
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
  const parsed = categoriaSchema.partial().safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos inválidos' })
    return
  }
  try {
    // El `merchant_id` en el WHERE no sobra: sin él, quien pertenece a un
    // comercio podría editar la categoría de otro pasando su id.
    const fila = await queryOne<{ id: string }>(
      `UPDATE menu_categories
          SET name = COALESCE($3, name),
              sort_order = COALESCE($4, sort_order),
              is_visible = COALESCE($5, is_visible)
        WHERE id = $1 AND merchant_id = $2
        RETURNING id`,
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
 * `ON DELETE SET NULL` los deja sin categoría y la carta pública los sigue
 * mostrando en `uncategorized`. Borrar en cascada convertiría "quería
 * reorganizar la carta" en "perdí veinte platos".
 */
router.delete('/merchant/:merchantId/categories/:categoryId', async (req: Request, res: Response) => {
  try {
    const fila = await queryOne<{ id: string }>(
      'DELETE FROM menu_categories WHERE id = $1 AND merchant_id = $2 RETURNING id',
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
})

/** La franja del producto es cosa de dos: o están las dos horas, o ninguna. */
function franjaValida(inicio?: string | null, fin?: string | null): boolean {
  if (!inicio && !fin) return true
  if (!inicio || !fin) return false
  return fin > inicio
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
  try {
    const fila = await queryOne<{ id: string }>(
      `INSERT INTO menu_items
         (merchant_id, category_id, name, description, price, photo_url, stock,
          prep_minutes_override, requires_age_check, sale_starts_at, sale_ends_at, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [
        req.merchant!.id,
        d.categoryId ?? null,
        d.name,
        d.description ?? null,
        d.price,
        d.photoUrl ?? null,
        d.stock ?? null,
        d.prepMinutesOverride ?? null,
        d.requiresAgeCheck ?? false,
        d.saleStartsAt ?? null,
        d.saleEndsAt ?? null,
        d.sortOrder ?? 0,
      ],
    )
    res.status(201).json({ id: fila!.id })
    emitMenuUpdated(req.merchant!.id)
  } catch (err) {
    console.error('[Menu] crear producto:', err)
    res.status(500).json({ error: 'No pudimos crear el producto' })
  }
})

router.put('/merchant/:merchantId/items/:itemId', async (req: Request, res: Response) => {
  const parsed = itemSchema.partial().safeParse(req.body)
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

  const columnas: Record<string, unknown> = {
    category_id: d.categoryId,
    name: d.name,
    description: d.description,
    price: d.price,
    photo_url: d.photoUrl,
    stock: d.stock,
    prep_minutes_override: d.prepMinutesOverride,
    requires_age_check: d.requiresAgeCheck,
    sale_starts_at: d.saleStartsAt,
    sale_ends_at: d.saleEndsAt,
    sort_order: d.sortOrder,
  }
  const sets: string[] = []
  const valores: unknown[] = [req.params.itemId, req.merchant!.id]
  for (const [col, val] of Object.entries(columnas)) {
    if (val === undefined) continue
    valores.push(val)
    sets.push(`${col} = $${valores.length}`)
  }
  if (sets.length === 0) {
    res.status(400).json({ error: 'Nada que actualizar' })
    return
  }

  try {
    const fila = await queryOne<{ id: string }>(
      `UPDATE menu_items SET ${sets.join(', ')}
        WHERE id = $1 AND merchant_id = $2 RETURNING id`,
      valores,
    )
    if (!fila) {
      res.status(404).json({ error: 'Producto no encontrado' })
      return
    }
    res.json({ ok: true })
    emitMenuUpdated(req.merchant!.id)
  } catch (err) {
    console.error('[Menu] editar producto:', err)
    res.status(500).json({ error: 'No pudimos guardar el producto' })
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
 * Lo puede hacer quien atiende, no solo el dueño.
 */
router.put('/merchant/:merchantId/items/:itemId/availability', async (req: Request, res: Response) => {
  const parsed = z.object({ isAvailable: z.boolean() }).safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Falta el estado' })
    return
  }
  try {
    const fila = await queryOne<{ id: string; is_available: boolean }>(
      // Volver a encender un producto con stock 0 lo dejaría disponible y sin
      // existencias: el stock manda cuando existe.
      `UPDATE menu_items
          SET is_available = $3,
              stock = CASE WHEN $3 AND stock IS NOT NULL AND stock = 0 THEN NULL ELSE stock END
        WHERE id = $1 AND merchant_id = $2
        RETURNING id, is_available`,
      [req.params.itemId, req.merchant!.id, parsed.data.isAvailable],
    )
    if (!fila) {
      res.status(404).json({ error: 'Producto no encontrado' })
      return
    }
    res.json({ ok: true, isAvailable: fila.is_available })
    emitMenuUpdated(req.merchant!.id)
  } catch (err) {
    console.error('[Menu] disponibilidad:', err)
    res.status(500).json({ error: 'No pudimos cambiar la disponibilidad' })
  }
})

router.delete('/merchant/:merchantId/items/:itemId', async (req: Request, res: Response) => {
  try {
    const fila = await queryOne<{ id: string }>(
      'DELETE FROM menu_items WHERE id = $1 AND merchant_id = $2 RETURNING id',
      [req.params.itemId, req.merchant!.id],
    )
    if (!fila) {
      res.status(404).json({ error: 'Producto no encontrado' })
      return
    }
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
    const item = await queryOne<{ id: string }>(
      'SELECT id FROM menu_items WHERE id = $1 AND merchant_id = $2',
      [req.params.itemId, req.merchant!.id],
    )
    if (!item) {
      res.status(404).json({ error: 'Producto no encontrado' })
      return
    }
    const fila = await queryOne<{ id: string }>(
      `INSERT INTO menu_option_groups (item_id, name, min_select, max_select, sort_order)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [
        req.params.itemId,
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

router.post('/merchant/:merchantId/option-groups/:groupId/options', async (req: Request, res: Response) => {
  const parsed = opcionSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Opción inválida' })
    return
  }
  try {
    // El grupo tiene que ser de un producto de ESTE comercio. Sin el join, el id
    // de un grupo ajeno bastaría para escribirle opciones a otro local.
    const grupo = await queryOne<{ id: string }>(
      `SELECT g.id FROM menu_option_groups g
         JOIN menu_items i ON i.id = g.item_id
        WHERE g.id = $1 AND i.merchant_id = $2`,
      [req.params.groupId, req.merchant!.id],
    )
    if (!grupo) {
      res.status(404).json({ error: 'Grupo no encontrado' })
      return
    }
    const fila = await queryOne<{ id: string }>(
      `INSERT INTO menu_options (group_id, name, price_delta, is_available, sort_order)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [
        req.params.groupId,
        parsed.data.name,
        parsed.data.priceDelta ?? 0,
        parsed.data.isAvailable ?? true,
        parsed.data.sortOrder ?? 0,
      ],
    )
    res.status(201).json({ id: fila!.id })
    emitMenuUpdated(req.merchant!.id)
  } catch (err) {
    console.error('[Menu] crear opción:', err)
    res.status(500).json({ error: 'No pudimos crear la opción' })
  }
})

router.delete('/merchant/:merchantId/option-groups/:groupId', async (req: Request, res: Response) => {
  try {
    const fila = await queryOne<{ id: string }>(
      `DELETE FROM menu_option_groups g
        USING menu_items i
        WHERE g.id = $1 AND i.id = g.item_id AND i.merchant_id = $2
        RETURNING g.id`,
      [req.params.groupId, req.merchant!.id],
    )
    if (!fila) {
      res.status(404).json({ error: 'Grupo no encontrado' })
      return
    }
    res.json({ ok: true })
    emitMenuUpdated(req.merchant!.id)
  } catch (err) {
    console.error('[Menu] borrar grupo:', err)
    res.status(500).json({ error: 'No pudimos borrar el grupo' })
  }
})

router.delete('/merchant/:merchantId/options/:optionId', async (req: Request, res: Response) => {
  try {
    const fila = await queryOne<{ id: string }>(
      `DELETE FROM menu_options o
        USING menu_option_groups g, menu_items i
        WHERE o.id = $1 AND g.id = o.group_id AND i.id = g.item_id AND i.merchant_id = $2
        RETURNING o.id`,
      [req.params.optionId, req.merchant!.id],
    )
    if (!fila) {
      res.status(404).json({ error: 'Opción no encontrada' })
      return
    }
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
  maxRedemptions: z.number().int().positive().optional(),
  conditionsText: z.string().min(10).max(200),
  bannerUrl: z.string().url().optional(),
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
              p.starts_at, p.ends_at, p.max_redemptions,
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
          `SELECT r.promotion_id, count(*)::int AS used
             FROM promo_redemptions r
             JOIN orders o ON o.id = r.order_id
            WHERE r.promotion_id = ANY($1) AND o.status <> 'CANCELLED'
            GROUP BY r.promotion_id`,
          [ids],
        )
      : []
    const cupoMap = new Map(cupos.map((c: any) => [c.promotion_id, c.used]))

    res.json({
      promotions: filas.map((f: any) => mapPromoRow(f, cupoMap.get(f.id) ?? 0)),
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
          max_redemptions, conditions_text, banner_url)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       RETURNING id, name, kind, value, buy_qty, pay_qty,
                 scope, target_id, min_order, weekdays,
                 starts_at, ends_at, max_redemptions,
                 conditions_text, is_active, banner_url, created_at`,
      [
        req.merchant!.id, d.name, d.kind,
        d.kind === 'CANTIDAD' ? null : d.value,
        d.kind === 'CANTIDAD' ? d.buyQty ?? null : null,
        d.kind === 'CANTIDAD' ? d.payQty ?? null : null,
        d.scope, d.targetId ?? null, d.minOrder ?? null,
        d.weekdays ?? null, d.startsAt ?? null, d.endsAt ?? null,
        d.maxRedemptions ?? null, d.conditionsText, d.bannerUrl ?? null,
      ],
    )

    res.status(201).json(mapPromoRow(fila!))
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
    const parsed = promoUpdateSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() })
      return
    }

    // Verificar que la promo pertenece al comercio
    const existente = await queryOne<{ id: string }>(
      `SELECT id FROM menu_promotions WHERE id = $1 AND merchant_id = $2`,
      [req.params.promoId, req.merchant!.id],
    )
    if (!existente) {
      res.status(404).json({ error: 'Promoción no encontrada' })
      return
    }

    const err = validarPromo(parsed.data, false)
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
                  starts_at, ends_at, max_redemptions,
                  conditions_text, is_active, banner_url, created_at`,
      vals,
    )

    res.json(mapPromoRow(fila!))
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

      const fila = await queryOne<{ id: string }>(
        `DELETE FROM menu_promotions
          WHERE id = $1 AND merchant_id = $2
          RETURNING id`,
        [req.params.promoId, req.merchant!.id],
      )
      if (!fila) {
        res.status(404).json({ error: 'Promoción no encontrada' })
        return
      }
      res.json({ ok: true })
      emitMenuUpdated(req.merchant!.id)
    } catch (err) {
      console.error('[Promos] borrar:', err)
      res.status(500).json({ error: 'No pudimos borrar la promoción' })
    }
  },
)

export default router
