import { Router, Request, Response } from 'express'
import multer from 'multer'
import fs from 'fs/promises'
import { z } from 'zod'
import { query, queryOne } from '../db'
import { requireAuth, requireRole } from '../middleware/auth'
import { notifyUser, notifyAdmins } from '../services/notifications'
import { auditarAdmin } from '../services/adminAudit'
import {
  UPLOADS_DIR,
  DOCUMENT_MAX_BYTES,
  DOCUMENT_MIME_TO_EXT,
  generateDocumentFilename,
  resolveDocumentPath,
  verificarArchivoSubido,
} from '../config/uploads'

// ============================================================
// MANDADITOS SAC - Documentos del repartidor (ciclo 39)
// ============================================================
// El DS 006-2025-MTC exige licencia y SOAT vigentes para repartir (ver
// `plan/33`). Hasta acá no se comprobaba ninguno: cualquiera que se registrara
// podía ponerse en línea y aceptar mandados.
//
// Dos lados: el repartidor sube y ve lo suyo; el admin revisa y aprueba. Un
// documento aprobado con fecha de vencimiento se vigila solo (`documentSweep`).

const router = Router()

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

// Ciclo 77: REGISTRO_MTC es la constancia de inscripción del D.S. 006-2025-MTC. No vence.
const KINDS = ['DNI', 'LICENCIA', 'SOAT', 'TARJETA_PROPIEDAD', 'REGISTRO_MTC'] as const

// ── Lado del repartidor ──

/** Lo que tengo subido y en qué estado está. */
router.get(
  '/documents/mine',
  requireAuth,
  requireRole('DRIVER'),
  async (req: Request, res: Response) => {
    try {
      const rows = await query(
        // 2026-11-12: uno por tipo. El vigente si hay; si no, el último rechazado,
        // para que el repartidor vea POR QUÉ se lo rechazaron. Antes los
        // rechazados no salían y el papel aparecía como "falta subirlo".
        `SELECT DISTINCT ON (kind) id, kind, status, expires_at, reject_reason, created_at, reviewed_at,
                (expires_at IS NOT NULL AND expires_at < current_date) AS vencido
           FROM driver_documents
          WHERE driver_id = $1
          ORDER BY kind, (status <> 'REJECTED') DESC, created_at DESC`,
        [req.user!.userId],
      )
      const cuenta = await queryOne<{ account_status: string }>(
        'SELECT account_status FROM users WHERE id = $1',
        [req.user!.userId],
      )
      // Qué le falta, dicho en claro: una lista de tipos es más útil que
      // hacerle comparar contra los que ya subió.
      const subidos = new Set(rows.map((r) => (r as { kind: string }).kind))
      res.json({
        accountStatus: cuenta?.account_status ?? 'ACTIVE',
        documents: rows,
        missing: KINDS.filter((k) => !subidos.has(k)),
      })
    } catch (err) {
      console.error('[Docs] mine error:', err)
      res.status(500).json({ error: 'Internal server error' })
    }
  },
)

router.post(
  '/documents',
  requireAuth,
  requireRole('DRIVER'),
  upload.single('file'),
  async (req: Request, res: Response) => {
    try {
      const { kind, expiresAt } = z
        .object({
          kind: z.enum(KINDS),
          // La licencia y el SOAT vencen; el DNI no, para este uso.
          expiresAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        })
        .parse(req.body)

      if (!req.file) {
        res.status(400).json({ error: 'Falta el archivo' })
        return
      }

      // El `Content-Type` lo pone quien sube, así que no prueba nada: se
      // comprueban los primeros bytes, que sí. Si mintió, el archivo ya está
      // borrado cuando esto devuelve false.
      const ruta = resolveDocumentPath(req.file.filename)
      if (!ruta || !(await verificarArchivoSubido(ruta, req.file.mimetype))) {
        if (ruta) await descartarArchivo(req.file.filename)
        res.status(400).json({ error: 'Ese archivo no es una imagen ni un PDF válido' })
        return
      }
      if ((kind === 'LICENCIA' || kind === 'SOAT') && !expiresAt) {
        await descartarArchivo(req.file.filename)
        res.status(400).json({ error: 'La licencia y el SOAT necesitan fecha de vencimiento' })
        return
      }
      if (expiresAt && expiresAt <= new Date().toISOString().slice(0, 10)) {
        await descartarArchivo(req.file.filename)
        res.status(400).json({ error: 'Ese documento ya está vencido' })
        return
      }

      // Re-subir el mismo tipo reemplaza lo anterior: el índice parcial solo
      // admite uno vigente, y quien vuelve a subir es porque el anterior ya no
      // sirve —venció, o se lo rechazaron—.
      await query(
        `UPDATE driver_documents SET status = 'REJECTED', reject_reason = 'Reemplazado por el repartidor'
          WHERE driver_id = $1 AND kind = $2 AND status <> 'REJECTED'`,
        [req.user!.userId, kind],
      )

      const fila = await queryOne<{ id: string }>(
        `INSERT INTO driver_documents (driver_id, kind, file_name, expires_at)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [req.user!.userId, kind, req.file.filename, expiresAt ?? null],
      )

      // Ciclo 43: el equipo se entera en el momento. Sin esto, un documento
      // recién subido solo se descubre si a alguien se le ocurre abrir el panel,
      // y mientras tanto el repartidor está bloqueado esperando a que pase algo
      // que nadie sabe que tiene que pasar.
      notifyAdmins(
        'Documento por revisar',
        `${req.user!.email} subió su ${kind.toLowerCase()}.`,
        { type: 'admin_document_uploaded', documentId: fila?.id },
      ).catch(() => {})

      res.status(201).json({ id: fila?.id, kind, status: 'PENDING' })
    } catch (err) {
      // El archivo ya está en disco cuando llega acá, así que cualquier salida
      // que no cree la fila tiene que llevárselo.
      if (req.file) await descartarArchivo(req.file.filename)
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: err.errors[0].message })
        return
      }
      console.error('[Docs] upload error:', err)
      res.status(500).json({ error: 'Internal server error' })
    }
  },
)

/**
 * Borra un archivo que multer ya escribió pero que no llegó a tener fila.
 *
 * Multer guarda ANTES de que el handler valide: para cuando se comprueba que
 * falta la fecha de vencimiento, el archivo ya está en disco. Sin esto, cada
 * intento rechazado deja un documento de identidad huérfano en `uploads/`, sin
 * nada en la base que diga de quién es ni que permita borrarlo después.
 *
 * Se descubrió al limpiar los datos de la verificación del ciclo 39: quedaban
 * dos archivos que ninguna fila mencionaba.
 */
async function descartarArchivo(filename: string): Promise<void> {
  const ruta = resolveDocumentPath(filename)
  if (!ruta) return
  await fs.unlink(ruta).catch(() => {})
}

/**
 * Sirve el archivo. Solo su dueño o un admin.
 *
 * Nunca por URL pública, igual que los recibos del ciclo 28 — y acá con más
 * motivo, porque esto son documentos de identidad.
 */
router.get('/documents/:id/file', requireAuth, async (req: Request, res: Response) => {
  try {
    const doc = await queryOne<{ driver_id: string; file_name: string }>(
      'SELECT driver_id, file_name FROM driver_documents WHERE id = $1',
      [req.params.id],
    )
    if (!doc) {
      res.status(404).json({ error: 'No existe' })
      return
    }
    const esDueno = doc.driver_id === req.user!.userId
    const esAdmin = req.user!.role === 'PLATFORM_ADMIN'
    if (!esDueno && !esAdmin) {
      res.status(403).json({ error: 'No es tuyo' })
      return
    }

    const ruta = resolveDocumentPath(doc.file_name)
    if (!ruta) {
      res.status(404).json({ error: 'No existe' })
      return
    }
    res.setHeader('Cache-Control', 'private, no-store')
    res.sendFile(ruta, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'No existe' })
    })
  } catch (err) {
    console.error('[Docs] file error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ── Lado del admin ──

router.use('/admin/documents', requireAuth, requireRole('PLATFORM_ADMIN'))

/** La bandeja de revisión. */
router.get('/admin/documents/pending', async (_req: Request, res: Response) => {
  try {
    const rows = await query(
      `SELECT d.id, d.kind, d.expires_at, d.created_at,
              u.id AS driver_id, u.first_name || ' ' || u.last_name AS repartidor,
              u.phone, u.vehicle_plate, u.account_status
         FROM driver_documents d
         JOIN users u ON u.id = d.driver_id
        WHERE d.status = 'PENDING'
        ORDER BY d.created_at`,
    )
    res.json(rows)
  } catch (err) {
    console.error('[Docs] pending error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

const motivo = z.string().trim().min(10).max(500)

router.post('/admin/documents/:id/approve', async (req: Request, res: Response) => {
  try {
    const docId = String(req.params.id)
    const doc = await queryOne<{ driver_id: string; kind: string }>(
      `UPDATE driver_documents
          SET status = 'APPROVED', reviewed_by = $2, reviewed_at = now(), reject_reason = NULL
        WHERE id = $1 AND status = 'PENDING'
        RETURNING driver_id, kind`,
      [docId, req.user!.userId],
    )
    if (!doc) {
      res.status(409).json({ error: 'Ese documento ya no está pendiente' })
      return
    }

    await auditarAdmin({
      adminId: req.user!.userId,
      action: 'DOCUMENT_APPROVED',
      targetType: 'DOCUMENT',
      targetId: docId,
      reason: `Aprobado: ${doc.kind}`,
    })

    // Con todo aprobado y sin nada vencido, la cuenta se activa sola. Es lo que
    // convierte la revisión en algo que sirve para trabajar y no en un trámite
    // que además hay que recordar cerrar a mano.
    const activada = await activarSiEstaCompleto(doc.driver_id)
    if (activada) {
      notifyUser(
        doc.driver_id,
        'Ya puedes trabajar',
        'Revisamos tus documentos y están en orden. Actívate cuando quieras.',
        { type: 'account_active' },
      ).catch(() => {})
    }

    res.json({ success: true, cuentaActivada: activada })
  } catch (err) {
    console.error('[Docs] approve error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.post('/admin/documents/:id/reject', async (req: Request, res: Response) => {
  try {
    const { reason } = z.object({ reason: motivo }).parse(req.body)
    const docId = String(req.params.id)

    const doc = await queryOne<{ driver_id: string; kind: string }>(
      `UPDATE driver_documents
          SET status = 'REJECTED', reviewed_by = $2, reviewed_at = now(), reject_reason = $3
        WHERE id = $1 AND status = 'PENDING'
        RETURNING driver_id, kind`,
      [docId, req.user!.userId, reason],
    )
    if (!doc) {
      res.status(409).json({ error: 'Ese documento ya no está pendiente' })
      return
    }

    await auditarAdmin({
      adminId: req.user!.userId,
      action: 'DOCUMENT_REJECTED',
      targetType: 'DOCUMENT',
      targetId: docId,
      reason,
    })

    // A revisión, no suspendido: le falta un papel, no hizo nada malo (D3).
    await query(
      `UPDATE users SET account_status = 'PENDING_REVIEW'
        WHERE id = $1 AND account_status = 'ACTIVE'`,
      [doc.driver_id],
    )

    // El motivo SÍ se le dice, al revés que el percance del ciclo 38: acá el
    // texto es una instrucción para él —"la foto está borrosa"— y sin ella no
    // sabe qué corregir.
    notifyUser(
      doc.driver_id,
      'Tienes que volver a subir un documento',
      reason,
      { type: 'document_rejected' },
    ).catch(() => {})

    res.json({ success: true })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Docs] reject error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * Activa la cuenta si ya no le falta nada.
 *
 * "Nada" es: los cuatro tipos aprobados y ninguno vencido. Devuelve si hubo
 * cambio, para poder avisarle solo cuando de verdad pasó algo.
 *
 * No toca a los SUSPENDED: esos están así por decisión de una persona, y un
 * documento nuevo no la revierte.
 */
export async function activarSiEstaCompleto(driverId: string): Promise<boolean> {
  const fila = await queryOne<{ completos: string }>(
    `SELECT count(*)::text AS completos
       FROM driver_documents
      WHERE driver_id = $1 AND status = 'APPROVED'
        AND (expires_at IS NULL OR expires_at >= current_date)`,
    [driverId],
  )
  if (Number(fila?.completos ?? 0) < KINDS.length) return false

  const cambiadas = await query<{ id: string }>(
    `UPDATE users SET account_status = 'ACTIVE'
      WHERE id = $1 AND account_status = 'PENDING_REVIEW'
      RETURNING id`,
    [driverId],
  )
  return cambiadas.length > 0
}

export default router
