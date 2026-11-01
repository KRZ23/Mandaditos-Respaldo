import { Router, Request, Response } from 'express'
import multer from 'multer'
import fs from 'fs/promises'
import { z } from 'zod'
import { despachoInmediatoPorRubro } from '../config/merchants'
import { query, queryOne, withTransaction } from '../db'
import { requireAuth, requireRole } from '../middleware/auth'
import { auditarAdmin } from '../services/adminAudit'
import {
  hashInaccesible,
  emitirInvitacionComercio,
  buscarDuenoComercio,
  pedirContrasenaPanel,
} from '../services/invitacionComercio'
import {
  UPLOADS_DIR,
  DOCUMENT_MAX_BYTES,
  DOCUMENT_MIME_TO_EXT,
  generateDocumentFilename,
  resolveDocumentPath,
  verificarArchivoSubido,
} from '../config/uploads'

// ============================================================
// MANDADITOS SAC - Admin: gestión de comercios/restaurantes (ciclo 44)
// ============================================================
// Rutas para que el PLATFORM_ADMIN pueda dar de alta, aprobar,
// suspender y gestionar documentos de los comercios.
//
// Estas rutas van en un archivo aparte de adminActions.ts porque
// gestionan un dominio diferente (comercios vs mandados/usuarios).

const router = Router()

router.use(requireAuth, requireRole('PLATFORM_ADMIN'))

/** Motivo obligatorio en todas las acciones. */
const motivo = z.string().trim().min(10).max(500)

// Multer para subida de documentos
const storage = multer.diskStorage({
  destination: UPLOADS_DIR,
  filename: (_req, file, cb) => {
    const filename = generateDocumentFilename(file.mimetype)
    if (!filename) {
      cb(new Error('Tipo de archivo no permitido'), '')
      return
    }
    cb(null, filename)
  },
})
const upload = multer({
  storage,
  limits: { fileSize: DOCUMENT_MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    cb(null, file.mimetype in DOCUMENT_MIME_TO_EXT)
  },
})

/** Borra un archivo que multer ya escribió pero que no llegó a tener fila. */
async function descartarArchivo(filename: string): Promise<void> {
  const ruta = resolveDocumentPath(filename)
  if (!ruta) return
  await fs.unlink(ruta).catch(() => {})
}

// ── Listar comercios ──

/**
 * Todos los comercios con su estado y documentos.
 *
 * El admin necesita ver: nombre, tipo, dirección, estado, si tiene
 * todos los documentos y si está activo para vender.
 */
router.get('/merchants', async (req: Request, res: Response) => {
  try {
    const { status, kind } = z
      .object({
        status: z.string().optional(),
        kind: z.string().optional(),
      })
      .parse(req.query)

    const rows = await query(
      `SELECT m.id, m.name, m.kind, m.status, m.address, m.phone,
              m.lat, m.lng, m.delivery_radius_km, m.default_prep_minutes,
              m.created_at,
              -- Documentos requeridos
              (SELECT count(*) FROM merchant_documents md
                WHERE md.merchant_id = m.id AND md.status = 'APPROVED') AS docs_aprobados,
              (SELECT count(*) FROM merchant_documents md
                WHERE md.merchant_id = m.id AND md.status = 'PENDING') AS docs_pendientes,
              (SELECT count(*) FROM merchant_documents md
                WHERE md.merchant_id = m.id AND md.status = 'REJECTED') AS docs_rechazados,
              -- Usuarios asociados
              (SELECT count(*) FROM merchant_users mu
                WHERE mu.merchant_id = m.id) AS usuarios_asociados
         FROM merchants m
        WHERE ($1::text IS NULL OR m.status = $1)
          AND ($2::text IS NULL OR m.kind = $2)
        ORDER BY m.created_at DESC
        LIMIT 100`,
      [status ?? null, kind ?? null],
    )

    res.json(rows)
  } catch (err) {
    console.error('[AdminMerchants] list error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Detalle de un comercio ──

router.get('/merchants/:id', async (req: Request, res: Response) => {
  try {
    const merchantId = String(req.params.id)

    const merchant = await queryOne(
      `SELECT m.*,
              (SELECT json_agg(json_build_object(
                'id', md.id,
                'kind', md.kind,
                'status', md.status,
                'fileName', md.file_name,
                'expiresAt', md.expires_at,
                'createdAt', md.created_at
              ) ORDER BY md.created_at DESC)
              FROM merchant_documents md
              WHERE md.merchant_id = m.id) AS documents,
              (SELECT json_agg(json_build_object(
                'userId', mu.user_id,
                'role', mu.merchant_role,
                'firstName', u.first_name,
                'lastName', u.last_name,
                'email', u.email
              ))
              FROM merchant_users mu
              JOIN users u ON u.id = mu.user_id
              WHERE mu.merchant_id = m.id) AS users
         FROM merchants m
        WHERE m.id = $1`,
      [merchantId],
    )

    if (!merchant) {
      res.status(404).json({ error: 'Comercio no encontrado' })
      return
    }

    res.json(merchant)
  } catch (err) {
    console.error('[AdminMerchants] detail error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Crear comercio ──

/**
 * Alta de un nuevo comercio.
 *
 * Crea el registro básico. El admin después le asigna documentos
 * y usuarios asociados.
 */
router.post('/merchants', async (req: Request, res: Response) => {
  try {
    const data = z
      .object({
        name: z.string().trim().min(2).max(100),
        kind: z.enum(['RESTAURANTE', 'BODEGA', 'LICORERIA', 'FARMACIA', 'OTRO']),
        address: z.string().trim().min(5).max(200),
        phone: z.string().trim().min(8).max(20).optional(),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        deliveryRadiusKm: z.number().min(1).max(15).default(5),
        defaultPrepMinutes: z.number().min(5).max(120).default(30),
        reason: motivo,
      })
      .parse(req.body)

    const result = await queryOne<{ id: string }>(
      // `immediate_dispatch` se deriva del rubro al crear: lo que no tiene
      // cocina despacha de inmediato. Sin esto, un comercio nuevo nacía con el
      // valor por defecto (false) y quedaba fuera del pedido rápido; la siembra
      // de la migración solo alcanzó a los que ya existían.
      `INSERT INTO merchants (
        name, kind, address, phone, lat, lng,
        delivery_radius_km, default_prep_minutes, status, immediate_dispatch
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'PENDING_REVIEW', $9)
      RETURNING id`,
      [
        data.name,
        data.kind,
        data.address,
        data.phone ?? null,
        data.lat,
        data.lng,
        data.deliveryRadiusKm,
        data.defaultPrepMinutes,
        despachoInmediatoPorRubro(data.kind),
      ],
    )

    await auditarAdmin({
      adminId: req.user!.userId,
      action: 'MERCHANT_CREATED',
      targetType: 'MERCHANT',
      targetId: result!.id,
      reason: data.reason,
      snapshot: data,
    })

    res.status(201).json({ id: result!.id, status: 'PENDING_REVIEW' })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[AdminMerchants] create error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Crear comercio + usuario en una sola transacción ──

/**
 * Alta completa: crea el usuario con rol MERCHANT, el comercio,
 * los vínculos en merchant_users y los horarios por defecto.
 *
 * El admin define todo en un solo paso desde la pantalla de admin.
 *
 * El dueño recibe un enlace para crear SU contraseña, y es la única forma de
 * entrar. La que escribe el admin se acepta (la versión 4 de la app todavía la
 * manda) pero se IGNORA: el campo la ocultaba sin forma de verla ni repetirla,
 * el teclado podía cambiarle la primera letra, y el primer comercio dado de
 * alta así recibió 401 en el panel. Además, el admin no tiene por qué conocer
 * la contraseña de nadie: es la regla del ciclo 85 para los repartidores.
 */
router.post('/merchants/create-with-user', async (req: Request, res: Response) => {
  try {
    const data = z
      .object({
        // Datos del comercio
        merchantName: z.string().trim().min(2).max(100),
        kind: z.enum(['RESTAURANTE', 'BODEGA', 'LICORERIA', 'FARMACIA', 'OTRO']),
        address: z.string().trim().min(5).max(200),
        phone: z.string().trim().min(8).max(20).optional(),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        deliveryRadiusKm: z.number().min(1).max(15).default(5),
        defaultPrepMinutes: z.number().min(5).max(120).default(30),
        // Datos del usuario
        email: z.string().trim().toLowerCase().pipe(z.string().email()),
        // Ignorada: ver arriba. Se sigue aceptando para no romper la v4.
        password: z.string().max(100).optional(),
        firstName: z.string().trim().min(1).max(100),
        lastName: z.string().trim().min(1).max(100),
        userPhone: z.string().trim().min(8).max(20).optional(),
        // Horarios (opcional, default 08:00-22:00 todos los días)
        opensAt: z.string().regex(/^\d{2}:\d{2}$/).default('08:00'),
        closesAt: z.string().regex(/^\d{2}:\d{2}$/).default('22:00'),
        // Auditoría
        reason: motivo,
        // 2026-11-01. El correo ya tiene cuenta (casi siempre de cliente): el
        // admin confirmó que esa persona es la dueña. Se le liga el comercio en
        // vez de crear otra cuenta, que con el mismo correo es imposible.
        linkExistingUser: z.boolean().default(false),
      })
      .parse(req.body)

    const existente = await queryOne<{
      id: string
      role: string
      first_name: string
      last_name: string
      account_status: string
      sin_verificar: boolean
      sin_contrasena: boolean
    }>(
      `SELECT id, role, first_name, last_name, account_status,
              (email_verification_required AND email_verified_at IS NULL) AS sin_verificar,
              (password_hash IS NULL) AS sin_contrasena
         FROM users WHERE lower(email) = $1 AND deleted_at IS NULL`,
      [data.email],
    )
    if (existente) {
      const nombre = `${existente.first_name} ${existente.last_name}`.trim()
      if (existente.role === 'PLATFORM_ADMIN') {
        res.status(409).json({ error: 'Ese correo es de una cuenta de administración', code: 'email_taken' })
        return
      }
      // Sin verificar: el barrido la borra a los 7 días y un registro nuevo con
      // ese correo reescribe la fila. No se le puede colgar un comercio.
      if (existente.sin_verificar) {
        res.status(409).json({
          error: `${nombre} todavía no verificó su correo. Pídele que termine el registro en la app y vuelve a intentarlo.`,
          code: 'cuenta_sin_verificar',
        })
        return
      }
      if (existente.account_status === 'SUSPENDED') {
        res.status(409).json({ error: `La cuenta de ${nombre} está suspendida`, code: 'cuenta_suspendida' })
        return
      }
      if (!data.linkExistingUser) {
        // El panel pregunta y, si el admin confirma, repite con `linkExistingUser`.
        res.status(409).json({
          error: `Ese correo ya tiene una cuenta (${nombre}). ¿Es la dueña del comercio?`,
          code: 'cuenta_existente',
          userId: existente.id,
          nombre,
          role: existente.role,
          // Plan 90: entra a la app solo con Google. Al vincularla se le manda la
          // invitación para que cree su contraseña del panel web.
          sinContrasena: existente.sin_contrasena,
        })
        return
      }
    }

    const result = await withTransaction(async (client) => {
      // 1. La cuenta del dueño: la que ya existe, o una nueva con rol MERCHANT.
      // La que ya existe conserva su rol, su contraseña y su historial: el panel
      // decide por `merchant_users`, no por el rol, y desde la app puede pasar a
      // modo comercio cuando quiera.
      const user = existente
        ? { id: existente.id }
        : await client.query<{ id: string }>(
            // Una contraseña que nadie conoce: entra con el enlace.
            // `invited_at` (ciclo 85): la cuenta la creó el panel y su dueño
            // todavía no eligió contraseña. `resetPassword()` escribe `activated_at`.
            `INSERT INTO users (email, password_hash, first_name, last_name, phone, role,
                                account_status, invited_by, invited_at)
             VALUES ($1, $2, $3, $4, $5, 'MERCHANT', 'ACTIVE', $6, now())
             RETURNING id`,
            [data.email, await hashInaccesible(), data.firstName, data.lastName,
             data.userPhone ?? null, req.user!.userId],
          ).then((r) => r.rows[0])

      // 2. Crear comercio
      const merchant = await client.query<{ id: string }>(
        // `immediate_dispatch` se deriva del rubro al crear: lo que no tiene
        // cocina despacha de inmediato. Sin esto, un comercio nuevo nacía con el
        // valor por defecto (false) y quedaba fuera del pedido rápido; la siembra
        // de la migración solo alcanzó a los que ya existían.
        `INSERT INTO merchants (
          name, kind, address, phone, lat, lng,
          delivery_radius_km, default_prep_minutes, status, immediate_dispatch
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ACTIVE', $9)
        RETURNING id`,
        [
          data.merchantName, data.kind, data.address, data.phone ?? null,
          data.lat, data.lng, data.deliveryRadiusKm, data.defaultPrepMinutes,
          despachoInmediatoPorRubro(data.kind),
        ],
      ).then((r) => r.rows[0])

      // 3. Vincular usuario al comercio
      await client.query(
        `INSERT INTO merchant_users (merchant_id, user_id, merchant_role, is_on_call)
         VALUES ($1, $2, 'OWNER', true)`,
        [merchant.id, user.id],
      )

      // 4. Horarios por defecto (todos los días)
      await client.query(
        `INSERT INTO merchant_hours (merchant_id, weekday, opens_at, closes_at)
         SELECT $1, d, $2::time, $3::time
         FROM generate_series(0, 6) AS d`,
        [merchant.id, data.opensAt, data.closesAt],
      )

      return { merchantId: merchant.id, userId: user.id }
    })

    await auditarAdmin({
      adminId: req.user!.userId,
      action: 'MERCHANT_CREATED',
      targetType: 'MERCHANT',
      targetId: result.merchantId,
      reason: data.reason,
      snapshot: {
        ...data,
        password: undefined,
        userId: result.userId,
        cuentaExistente: Boolean(existente),
      },
    })

    // Una cuenta que ya existía y tiene contraseña entra al panel con ella: no
    // hace falta invitación. La que solo entra con Google (plan 90) no tiene con
    // qué entrar al panel web: se le manda a SU correo el enlace para crearla
    // —sin devolvérselo al admin, ver `pedirContrasenaPanel`—. Así ningún dueño
    // queda sin forma de entrar.
    // Después del COMMIT: el token apunta a un usuario que tiene que existir.
    // Si el correo de un dueño nuevo no sale, el admin comparte el enlace.
    const invitation = existente
      ? null
      : await emitirInvitacionComercio({
          id: result.userId,
          email: data.email,
          first_name: data.firstName,
          merchant_name: data.merchantName,
        })
    const correoContrasena =
      existente?.sin_contrasena
        ? await pedirContrasenaPanel({
            id: result.userId,
            email: data.email,
            first_name: existente.first_name,
            merchant_name: data.merchantName,
          })
        : null

    res.status(201).json({
      merchantId: result.merchantId,
      userId: result.userId,
      status: 'ACTIVE',
      invitation,
      linkedExistingUser: Boolean(existente),
      // Solo con una cuenta vinculada sin contraseña: si se le mandó el correo
      // para crear la del panel. Si falló, que use "¿Olvidaste tu contraseña?".
      panelPasswordEmailSent: correoContrasena?.emailSent ?? null,
    })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[AdminMerchants] create-with-user error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Enlace nuevo para el dueño ──

/**
 * Otro enlace para que el dueño cree su contraseña, si el primero venció o no
 * le llegó.
 *
 * SOLO con la invitación pendiente, igual que el de repartidores: si el admin
 * pudiera pedirlo siempre, podría fijar la contraseña de un comercio activo y
 * entrar como él. Ya activa, la cuenta se recupera con "Olvidé mi contraseña",
 * que va al correo del dueño.
 */
router.post('/merchants/:id/invitation', async (req: Request, res: Response) => {
  const parsed = z.object({ reason: motivo }).safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.errors[0].message })
    return
  }

  try {
    const merchantId = String(req.params.id)
    const dueno = await buscarDuenoComercio(merchantId)
    if (!dueno) {
      res.status(404).json({ error: 'Ese comercio no tiene dueño con cuenta' })
      return
    }
    if (!dueno.invited_at) {
      res.status(409).json({
        error: 'Esta cuenta no la creó el panel: se recupera con "Olvidé mi contraseña"',
        code: 'not_invited',
      })
      return
    }
    if (dueno.activated_at) {
      res.status(409).json({
        error: 'Ya creó su contraseña. Si la olvidó, que use "Olvidé mi contraseña" en el panel',
        code: 'already_active',
      })
      return
    }

    await auditarAdmin({
      adminId: req.user!.userId,
      action: 'MERCHANT_INVITE_RENEWED',
      targetType: 'MERCHANT',
      targetId: merchantId,
      reason: parsed.data.reason,
      snapshot: { userId: dueno.id },
    })
    res.json({ invitation: await emitirInvitacionComercio(dueno) })
  } catch (err) {
    console.error('[AdminMerchants] renovar invitación error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Actualizar comercio ──

router.put('/merchants/:id', async (req: Request, res: Response) => {
  try {
    const merchantId = String(req.params.id)
    const data = z
      .object({
        name: z.string().trim().min(2).max(100).optional(),
        kind: z.enum(['RESTAURANTE', 'BODEGA', 'LICORERIA', 'FARMACIA', 'OTRO']).optional(),
        address: z.string().trim().min(5).max(200).optional(),
        phone: z.string().trim().min(8).max(20).optional(),
        lat: z.number().min(-90).max(90).optional(),
        lng: z.number().min(-180).max(180).optional(),
        deliveryRadiusKm: z.number().min(1).max(15).optional(),
        defaultPrepMinutes: z.number().min(5).max(120).optional(),
        reason: motivo,
      })
      .parse(req.body)

    // Construir UPDATE dinámico
    const updates: string[] = []
    const values: unknown[] = []
    let paramIndex = 1

    if (data.name !== undefined) {
      updates.push(`name = $${paramIndex++}`)
      values.push(data.name)
    }
    if (data.kind !== undefined) {
      updates.push(`kind = $${paramIndex++}`)
      values.push(data.kind)
    }
    if (data.address !== undefined) {
      updates.push(`address = $${paramIndex++}`)
      values.push(data.address)
    }
    if (data.phone !== undefined) {
      updates.push(`phone = $${paramIndex++}`)
      values.push(data.phone)
    }
    if (data.lat !== undefined) {
      updates.push(`lat = $${paramIndex++}`)
      values.push(data.lat)
    }
    if (data.lng !== undefined) {
      updates.push(`lng = $${paramIndex++}`)
      values.push(data.lng)
    }
    if (data.deliveryRadiusKm !== undefined) {
      updates.push(`delivery_radius_km = $${paramIndex++}`)
      values.push(data.deliveryRadiusKm)
    }
    if (data.defaultPrepMinutes !== undefined) {
      updates.push(`default_prep_minutes = $${paramIndex++}`)
      values.push(data.defaultPrepMinutes)
    }

    if (updates.length === 0) {
      res.status(400).json({ error: 'No hay campos para actualizar' })
      return
    }

    values.push(merchantId)
    const result = await queryOne<{ id: string }>(
      `UPDATE merchants SET ${updates.join(', ')}
       WHERE id = $${paramIndex}
       RETURNING id`,
      values,
    )

    if (!result) {
      res.status(404).json({ error: 'Comercio no encontrado' })
      return
    }

    await auditarAdmin({
      adminId: req.user!.userId,
      action: 'MERCHANT_UPDATED',
      targetType: 'MERCHANT',
      targetId: merchantId,
      reason: data.reason,
      snapshot: data,
    })

    res.json({ success: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[AdminMerchants] update error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Aprobar comercio ──

/**
 * Aprobar un comercio para que pueda vender.
 *
 * Documentos opcionales por ahora (ciclo 62). Cuando se regularice,
 * se volverá a exigir RUC + licencia.
 */
router.post('/merchants/:id/approve', async (req: Request, res: Response) => {
  try {
    const merchantId = String(req.params.id)
    const { reason } = z.object({ reason: motivo }).parse(req.body)

    const merchant = await queryOne<{ status: string }>(
      'SELECT status FROM merchants WHERE id = $1',
      [merchantId],
    )
    if (!merchant) {
      res.status(404).json({ error: 'Comercio no encontrado' })
      return
    }
    if (merchant.status === 'ACTIVE') {
      res.status(409).json({ error: 'El comercio ya está activo' })
      return
    }

    // Documentos opcionales: solo info, no bloquea
    const docs = await query<{ kind: string; status: string }>(
      `SELECT kind, status FROM merchant_documents
       WHERE merchant_id = $1 AND kind IN ('RUC', 'LICENCIA_FUNCIONAMIENTO')`,
      [merchantId],
    )
    const docsAprobados = docs.filter((d) => d.status === 'APPROVED').map((d) => d.kind)
    const docsPendientes = docs.filter((d) => d.status === 'PENDING').map((d) => d.kind)
    const faltan: string[] = []
    if (!docsAprobados.includes('RUC')) faltan.push('RUC')
    if (!docsAprobados.includes('LICENCIA_FUNCIONAMIENTO')) faltan.push('Licencia de funcionamiento')

    await query("UPDATE merchants SET status = 'ACTIVE' WHERE id = $1", [merchantId])

    await auditarAdmin({
      adminId: req.user!.userId,
      action: 'MERCHANT_APPROVED',
      targetType: 'MERCHANT',
      targetId: merchantId,
      reason,
      snapshot: { ...merchant, docsAprobados, docsPendientes, docsFaltantes: faltan },
    })

    // Responder con info de docs (no bloquea)
    res.json({
      success: true,
      ...(faltan.length > 0 ? { warning: `Documentos pendientes: ${faltan.join(', ')}` } : {}),
    })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[AdminMerchants] approve error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Suspender comercio ──

router.post('/merchants/:id/suspend', async (req: Request, res: Response) => {
  try {
    const merchantId = String(req.params.id)
    const { reason } = z.object({ reason: motivo }).parse(req.body)

    const merchant = await queryOne<{ status: string }>(
      'SELECT status FROM merchants WHERE id = $1',
      [merchantId],
    )
    if (!merchant) {
      res.status(404).json({ error: 'Comercio no encontrado' })
      return
    }
    if (merchant.status === 'SUSPENDED') {
      res.status(409).json({ error: 'El comercio ya está suspendido' })
      return
    }

    await query("UPDATE merchants SET status = 'SUSPENDED' WHERE id = $1", [merchantId])

    await auditarAdmin({
      adminId: req.user!.userId,
      action: 'MERCHANT_SUSPENDED',
      targetType: 'MERCHANT',
      targetId: merchantId,
      reason,
      snapshot: merchant,
    })

    res.json({ success: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[AdminMerchants] suspend error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Reactivar comercio ──

router.post('/merchants/:id/restore', async (req: Request, res: Response) => {
  try {
    const merchantId = String(req.params.id)
    const { reason } = z.object({ reason: motivo }).parse(req.body)

    const merchant = await queryOne<{ status: string }>(
      'SELECT status FROM merchants WHERE id = $1',
      [merchantId],
    )
    if (!merchant) {
      res.status(404).json({ error: 'Comercio no encontrado' })
      return
    }
    if (merchant.status === 'ACTIVE') {
      res.status(409).json({ error: 'El comercio ya está activo' })
      return
    }

    await query("UPDATE merchants SET status = 'ACTIVE' WHERE id = $1", [merchantId])

    await auditarAdmin({
      adminId: req.user!.userId,
      action: 'MERCHANT_RESTORED',
      targetType: 'MERCHANT',
      targetId: merchantId,
      reason,
      snapshot: merchant,
    })

    res.json({ success: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[AdminMerchants] restore error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Documentos del comercio ──

/**
 * Documentos de un comercio.
 *
 * Tipos: RUC, LICENCIA_FUNCIONAMIENTO, CARNE_SANITARIO, OTRO
 * Estados: PENDING, APPROVED, REJECTED
 */
router.get('/merchants/:id/documents', async (req: Request, res: Response) => {
  try {
    const merchantId = String(req.params.id)

    const docs = await query(
      `SELECT id, kind, status, file_name, expires_at, reject_reason,
              reviewed_by, reviewed_at, created_at
         FROM merchant_documents
        WHERE merchant_id = $1
        ORDER BY created_at DESC`,
      [merchantId],
    )

    res.json(docs)
  } catch (err) {
    console.error('[AdminMerchants] documents error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * Aprobar un documento del comercio.
 *
 * Al aprobar el último documento requerido, el comercio se activa solo.
 */
router.post('/merchants/:merchantId/documents/:docId/approve', async (req: Request, res: Response) => {
  try {
    const { merchantId, docId } = z
      .object({
        merchantId: z.string().uuid(),
        docId: z.string().uuid(),
      })
      .parse(req.params)
    const { reason } = z.object({ reason: motivo }).parse(req.body)

    const doc = await queryOne<{ id: string; kind: string; status: string }>(
      `SELECT id, kind, status FROM merchant_documents
       WHERE id = $1 AND merchant_id = $2`,
      [docId, merchantId],
    )
    if (!doc) {
      res.status(404).json({ error: 'Documento no encontrado' })
      return
    }
    if (doc.status === 'APPROVED') {
      res.status(409).json({ error: 'El documento ya está aprobado' })
      return
    }

    await query(
      `UPDATE merchant_documents
       SET status = 'APPROVED', reviewed_by = $1, reviewed_at = now(), reject_reason = NULL
       WHERE id = $2`,
      [req.user!.userId, docId],
    )

    await auditarAdmin({
      adminId: req.user!.userId,
      action: 'MERCHANT_DOC_APPROVED',
      targetType: 'DOCUMENT',
      targetId: docId,
      reason,
      snapshot: doc,
    })

    // Verificar si se pueden activar todos los documentos requeridos
    const docsAprobados = await query<{ kind: string }>(
      `SELECT kind FROM merchant_documents
       WHERE merchant_id = $1 AND status = 'APPROVED'
         AND kind IN ('RUC', 'LICENCIA_FUNCIONAMIENTO')`,
      [merchantId],
    )
    const kinds = docsAprobados.map((d) => d.kind)

    if (kinds.includes('RUC') && kinds.includes('LICENCIA_FUNCIONAMIENTO')) {
      // Verificar que el comercio esté pendiente
      const merchant = await queryOne<{ status: string }>(
        "SELECT status FROM merchants WHERE id = $1 AND status = 'PENDING'",
        [merchantId],
      )
      if (merchant) {
        await query("UPDATE merchants SET status = 'ACTIVE' WHERE id = $1", [merchantId])
        console.log(`[AdminMerchants] Comercio ${merchantId} activado automáticamente tras aprobar documentos`)
      }
    }

    res.json({ success: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[AdminMerchants] approve doc error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * Rechazar un documento del comercio.
 *
 * El comercio pasa a PENDING_REVIEW y debe subir uno nuevo.
 */
router.post('/merchants/:merchantId/documents/:docId/reject', async (req: Request, res: Response) => {
  try {
    const { merchantId, docId } = z
      .object({
        merchantId: z.string().uuid(),
        docId: z.string().uuid(),
      })
      .parse(req.params)
    const { reason } = z.object({ reason: motivo }).parse(req.body)

    const doc = await queryOne<{ id: string; kind: string; status: string }>(
      `SELECT id, kind, status FROM merchant_documents
       WHERE id = $1 AND merchant_id = $2`,
      [docId, merchantId],
    )
    if (!doc) {
      res.status(404).json({ error: 'Documento no encontrado' })
      return
    }
    if (doc.status === 'REJECTED') {
      res.status(409).json({ error: 'El documento ya está rechazado' })
      return
    }

    await query(
      `UPDATE merchant_documents
       SET status = 'REJECTED', reviewed_by = $1, reviewed_at = now(), reject_reason = $2
       WHERE id = $3`,
      [req.user!.userId, reason, docId],
    )

    // Si el comercio estaba activo, suspensionarlo
    const merchant = await queryOne<{ status: string }>(
      "SELECT status FROM merchants WHERE id = $1 AND status = 'ACTIVE'",
      [merchantId],
    )
    if (merchant) {
      await query("UPDATE merchants SET status = 'SUSPENDED' WHERE id = $1", [merchantId])
      console.log(`[AdminMerchants] Comercio ${merchantId} suspendido por documento rechazado`)
    }

    await auditarAdmin({
      adminId: req.user!.userId,
      action: 'MERCHANT_DOC_REJECTED',
      targetType: 'DOCUMENT',
      targetId: docId,
      reason,
      snapshot: doc,
    })

    res.json({ success: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[AdminMerchants] reject doc error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Subir documento (admin sube por el comercio) ──

/**
 * El admin sube documentos del comercio.
 *
 * Mismo patrón que documentos del repartidor (ciclo 39), pero el admin
 * es quien sube porque el comercio aún no tiene panel web.
 */
router.post(
  '/merchants/:id/documents',
  requireAuth,
  requireRole('PLATFORM_ADMIN'),
  upload.single('file'),
  async (req: Request, res: Response) => {
    try {
      const merchantId = String(req.params.id)
      const { kind, expiresAt } = z
        .object({
          kind: z.enum(['RUC', 'LICENCIA_FUNCIONAMIENTO', 'CARNE_SANITARIO', 'OTRO']),
          expiresAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        })
        .parse(req.body)

      if (!req.file) {
        res.status(400).json({ error: 'Falta el archivo' })
        return
      }

      // Verificar que el comercio existe
      const merchant = await queryOne<{ id: string }>(
        'SELECT id FROM merchants WHERE id = $1',
        [merchantId],
      )
      if (!merchant) {
        await descartarArchivo(req.file.filename)
        res.status(404).json({ error: 'Comercio no encontrado' })
        return
      }

      // Verificar que el archivo sea válido
      const ruta = resolveDocumentPath(req.file.filename)
      if (!ruta || !(await verificarArchivoSubido(ruta, req.file.mimetype))) {
        if (ruta) await descartarArchivo(req.file.filename)
        res.status(400).json({ error: 'Ese archivo no es una imagen ni un PDF válido' })
        return
      }

      // Licencia y carné necesitan fecha de vencimiento
      if ((kind === 'LICENCIA_FUNCIONAMIENTO' || kind === 'CARNE_SANITARIO') && !expiresAt) {
        await descartarArchivo(req.file.filename)
        res.status(400).json({ error: 'La licencia y el carné necesitan fecha de vencimiento' })
        return
      }
      if (expiresAt && expiresAt <= new Date().toISOString().slice(0, 10)) {
        await descartarArchivo(req.file.filename)
        res.status(400).json({ error: 'Ese documento ya está vencido' })
        return
      }

      // Re-subir el mismo tipo reemplaza lo anterior
      await query(
        `UPDATE merchant_documents SET status = 'REJECTED', reject_reason = 'Reemplazado por el admin'
         WHERE merchant_id = $1 AND kind = $2 AND status <> 'REJECTED'`,
        [merchantId, kind],
      )

      const fila = await queryOne<{ id: string }>(
        `INSERT INTO merchant_documents (merchant_id, kind, file_name, expires_at, status, reviewed_by, reviewed_at)
         VALUES ($1, $2, $3, $4, 'PENDING', $5, now())
         RETURNING id`,
        [merchantId, kind, req.file.filename, expiresAt ?? null, req.user!.userId],
      )

      await auditarAdmin({
        adminId: req.user!.userId,
        action: 'MERCHANT_DOC_UPLOADED',
        targetType: 'DOCUMENT',
        targetId: fila!.id,
        reason: `Documento ${kind} subido por el admin`,
        snapshot: { merchantId, kind, fileName: req.file.filename },
      })

      res.status(201).json({ id: fila!.id, kind, status: 'PENDING' })
    } catch (err) {
      if (req.file) await descartarArchivo(req.file.filename)
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: err.errors[0].message })
        return
      }
      console.error('[AdminMerchants] upload doc error:', err)
      res.status(500).json({ error: 'Internal server error' })
    }
  },
)

export default router
