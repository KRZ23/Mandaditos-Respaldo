import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { requireAuth, requireRole } from '../middleware/auth'
import { cambiarCourier, courierHabilitado, leerAjustes } from '../services/ajustes'

// ============================================================
// Ajustes de la plataforma (2026-11-30)
// ============================================================
// GET /app/features — sin sesión: la app pregunta al abrir qué módulos ofrecer.
// GET /admin/settings y PUT /admin/settings/courier — el interruptor del panel.

const router = Router()

router.get('/app/features', async (_req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store')
  try {
    res.json({ courierEnabled: await courierHabilitado() })
  } catch {
    res.status(500).json({ error: 'No se pudo leer la configuración' })
  }
})

router.get('/admin/settings', requireAuth, requireRole('PLATFORM_ADMIN'), async (_req: Request, res: Response) => {
  try {
    res.json(await leerAjustes())
  } catch {
    res.status(500).json({ error: 'No se pudo leer la configuración' })
  }
})

const cuerpoCourier = z.object({
  enabled: z.boolean(),
  reason: z.string().trim().min(10).max(500),
})

router.put('/admin/settings/courier', requireAuth, requireRole('PLATFORM_ADMIN'), async (req: Request, res: Response) => {
  const datos = cuerpoCourier.safeParse(req.body)
  if (!datos.success) {
    res.status(400).json({ error: 'Indica si Courier queda activo y un motivo de 10 a 500 caracteres' })
    return
  }
  try {
    res.json(await cambiarCourier(datos.data.enabled, req.user!.userId, datos.data.reason))
  } catch {
    res.status(500).json({ error: 'No se pudo guardar el cambio' })
  }
})

export default router
