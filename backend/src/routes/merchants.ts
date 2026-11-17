import { promosVigentes } from '../services/menuPricing'
import { configTarifa } from '../config/gatewayFee'
import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { query, queryOne } from '../db'
import { requireAuth } from '../middleware/auth'
import { requireMerchantMember, requireMerchantOwner } from '../middleware/merchant'
import { courierDiscovery } from '../services/courierDiscovery'
import { catalogoPorCarta, localesPorCarta } from '../services/catalogoPorCarta'
import { SQL_COMERCIO_PEDIBLE, comprobarDisponibilidad } from '../services/merchantAvailability'
import { estimarFeeDelivery } from '../services/merchantOrders'
import { CATALOG_PAGE_SIZE, MAX_PAUSE_MINUTES, BUSINESS_TIMEZONE, sqlPrepVisible } from '../config/merchants'

const router = Router()

// ============================================================
// MANDADITOS SAC - Comercios: catálogo y panel (ciclo 44)
// ============================================================
// Dos audiencias en un archivo, separadas por el prefijo de la ruta:
//
//   /merchants...            lo que ve el CLIENTE. Solo lectura.
//   /merchant/:merchantId... lo que escribe el COMERCIO desde el panel web.
//
// El singular y el plural no son un capricho de estilo: hacen que la línea
// `router.use('/merchant/:merchantId', requireAuth, requireMerchantMember)` no
// pueda alcanzar por accidente a una ruta de catálogo. Una ruta nueva del panel
// nace protegida; una del catálogo nace pública para autenticados.

// ============================================================
// CATÁLOGO — lo que ve el cliente
// ============================================================

/**
 * Comercios a los que se les puede pedir AHORA, del más cercano al más lejano.
 *
 * Las cuatro comprobaciones de `SQL_COMERCIO_PEDIBLE` —activo, abierto, sin
 * pausa, dentro del corte— van dentro de la consulta y no después, porque el
 * orden por distancia tiene que aplicarse sobre lo que queda, no sobre todo.
 *
 * Y el radio lo pone CADA comercio (`delivery_radius_km`), no la plataforma:
 * una pollería reparte a 3 km y una farmacia con moto propia a 8. Filtrar por
 * un radio único mostraría comercios que después rechazan la dirección en el
 * checkout, que es la peor forma de enterarse.
 */
const catalogoQuery = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  kind: z.enum(['RESTAURANTE', 'BODEGA', 'LICORERIA', 'FARMACIA', 'OTRO']).optional(),
  q: z.string().trim().min(1).max(60).optional(),
})

router.get('/courier/discovery', requireAuth, async (req: Request, res: Response) => {
  const parsed = catalogoQuery.safeParse(req.query)
  if (!parsed.success) { res.status(400).json({ error: 'Faltan las coordenadas de entrega' }); return }
  try {
    res.json(await courierDiscovery(parsed.data.lat, parsed.data.lng, req.user!.userId))
  } catch (error) {
    console.error('[Courier] discovery:', error)
    res.status(500).json({ error: 'No pudimos cargar los productos' })
  }
})

router.get('/merchants', requireAuth, async (req: Request, res: Response) => {
  const parsed = catalogoQuery.safeParse(req.query)
  if (!parsed.success) {
    res.status(400).json({ error: 'Faltan las coordenadas de entrega' })
    return
  }
  const { lat, lng, kind, q } = parsed.data

  try {
    const filas = await query<{
      id: string
      name: string
      kind: string
      logo_file_name: string | null
      address: string
      distancia_km: string
      default_prep_minutes: number
      promos: string
      promo_banner: string | null
    }>(
      `SELECT m.id, m.name, m.kind, m.logo_file_name, m.address,
              round(6371 * acos(LEAST(1, GREATEST(-1,
                cos(radians($1)) * cos(radians(m.lat)) * cos(radians(m.lng) - radians($2))
                + sin(radians($1)) * sin(radians(m.lat))
              )))::numeric, 2) AS distancia_km,
              ${sqlPrepVisible('m')} AS default_prep_minutes,
              (SELECT count(*) FROM menu_promotions p
                WHERE p.merchant_id = m.id AND p.is_active = true
                  AND (p.starts_at IS NULL OR p.starts_at <= now())
                  AND (p.ends_at   IS NULL OR p.ends_at   >  now())
                  -- Igual que la carta: una promo de los martes no cuenta un domingo.
                  AND (p.weekdays IS NULL OR EXTRACT(DOW FROM (now() AT TIME ZONE '${BUSINESS_TIMEZONE}'))::smallint = ANY(p.weekdays))) AS promos,
              -- 2026-11-15: la imagen de la tarjeta en "Promociones".
              (SELECT p.banner_url FROM menu_promotions p
                WHERE p.merchant_id = m.id AND p.is_active = true AND p.banner_url IS NOT NULL
                  AND (p.starts_at IS NULL OR p.starts_at <= now())
                  AND (p.ends_at   IS NULL OR p.ends_at   >  now())
                  AND (p.weekdays IS NULL OR EXTRACT(DOW FROM (now() AT TIME ZONE '${BUSINESS_TIMEZONE}'))::smallint = ANY(p.weekdays))
                ORDER BY p.created_at DESC LIMIT 1) AS promo_banner
         FROM merchants m
        WHERE ${SQL_COMERCIO_PEDIBLE}
          AND ($3::text IS NULL OR m.kind = $3)
          AND ($4::text IS NULL OR m.name ILIKE '%' || $4 || '%')
          -- El comercio decide hasta dónde reparte.
          AND 6371 * acos(LEAST(1, GREATEST(-1,
                cos(radians($1)) * cos(radians(m.lat)) * cos(radians(m.lng) - radians($2))
                + sin(radians($1)) * sin(radians(m.lat))
              ))) <= m.delivery_radius_km
        ORDER BY distancia_km ASC
        LIMIT $5`,
      [lat, lng, kind ?? null, q ?? null, CATALOG_PAGE_SIZE],
    )

    const promociones = filas.length ? await promosVigentes(filas.map(f=>f.id), req.user!.userId) : []
    res.json({
      merchants: filas.map((f) => ({
        id: f.id,
        name: f.name,
        kind: f.kind,
        logoFileName: f.logo_file_name,
        address: f.address,
        distanceKm: Number(f.distancia_km),
        prepMinutes: f.default_prep_minutes,
        promoCount: promociones.filter(p=>p.merchantId===f.id).length,
        promoBannerUrl: promociones.find(p=>p.merchantId===f.id && p.bannerUrl)?.bannerUrl ?? null,
      })),
    })
  } catch (err) {
    console.error('[Merchants] catálogo:', err)
    res.status(500).json({ error: 'No pudimos cargar los comercios' })
  }
})

// ── Plan 84: catálogo por carta ──

router.get('/catalog', requireAuth, async (req: Request, res: Response) => {
  const parsed = catalogoQuery.safeParse(req.query)
  if (!parsed.success) { res.status(400).json({ error: 'Faltan las coordenadas de entrega' }); return }
  try {
    res.json({ cards: await catalogoPorCarta({ ...parsed.data, userId: req.user!.userId }) })
  } catch (err) {
    console.error('[Catalog] por carta:', err)
    res.status(500).json({ error: 'No pudimos cargar los comercios' })
  }
})

/**
 * Qué local atiende esta carta en esta dirección. Lo usa el carrito al cambiar
 * de dirección: si el local cambia, la app revalida las líneas contra el nuevo.
 */
router.get('/catalog/lists/:listId/resolve', requireAuth, async (req: Request, res: Response) => {
  const parsed = catalogoQuery.pick({ lat: true, lng: true }).safeParse(req.query)
  const listId = z.string().uuid().safeParse(req.params.listId)
  if (!parsed.success || !listId.success) { res.status(400).json({ error: 'Datos inválidos' }); return }
  try {
    const [fila] = await localesPorCarta({ ...parsed.data, listId: listId.data, limite: 1 })
    if (!fila || !fila.cubre) {
      res.status(409).json({ code: 'fuera_de_zona', error: 'Ningún local de esta carta llega a esa dirección.' })
      return
    }
    res.json({
      merchantId: fila.merchant_id,
      merchantName: fila.merchant_name,
      distanceKm: Number(fila.distancia_km),
      menuVersion: fila.menu_version,
    })
  } catch (err) {
    console.error('[Catalog] resolve:', err)
    res.status(500).json({ error: 'No pudimos ubicar el local' })
  }
})

/**
 * Ficha de un comercio, con su disponibilidad explicada.
 *
 * Devuelve el comercio aunque esté cerrado —el cliente puede llegar por un
 * enlace o por su historial— pero con `available.abierto = false` y el motivo.
 * Ocultarlo entero haría que un local cerrado pareciera borrado.
 */
router.get('/merchants/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const m = await queryOne<{
      id: string
      name: string
      kind: string
      address: string
      lat: string
      lng: string
      logo_file_name: string | null
      banner_file_name: string | null
      default_prep_minutes: number
      delivery_radius_km: string
      menu_version: number
      status: string
      immediate_dispatch: boolean
      payment_mode: string
    }>(
      `SELECT id, name, kind, address, lat, lng, logo_file_name, banner_file_name,
              ${sqlPrepVisible('merchants')} AS default_prep_minutes, delivery_radius_km, menu_version, status,
              immediate_dispatch, payment_mode
         FROM merchants WHERE id = $1`,
      [req.params.id],
    )

    // Un comercio en revisión o suspendido no existe para el cliente: enseñarlo
    // con un cartel de "no disponible" es publicidad de algo que no se puede
    // pedir, y en el caso del suspendido además es contarle a todo el mundo que
    // lo sancionamos.
    if (!m || m.status !== 'ACTIVE') {
      res.status(404).json({ error: 'Comercio no encontrado' })
      return
    }

    const disponibilidad = await comprobarDisponibilidad(m.id)
    // 2026-11-15: lo que opinan los clientes, para la ficha del local.
    const resena = await queryOne<{ promedio: number | null; total: number }>(
      `SELECT round(avg(rating)::numeric, 1)::float8 AS promedio, count(*)::int AS total
         FROM merchant_reviews WHERE merchant_id = $1`,
      [m.id],
    )

    res.json({
      id: m.id,
      ratingAvg: resena?.promedio ?? null,
      ratingCount: resena?.total ?? 0,
      name: m.name,
      kind: m.kind,
      address: m.address,
      latitude: Number(m.lat),
      longitude: Number(m.lng),
      logoFileName: m.logo_file_name,
      // 2026-11-17: portada ancha de la ficha del local (migración 101).
      bannerFileName: m.banner_file_name,
      prepMinutes: m.default_prep_minutes,
      // Ciclo 63: el checkout lo usa para decir qué va a pasar. Prometer una
      // preparación que no ocurre es peor que no decir nada.
      immediateDispatch: m.immediate_dispatch,
      // Ciclo 81: con QR_MANUAL el checkout solo ofrece Yape/Plin al QR del
      // local; la tarjeta no existe en ese modo.
      paymentMode: m.payment_mode,
      // Ciclo 92: cómo se calcula la tarifa de servicio (la comisión de la
      // pasarela) que el checkout suma a la comida. `null` en QR manual: no hay
      // pasarela. La app muestra el desglose con esta MISMA fórmula; quien cobra
      // es el servidor, y el monto final de la compra (`foodTotal`) sale de él.
      serviceFee: configTarifa(m.payment_mode),
      deliveryRadiusKm: Number(m.delivery_radius_km),
      // El carrito lo guarda y el checkout lo compara: si cambió y afecta a algo
      // suyo, se responde 409 con el diff en vez de cobrar y avisar después.
      menuVersion: m.menu_version,
      available: disponibilidad,
    })
  } catch (err) {
    console.error('[Merchants] ficha:', err)
    res.status(500).json({ error: 'No pudimos cargar el comercio' })
  }
})

/**
 * Calificaciones públicas de un comercio (catálogo).
 *
 * Paginadas, con el mismo formato que las del panel. Solo comercios ACTIVE.
 * Primer nombre + inicial del apellido —PII de un cliente que no participa en
 * esta relación comercial.
 */
router.get('/merchants/:id/reviews', requireAuth, async (req: Request, res: Response) => {
  const page = Math.max(1, Number(req.query.page) || 1)
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20))
  const offset = (page - 1) * limit

  try {
    // Verificar que el comercio existe y está activo
    const merchant = await queryOne<{ id: string; status: string }>(
      `SELECT id, status FROM merchants WHERE id = $1`,
      [req.params.id],
    )
    if (!merchant || merchant.status !== 'ACTIVE') {
      res.status(404).json({ error: 'Comercio no encontrado' })
      return
    }

    const totalRow = await queryOne<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM merchant_reviews
        WHERE merchant_id = $1`,
      [req.params.id],
    )
    const total = Number(totalRow?.count ?? 0)

    const filas = await query<{
      rating: number
      comment: string | null
      created_at: string
      first_name: string
      last_name: string
    }>(
      `SELECT r.rating, r.comment, r.created_at,
              u.first_name, u.last_name
         FROM merchant_reviews r
         JOIN users u ON u.id = r.client_id
        WHERE r.merchant_id = $1
        ORDER BY r.created_at DESC
        LIMIT $2 OFFSET $3`,
      [req.params.id, limit, offset],
    )

    res.json({
      reviews: filas.map((f) => ({
        rating: f.rating,
        comment: f.comment,
        createdAt: f.created_at,
        clientName: `${f.first_name} ${f.last_name.charAt(0)}.`,
      })),
      total,
      page,
      pages: Math.ceil(total / limit),
    })
  } catch (err) {
    console.error('[Merchants] reviews:', err)
    res.status(500).json({ error: 'No pudimos cargar las calificaciones' })
  }
})

/**
 * Tarifa de delivery estimada para un pedido de comercio.
 *
 * La usa la pantalla de confirmación del cliente para mostrar "Reparto
 * estimado: S/5-7". La tarifa se calcula con el promedio de ofertas aceptadas
 * en la zona, con piso MIN_FEE y respaldo DEFAULT_FEE cuando no hay muestra.
 */
router.get('/merchants/:id/fee-suggestion', requireAuth, async (req: Request, res: Response) => {
  try {
    const m = await queryOne<{
      id: string
      lat: string
      lng: string
      delivery_radius_km: string
      status: string
    }>(
      `SELECT id, lat, lng, delivery_radius_km, status
         FROM merchants WHERE id = $1`,
      [req.params.id],
    )
    if (!m || m.status !== 'ACTIVE') {
      res.status(404).json({ error: 'Comercio no encontrado' })
      return
    }
    // Ciclo 70: con la dirección de entrega ya elegida, la estimación sale de
    // la distancia. El catálogo pregunta antes de elegirla, y ahí sigue
    // cayendo al promedio de la zona.
    const lat = Number(req.query.lat)
    const lng = Number(req.query.lng)
    const entrega =
      Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : undefined

    const suggestedFee = await estimarFeeDelivery(
      {
        lat: Number(m.lat),
        lng: Number(m.lng),
        delivery_radius_km: Number(m.delivery_radius_km),
      },
      entrega,
    )
    res.json({ suggestedFee })
  } catch (err) {
    console.error('[Merchants] fee-suggestion:', err)
    res.status(500).json({ error: 'No pudimos estimar la tarifa' })
  }
})

// ============================================================
// PANEL — lo que escribe el comercio
// ============================================================
// Una sola línea protege todo lo de abajo. Ver `middleware/merchant.ts`.
router.use('/merchant/:merchantId', requireAuth, requireMerchantMember)

/**
 * Los comercios (locales) que maneja quien pregunta. El panel lo pide al entrar.
 *
 * Ciclo 83: además de los suyos por `merchant_users`, todos los locales de los
 * grupos que maneja. `localsInGroup` le dice al panel si el grupo es de uno
 * (invisible) o si tiene que mostrar el selector de local y "Todos los locales".
 */
router.get('/my-merchants', requireAuth, async (req: Request, res: Response) => {
  try {
    const filas = await query<{
      id: string
      name: string
      merchant_role: string | null
      status: string
      group_id: string
      group_name: string
      group_role: string | null
      locales: number
    }>(
      `SELECT m.id, m.name, mu.merchant_role, m.status, g.id AS group_id, g.name AS group_name,
              gu.group_role,
              (SELECT count(*)::int FROM merchants x WHERE x.group_id = g.id) AS locales
         FROM merchants m
         JOIN merchant_groups g ON g.id = m.group_id
         LEFT JOIN merchant_users mu ON mu.merchant_id = m.id AND mu.user_id = $1
         LEFT JOIN group_users gu ON gu.group_id = g.id AND gu.user_id = $1
        WHERE mu.user_id IS NOT NULL OR gu.user_id IS NOT NULL
        ORDER BY g.name, m.name`,
      [req.user!.userId],
    )
    res.json({
      merchants: filas.map((f) => ({
        id: f.id,
        name: f.name,
        // Quien solo es del grupo entra al local como personal: el cobro, el
        // horario y el equipo del local son de su dueño.
        role: f.merchant_role ?? 'STAFF',
        status: f.status,
        groupId: f.group_id,
        groupName: f.group_name,
        groupRole: f.group_role,
        localsInGroup: f.locales,
      })),
    })
  } catch (err) {
    console.error('[Merchants] mis comercios:', err)
    res.status(500).json({ error: 'No pudimos cargar tus comercios' })
  }
})

/** Ficha completa para el panel, con el corte de hoy ya calculado. */
router.get('/merchant/:merchantId', async (req: Request, res: Response) => {
  try {
    const m = await queryOne<Record<string, any>>(
      `SELECT id, name, kind, ruc, phone, address, lat, lng, logo_file_name, banner_file_name, status,
              is_open, paused_until, default_prep_minutes, close_margin_minutes,
              delivery_radius_km, commission_rate, menu_version, yape_phone
         FROM merchants WHERE id = $1`,
      [req.merchant!.id],
    )
    if (!m) {
      res.status(404).json({ error: 'Comercio no encontrado' })
      return
    }

    const disponibilidad = await comprobarDisponibilidad(m.id)

    res.json({
      id: m.id,
      name: m.name,
      kind: m.kind,
      ruc: m.ruc,
      phone: m.phone,
      address: m.address,
      latitude: Number(m.lat),
      longitude: Number(m.lng),
      logoFileName: m.logo_file_name,
      bannerFileName: m.banner_file_name,
      status: m.status,
      isOpen: m.is_open,
      pausedUntil: m.paused_until,
      prepMinutes: m.default_prep_minutes,
      closeMarginMinutes: m.close_margin_minutes,
      deliveryRadiusKm: Number(m.delivery_radius_km),
      commissionRate: Number(m.commission_rate),
      menuVersion: m.menu_version,
      yapePhone: m.yape_phone,
      // El panel lo muestra tal cual: "Cierras 22:00 · Aceptas pedidos hasta
      // 21:25". Que el comercio vea el número real en vez de descubrirlo con un
      // pedido imposible encima.
      available: disponibilidad,
      myRole: req.merchant!.role,
    })
  } catch (err) {
    console.error('[Merchants] panel:', err)
    res.status(500).json({ error: 'No pudimos cargar el comercio' })
  }
})

const datosSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(20).optional(),
  ruc: z.string().trim().length(11).optional(),
  address: z.string().trim().min(5).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  prepMinutes: z.number().int().min(1).max(180).optional(),
  closeMarginMinutes: z.number().int().min(0).max(120).optional(),
  deliveryRadiusKm: z.number().min(0.5).max(30).optional(),
  yapePhone: z.string().trim().max(20).optional(),
})

/**
 * Datos del comercio. Solo el dueño.
 *
 * Lo que NO se puede tocar desde acá, a propósito: `status` (lo decide el
 * admin), `commission_rate` (se pacta en el contrato, no en un formulario) y
 * `payout_ref` (la cuenta donde entra el dinero — cambiarla desde el panel
 * sería el mejor objetivo posible para quien robe una sesión).
 */
router.put('/merchant/:merchantId', requireMerchantOwner, async (req: Request, res: Response) => {
  const parsed = datosSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos inválidos' })
    return
  }
  const d = parsed.data

  const columnas: Record<string, unknown> = {
    name: d.name,
    phone: d.phone,
    ruc: d.ruc,
    address: d.address,
    lat: d.latitude,
    lng: d.longitude,
    default_prep_minutes: d.prepMinutes,
    close_margin_minutes: d.closeMarginMinutes,
    delivery_radius_km: d.deliveryRadiusKm,
    yape_phone: d.yapePhone,
  }
  const sets: string[] = []
  const valores: unknown[] = [req.merchant!.id]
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
    await query(`UPDATE merchants SET ${sets.join(', ')} WHERE id = $1`, valores)
    res.json({ ok: true })
  } catch (err) {
    console.error('[Merchants] actualizar:', err)
    res.status(500).json({ error: 'No pudimos guardar los cambios' })
  }
})

/**
 * Abrir y cerrar. Lo puede hacer quien atiende, no solo el dueño.
 *
 * Cerrar es la herramienta que evita el incumplimiento —"se me acabó todo",
 * "me quedé sin gas"— y ponerla detrás del dueño haría que a las nueve de la
 * noche no la use nadie y el local siga recibiendo pedidos que no puede
 * preparar.
 *
 * Los pedidos ya en cocina NO se tocan: cerrar impide nuevos y nada más.
 */
router.put('/merchant/:merchantId/open', async (req: Request, res: Response) => {
  const parsed = z.object({ isOpen: z.boolean() }).safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Falta el estado' })
    return
  }
  try {
    await query(
      // Abrir limpia una pausa vigente: si alguien aprieta "abrir" es porque ya
      // volvió, y dejar la pausa puesta lo mantendría invisible sin que se
      // entienda por qué.
      `UPDATE merchants
          SET is_open = $2,
              paused_until = CASE WHEN $2 THEN NULL ELSE paused_until END
        WHERE id = $1`,
      [req.merchant!.id, parsed.data.isOpen],
    )
    res.json({ ok: true, isOpen: parsed.data.isOpen })
  } catch (err) {
    console.error('[Merchants] abrir/cerrar:', err)
    res.status(500).json({ error: 'No pudimos cambiar el estado' })
  }
})

/**
 * Pausa temporal: "vuelvo en 30 minutos".
 *
 * Con tope, porque una pausa sin final es un local cerrado que su dueño cree
 * abierto. Vence sola al leerse —no hay barrido— y por eso `paused_until` solo
 * se consulta en el catálogo y en el checkout: ninguna ruta que toque el estado
 * de un pedido lo mira, y así pausarse con pedidos en cocina no puede
 * romperlos.
 */
router.post('/merchant/:merchantId/pause', async (req: Request, res: Response) => {
  const parsed = z
    .object({ minutes: z.number().int().min(0).max(MAX_PAUSE_MINUTES) })
    .safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: `La pausa va de 0 a ${MAX_PAUSE_MINUTES} minutos` })
    return
  }
  const { minutes } = parsed.data
  try {
    const fila = await queryOne<{ paused_until: Date | null }>(
      `UPDATE merchants
          SET paused_until = CASE WHEN $2 = 0 THEN NULL
                                  ELSE now() + make_interval(mins => $2) END
        WHERE id = $1
        RETURNING paused_until`,
      [req.merchant!.id, minutes],
    )
    res.json({ ok: true, pausedUntil: fila?.paused_until ?? null })
  } catch (err) {
    console.error('[Merchants] pausa:', err)
    res.status(500).json({ error: 'No pudimos pausar el comercio' })
  }
})

// ============================================================
// Horario
// ============================================================

router.get('/merchant/:merchantId/hours', async (req: Request, res: Response) => {
  try {
    const filas = await query<{ id: string; weekday: number; opens_at: string; closes_at: string }>(
      `SELECT id, weekday, opens_at::text, closes_at::text
         FROM merchant_hours WHERE merchant_id = $1
        ORDER BY weekday, opens_at`,
      [req.merchant!.id],
    )
    res.json({
      timezone: BUSINESS_TIMEZONE,
      hours: filas.map((f) => ({
        id: f.id,
        weekday: f.weekday,
        opensAt: f.opens_at.slice(0, 5),
        closesAt: f.closes_at.slice(0, 5),
      })),
    })
  } catch (err) {
    console.error('[Merchants] horario:', err)
    res.status(500).json({ error: 'No pudimos cargar el horario' })
  }
})

const HORA = /^([01]\d|2[0-3]):([0-5]\d)$/
const horarioSchema = z.object({
  hours: z
    .array(
      z.object({
        weekday: z.number().int().min(0).max(6),
        opensAt: z.string().regex(HORA),
        closesAt: z.string().regex(HORA),
      }),
    )
    .max(21), // hasta tres franjas por día; más que eso es un error de captura
})

/**
 * El horario se reemplaza entero, no se parchea franja a franja.
 *
 * Editar un horario es mover varias franjas a la vez —"los domingos ahora
 * abrimos de 9 a 2"— y hacerlo con altas y bajas sueltas deja estados
 * intermedios donde el comercio aparece cerrado a media edición. Va en una
 * transacción: o queda el horario nuevo, o queda el viejo.
 */
router.put('/merchant/:merchantId/hours', requireMerchantOwner, async (req: Request, res: Response) => {
  const parsed = horarioSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Horario inválido' })
    return
  }
  const { hours } = parsed.data

  // El CHECK de la tabla lo rechazaría igual, pero un 400 explicado es mejor
  // que un 500 con un error de Postgres: un horario que cruza medianoche se
  // expresa con dos franjas, no con una invertida.
  const invertida = hours.find((h) => h.closesAt <= h.opensAt)
  if (invertida) {
    res.status(400).json({
      error: 'El cierre debe ser posterior a la apertura. Un horario que pasa de medianoche son dos franjas.',
      code: 'franja_invertida',
    })
    return
  }

  try {
    const { withTransaction } = await import('../db')
    await withTransaction(async (client) => {
      await client.query('DELETE FROM merchant_hours WHERE merchant_id = $1', [req.merchant!.id])
      for (const h of hours) {
        await client.query(
          `INSERT INTO merchant_hours (merchant_id, weekday, opens_at, closes_at)
           VALUES ($1, $2, $3, $4)`,
          [req.merchant!.id, h.weekday, h.opensAt, h.closesAt],
        )
      }
    })
    res.json({ ok: true, count: hours.length })
  } catch (err) {
    console.error('[Merchants] guardar horario:', err)
    res.status(500).json({ error: 'No pudimos guardar el horario' })
  }
})

// ============================================================
// Feriados y días especiales (ciclo 83)
// ============================================================
// Mandan sobre el horario semanal ese día. Sin franjas = cerrado todo el día.
// Se guardan por fecha y se reemplazan enteras, igual que el horario.

const DIA = /^\d{4}-\d{2}-\d{2}$/

router.get('/merchant/:merchantId/hour-exceptions', async (req: Request, res: Response) => {
  try {
    const filas = await query<{ day: string; opens_at: string | null; closes_at: string | null; note: string | null }>(
      `SELECT day::text, opens_at::text, closes_at::text, note
         FROM merchant_hour_exceptions
        WHERE merchant_id = $1 AND day >= (now() AT TIME ZONE $2)::date - 7
        ORDER BY day, opens_at NULLS FIRST`,
      [req.merchant!.id, BUSINESS_TIMEZONE],
    )
    const porDia = new Map<string, { day: string; note: string | null; slots: { opensAt: string; closesAt: string }[] }>()
    for (const f of filas) {
      const d = porDia.get(f.day) ?? { day: f.day, note: f.note, slots: [] }
      if (f.opens_at && f.closes_at) d.slots.push({ opensAt: f.opens_at.slice(0, 5), closesAt: f.closes_at.slice(0, 5) })
      d.note = d.note ?? f.note
      porDia.set(f.day, d)
    }
    res.json({ timezone: BUSINESS_TIMEZONE, exceptions: [...porDia.values()] })
  } catch (err) {
    console.error('[Merchants] feriados:', err)
    res.status(500).json({ error: 'No pudimos cargar los días especiales' })
  }
})

const excepcionSchema = z.object({
  note: z.string().trim().max(80).nullish(),
  slots: z.array(z.object({ opensAt: z.string().regex(HORA), closesAt: z.string().regex(HORA) })).max(3),
})

router.put('/merchant/:merchantId/hour-exceptions/:day', requireMerchantOwner, async (req: Request, res: Response) => {
  const day = String(req.params.day)
  const parsed = excepcionSchema.safeParse(req.body)
  if (!DIA.test(day) || !parsed.success) {
    res.status(400).json({ error: 'Día especial inválido' })
    return
  }
  if (parsed.data.slots.some((h) => h.closesAt <= h.opensAt)) {
    res.status(400).json({
      error: 'El cierre debe ser posterior a la apertura. Un horario que pasa de medianoche son dos franjas.',
      code: 'franja_invertida',
    })
    return
  }
  try {
    const { withTransaction } = await import('../db')
    await withTransaction(async (client) => {
      await client.query('DELETE FROM merchant_hour_exceptions WHERE merchant_id = $1 AND day = $2', [req.merchant!.id, day])
      const slots = parsed.data.slots.length ? parsed.data.slots : [null]
      for (const h of slots) {
        await client.query(
          `INSERT INTO merchant_hour_exceptions (merchant_id, day, opens_at, closes_at, note)
           VALUES ($1, $2, $3, $4, $5)`,
          [req.merchant!.id, day, h?.opensAt ?? null, h?.closesAt ?? null, parsed.data.note ?? null],
        )
      }
    })
    res.json({ ok: true })
  } catch (err) {
    console.error('[Merchants] guardar feriado:', err)
    res.status(500).json({ error: 'No pudimos guardar el día especial' })
  }
})

router.delete('/merchant/:merchantId/hour-exceptions/:day', requireMerchantOwner, async (req: Request, res: Response) => {
  const day = String(req.params.day)
  if (!DIA.test(day)) {
    res.status(400).json({ error: 'Fecha inválida' })
    return
  }
  try {
    await query('DELETE FROM merchant_hour_exceptions WHERE merchant_id = $1 AND day = $2', [req.merchant!.id, day])
    res.json({ ok: true })
  } catch (err) {
    console.error('[Merchants] borrar feriado:', err)
    res.status(500).json({ error: 'No pudimos borrar el día especial' })
  }
})

export default router
