import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { requireAuth, requireRole } from '../middleware/auth'
import { claimsLimiter } from '../middleware/rateLimit'
import {
  crearReclamo,
  obtenerReclamo,
  resolverReclamo,
  listarReclamos,
} from '../services/claims'
import { sendClaimReceiptEmail } from '../services/mailer'
import { identificacionLegal } from '../config/legal'

// ============================================================
// MANDADITOS SAC - Libro de Reclamaciones Virtual
// ============================================================
// Obligatorio por D.S. 011-2011-PCM y Ley 32495.
// POST /claims es público (sin auth): acceso 24/7 sin login.

const router = Router()

// ── Schema de validación ─────────────────────────────────────
const createClaimSchema = z
  .object({
    kind: z.enum(['RECLAMO', 'QUEJA']),
    claimantName: z.string().min(1).max(120),
    claimantDoc: z.string().min(1).max(20),
    claimantEmail: z.string().email(),
    claimantPhone: z.string().max(20).optional(),
    claimantAddress: z.string().optional(),
    // Ciclo 77: reclamante menor de edad → datos del padre, madre o apoderado.
    claimantIsMinor: z.boolean().optional(),
    guardianName: z.string().min(1).max(120).optional(),
    guardianDoc: z.string().min(1).max(20).optional(),
    orderId: z.string().uuid().optional(),
    serviceDetail: z.string().min(1),
    amount: z.number().positive().optional(),
    detail: z.string().min(1),
    request: z.string().min(1),
  })
  .refine((d) => !d.claimantIsMinor || (d.guardianName && d.guardianDoc), {
    message: 'Si el reclamante es menor de edad, faltan el nombre y el documento del padre, madre o apoderado.',
  })

const resolveClaimSchema = z.object({
  fault: z.enum(['MERCHANT', 'DRIVER', 'PLATFORM', 'NINGUNO']),
  resolution: z.string().min(1),
})

// ── POST /claims — público ───────────────────────────────────
// Primera escritura pública sin auth en toda la API. La razón
// es legal: el consumidor tiene derecho a reclamar sin crear
// cuenta. El rate limit es crítico: es un formulario en internet.
router.post('/claims', claimsLimiter, async (req: Request, res: Response) => {
  try {
    const data = createClaimSchema.parse(req.body)

    const { code, dueAt } = await crearReclamo({
      kind: data.kind,
      orderId: data.orderId,
      claimantName: data.claimantName,
      claimantDoc: data.claimantDoc,
      claimantEmail: data.claimantEmail,
      claimantPhone: data.claimantPhone,
      claimantAddress: data.claimantAddress,
      claimantIsMinor: data.claimantIsMinor,
      guardianName: data.guardianName,
      guardianDoc: data.guardianDoc,
      serviceDetail: data.serviceDetail,
      amount: data.amount,
      detail: data.detail,
      request: data.request,
    })

    // El código se devuelve siempre. Revela si el orderId o el email
    // existen: NO — crearReclamo no los valida porque el INSERT solo
    // referencia FK, y la respuesta es genérica.
    // Ciclo 77: la constancia llega también por correo. Sin await: el reclamo
    // ya está guardado y el correo no puede demorar ni tumbar la respuesta.
    void sendClaimReceiptEmail({
      to: data.claimantEmail,
      code,
      kind: data.kind,
      proveedor: identificacionLegal(),
      registradoEl: new Date(),
      respondeAntesDe: dueAt,
      resumen: [
        ['Nombre', data.claimantName],
        ['Documento', data.claimantDoc],
        ...(data.claimantIsMinor
          ? ([['Padre, madre o apoderado', `${data.guardianName} (${data.guardianDoc})`]] as [string, string][])
          : []),
        ['Bien contratado', data.serviceDetail],
        ...(data.amount ? ([['Monto reclamado', `S/ ${data.amount.toFixed(2)}`]] as [string, string][]) : []),
        ['Detalle', data.detail],
        ['Pedido', data.request],
      ],
    })

    res.status(201).json({
      code,
      dueAt: dueAt.toISOString(),
      message: `Su reclamo fue registrado con código ${code}`,
    })
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0].message })
      return
    }
    console.error('[Claims] POST error:', err)
    res.status(500).json({ error: 'No se pudo registrar el reclamo.' })
  }
})

// ── Rutas admin (requieren sesión + rol) ─────────────────────

// GET /claims — listar (con filtro opcional por estado)
router.get(
  '/claims',
  requireAuth,
  requireRole('PLATFORM_ADMIN'),
  async (req: Request, res: Response) => {
    try {
      const status = req.query.status as string | undefined
      if (status && !['ABIERTO', 'RESPONDIDO', 'CERRADO'].includes(status)) {
        res.status(400).json({ error: 'status inválido' })
        return
      }
      const claims = await listarReclamos(status)
      res.json({ claims })
    } catch (err) {
      console.error('[Claims] GET list error:', err)
      res.status(500).json({ error: 'Internal server error' })
    }
  },
)

// GET /claims/:code — detalle de un reclamo
router.get(
  '/claims/:code',
  requireAuth,
  requireRole('PLATFORM_ADMIN'),
  async (req: Request, res: Response) => {
    try {
      const claim = await obtenerReclamo(String(req.params.code))
      if (!claim) {
        res.status(404).json({ error: 'Reclamo no encontrado' })
        return
      }
      res.json(claim)
    } catch (err) {
      console.error('[Claims] GET detail error:', err)
      res.status(500).json({ error: 'Internal server error' })
    }
  },
)

// PUT /claims/:code/resolve — responder al reclamante
router.put(
  '/claims/:code/resolve',
  requireAuth,
  requireRole('PLATFORM_ADMIN'),
  async (req: Request, res: Response) => {
    try {
      const data = resolveClaimSchema.parse(req.body)
      const claim = await resolverReclamo(
        String(req.params.code),
        data.fault,
        data.resolution,
        req.user!.userId,
      )
      if (!claim) {
        res.status(404).json({
          error: 'Reclamo no encontrado o ya fue respondido',
        })
        return
      }
      res.json(claim)
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: err.errors[0].message })
        return
      }
      console.error('[Claims] PUT resolve error:', err)
      res.status(500).json({ error: 'Internal server error' })
    }
  },
)

export default router
