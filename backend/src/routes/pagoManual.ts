import { Router, Request, Response } from 'express'
import multer from 'multer'
import { unlink, writeFile, mkdir } from 'fs/promises'
import { z } from 'zod'
import { query, queryOne } from '../db'
import { requireAuth, requireRole } from '../middleware/auth'
import { requireMerchantMember, requireMerchantOwner } from '../middleware/merchant'
import {
  PAYPROOF_MAX_BYTES,
  PAYPROOF_MIME_TO_EXT,
  UPLOADS_DIR,
  contenidoCoincideConTipo,
  generateMerchantImageFilename,
  resolveMerchantImagePath,
  resolvePayproofPath,
  resolveRefundproofPath,
} from '../config/uploads'
import {
  PagoManualRechazado,
  confirmarPagoManual,
  guardarComprobante,
  listarPorConfirmar,
  puedeVerComprobante,
  rechazarPagoManual,
} from '../services/pagoManual'
import { devolucionesPendientesDelComercio, registrarComprobanteDevolucion } from '../services/reembolsos'
import { auditarAdmin } from '../services/adminAudit'

// ============================================================
// MANDADITOS SAC - Cobro con el QR de Yape del comercio (ciclo 81)
// ============================================================
// Cliente:
//   POST /payments/:orderId/manual-proof            sube la captura (obligatoria)
//   GET  /payments/:orderId/manual-proof            ve la captura
// Comercio (panel):
//   PUT  /merchant/:merchantId/payment-mode         MERCADOPAGO | QR_MANUAL (dueño)
//   POST /merchant/:merchantId/payment-qr           sube su QR de Yape (dueño)
//   GET  /merchant/:merchantId/manual-payments      pagos por confirmar
//   POST /merchant/:merchantId/manual-payments/:orderId/confirm | reject
//   GET  /merchant/:merchantId/manual-payments/:orderId/proof
//   GET  /merchant/:merchantId/refunds/pending      devoluciones por Yape que debe
//   POST /merchant/:merchantId/refunds/:refundId/proof
// Admin:
//   GET  /admin/refunds/:refundId/proof
//   POST /admin/refunds/:refundId/proof             cierra una devolución manual

const router = Router()

const subir = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: PAYPROOF_MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => cb(null, file.mimetype in PAYPROOF_MIME_TO_EXT),
})

function responderError(res: Response, err: unknown, contexto: string) {
  if (err instanceof PagoManualRechazado) {
    res.status(err.status).json({ error: err.message, code: err.codigo })
    return
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: err.errors[0].message })
    return
  }
  if (err instanceof Error && err.message === 'archivo_invalido') {
    res.status(400).json({ error: 'Sube una imagen JPG, PNG o WebP.' })
    return
  }
  console.error(`[pagoManual] ${contexto}:`, err)
  res.status(500).json({ error: 'No se pudo completar la operación' })
}

/** Archivos privados: sin caché compartida y solo a quien se comprobó antes. */
function servirPrivado(res: Response, ruta: string | null) {
  if (!ruta) {
    res.status(404).json({ error: 'Comprobante no encontrado' })
    return
  }
  res.setHeader('Cache-Control', 'private, no-store')
  res.sendFile(ruta, (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: 'Comprobante no encontrado' })
  })
}

// ── Cliente ──

router.post(
  '/payments/:orderId/manual-proof',
  requireAuth,
  subir.single('file'),
  async (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Falta la captura de tu pago (JPG, PNG o WebP, hasta 5 MB).' })
      return
    }
    try {
      const r = await guardarComprobante({
        orderId: String(req.params.orderId),
        clientId: req.user!.userId,
        buffer: req.file.buffer,
        mimetype: req.file.mimetype,
      })
      res.status(201).json({ status: 'awaiting_confirmation', deadline: r.deadline })
    } catch (err) {
      responderError(res, err, 'comprobante')
    }
  },
)

router.get('/payments/:orderId/manual-proof', requireAuth, async (req: Request, res: Response) => {
  try {
    const nombre = await puedeVerComprobante(String(req.params.orderId), req.user!.userId, req.user!.role)
    servirPrivado(res, nombre ? resolvePayproofPath(nombre) : null)
  } catch (err) {
    responderError(res, err, 'ver comprobante')
  }
})

// Plan 100: el local ve la captura que subió (aparece en su chat con el cliente).
router.get('/merchant/:merchantId/refunds/:refundId/proof', requireAuth, requireMerchantMember, async (req: Request, res: Response) => {
  try {
    const fila = await queryOne<{ proof_file_name: string | null }>(
      `SELECT r.proof_file_name FROM refunds r JOIN orders o ON o.id = r.order_id
        WHERE r.id = $1 AND o.merchant_id = $2`,
      [String(req.params.refundId), req.merchant!.id],
    )
    servirPrivado(res, fila?.proof_file_name ? resolveRefundproofPath(fila.proof_file_name) : null)
  } catch (err) {
    responderError(res, err, 'ver devolución (local)')
  }
})

// Plan 100: el comprobante de la devolución, para el cliente dueño del pedido.
router.get('/orders/:orderId/refunds/:refundId/proof', requireAuth, async (req: Request, res: Response) => {
  try {
    const fila = await queryOne<{ proof_file_name: string | null }>(
      `SELECT r.proof_file_name FROM refunds r JOIN orders o ON o.id = r.order_id
        WHERE r.id = $1 AND r.order_id = $2 AND o.client_id = $3`,
      [String(req.params.refundId), String(req.params.orderId), req.user!.userId],
    )
    servirPrivado(res, fila?.proof_file_name ? resolveRefundproofPath(fila.proof_file_name) : null)
  } catch (err) {
    responderError(res, err, 'ver devolución')
  }
})

// ── Comercio: cómo cobra ──

router.use('/merchant/:merchantId/payment-mode', requireAuth, requireMerchantMember)
router.use('/merchant/:merchantId/payment-qr', requireAuth, requireMerchantMember)
router.use('/merchant/:merchantId/manual-payments', requireAuth, requireMerchantMember)
router.use('/merchant/:merchantId/refunds', requireAuth, requireMerchantMember)

// Uno u otro: el modo decide qué ve el cliente en el checkout. Con QR manual la
// tarjeta desaparece; con Mercado Pago, el QR no se muestra aunque esté subido.
router.put('/merchant/:merchantId/payment-mode', requireMerchantOwner, async (req: Request, res: Response) => {
  try {
    const { mode } = z.object({ mode: z.enum(['MERCADOPAGO', 'QR_MANUAL']) }).parse(req.body)
    await query(`UPDATE merchants SET payment_mode = $2 WHERE id = $1`, [req.merchant!.id, mode])
    res.json({ paymentMode: mode })
  } catch (err) {
    responderError(res, err, 'modo de cobro')
  }
})

const subirQr = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => cb(null, file.mimetype in PAYPROOF_MIME_TO_EXT),
})

function baseUrl(req: Request): string {
  return process.env.APP_URL?.replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`
}

router.post(
  '/merchant/:merchantId/payment-qr',
  requireMerchantOwner,
  subirQr.single('file'),
  async (req: Request, res: Response) => {
    try {
      const datos = z
        .object({
          holder: z.string().trim().min(2, 'Escribe el nombre que aparece en tu Yape').max(100),
          phone: z.string().trim().regex(/^9\d{8}$/, 'El celular de Yape tiene 9 dígitos y empieza en 9'),
        })
        .parse(req.body)

      let nombre: string | null = null
      if (req.file) {
        // El QR se sirve como imagen de escaparate: un QR de cobro no es secreto.
        nombre = generateMerchantImageFilename(req.file.mimetype)
        if (!nombre || !contenidoCoincideConTipo(req.file.buffer.subarray(0, 12), req.file.mimetype)) {
          res.status(400).json({ error: 'Sube el QR como imagen JPG, PNG o WebP.' })
          return
        }
        await mkdir(UPLOADS_DIR, { recursive: true })
        await writeFile(resolveMerchantImagePath(nombre)!, req.file.buffer)
      }

      const previo = await queryOne<{ payment_qr_file_name: string | null }>(
        `SELECT payment_qr_file_name FROM merchants WHERE id = $1`,
        [req.merchant!.id],
      )
      if (!nombre && !previo?.payment_qr_file_name) {
        res.status(400).json({ error: 'Falta la imagen de tu QR de Yape.' })
        return
      }
      await query(
        `UPDATE merchants
            SET payment_qr_file_name = COALESCE($2, payment_qr_file_name),
                payment_qr_holder = $3, payment_qr_phone = $4
          WHERE id = $1`,
        [req.merchant!.id, nombre, datos.holder, datos.phone],
      )
      // Después del UPDATE: si algo falla antes, el QR viejo sigue siendo el bueno.
      if (nombre && previo?.payment_qr_file_name) {
        const viejo = resolveMerchantImagePath(previo.payment_qr_file_name)
        if (viejo) await unlink(viejo).catch(() => {})
      }

      const fila = await queryOne<{ payment_qr_file_name: string }>(
        `SELECT payment_qr_file_name FROM merchants WHERE id = $1`,
        [req.merchant!.id],
      )
      res.status(201).json({
        qrUrl: `${baseUrl(req)}/merchant-images/${fila!.payment_qr_file_name}`,
        holder: datos.holder,
        phone: datos.phone,
      })
    } catch (err) {
      responderError(res, err, 'subir QR')
    }
  },
)

// ── Comercio: confirmar pagos ──

router.get('/merchant/:merchantId/manual-payments', async (req: Request, res: Response) => {
  try {
    res.json({ payments: await listarPorConfirmar(req.merchant!.id) })
  } catch (err) {
    responderError(res, err, 'listar por confirmar')
  }
})

router.post('/merchant/:merchantId/manual-payments/:orderId/confirm', async (req: Request, res: Response) => {
  try {
    await confirmarPagoManual(String(req.params.orderId), req.merchant!.id, req.user!.userId)
    res.json({ ok: true })
  } catch (err) {
    responderError(res, err, 'confirmar')
  }
})

router.post('/merchant/:merchantId/manual-payments/:orderId/reject', async (req: Request, res: Response) => {
  try {
    const { reason } = z
      .object({ reason: z.string().trim().min(5, 'Cuenta brevemente qué viste en tu Yape').max(300) })
      .parse(req.body)
    await rechazarPagoManual(String(req.params.orderId), req.merchant!.id, req.user!.userId, reason)
    res.json({ ok: true })
  } catch (err) {
    responderError(res, err, 'rechazar')
  }
})

router.get('/merchant/:merchantId/manual-payments/:orderId/proof', async (req: Request, res: Response) => {
  try {
    const fila = await queryOne<{ proof_file_name: string | null }>(
      `SELECT mc.proof_file_name FROM merchant_charges mc JOIN orders o ON o.id = mc.order_id
        WHERE o.id = $1 AND o.merchant_id = $2`,
      [String(req.params.orderId), req.merchant!.id],
    )
    servirPrivado(res, fila?.proof_file_name ? resolvePayproofPath(fila.proof_file_name) : null)
  } catch (err) {
    responderError(res, err, 'comprobante del comercio')
  }
})

// ── Comercio: devolver por Yape ──

router.get('/merchant/:merchantId/refunds/pending', async (req: Request, res: Response) => {
  try {
    const filas = await devolucionesPendientesDelComercio(req.merchant!.id)
    res.json({
      refunds: filas.map((r) => ({
        id: r.id,
        orderId: r.order_id,
        amount: Number(r.amount),
        kind: r.kind,
        notes: r.notes,
        clientName: r.client_name,
        clientPhone: r.client_phone,
        createdAt: r.created_at,
      })),
    })
  } catch (err) {
    responderError(res, err, 'devoluciones')
  }
})

router.post(
  '/merchant/:merchantId/refunds/:refundId/proof',
  subir.single('file'),
  async (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Falta la captura de la devolución.' })
      return
    }
    try {
      const fila = await registrarComprobanteDevolucion({
        refundId: String(req.params.refundId),
        merchantId: req.merchant!.id,
        userId: req.user!.userId,
        buffer: req.file.buffer,
        mimetype: req.file.mimetype,
      })
      if (!fila) {
        res.status(409).json({ error: 'Esa devolución ya no está pendiente.' })
        return
      }
      res.json({ ok: true })
    } catch (err) {
      responderError(res, err, 'comprobante de devolución')
    }
  },
)

// ── Admin ──

router.get(
  '/admin/refunds/:refundId/proof',
  requireAuth,
  requireRole('PLATFORM_ADMIN'),
  async (req: Request, res: Response) => {
    const fila = await queryOne<{ proof_file_name: string | null }>(
      `SELECT proof_file_name FROM refunds WHERE id = $1`,
      [String(req.params.refundId)],
    )
    servirPrivado(res, fila?.proof_file_name ? resolveRefundproofPath(fila.proof_file_name) : null)
  },
)

router.post(
  '/admin/refunds/:refundId/proof',
  requireAuth,
  requireRole('PLATFORM_ADMIN'),
  subir.single('file'),
  async (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Falta la captura de la devolución.' })
      return
    }
    try {
      const { reason } = z.object({ reason: z.string().trim().min(10).max(500) }).parse(req.body)
      const fila = await registrarComprobanteDevolucion({
        refundId: String(req.params.refundId),
        merchantId: null,
        userId: req.user!.userId,
        buffer: req.file.buffer,
        mimetype: req.file.mimetype,
      })
      if (!fila) {
        res.status(409).json({ error: 'Esa devolución ya no está pendiente.' })
        return
      }
      await auditarAdmin({
        adminId: req.user!.userId,
        action: 'REFUND_RETRIED',
        targetType: 'ORDER',
        targetId: fila.order_id,
        reason,
        snapshot: fila,
      })
      res.json({ ok: true })
    } catch (err) {
      responderError(res, err, 'comprobante admin')
    }
  },
)

export default router
