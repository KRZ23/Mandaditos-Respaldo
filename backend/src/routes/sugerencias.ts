import { Router, Request, Response } from 'express'
import { requireAuth, requireRole } from '../middleware/auth'
import { miSugerencia, responderSugerencia } from '../services/sugerencias'
import { MENSAJE_NO_ELEGIBLE } from '../services/asignacion'

// ============================================================
// Sugerencias de traspaso, del lado del repartidor (plan 93, fase 3)
// ============================================================

const router = Router()

/** La sugerencia viva del repartidor, si tiene. La app la pide al abrirse o al tocar la push. */
router.get('/orders/suggestion/mine', requireAuth, requireRole('DRIVER'), async (req: Request, res: Response) => {
  try {
    res.json(await miSugerencia(req.user!.userId))
  } catch (err) {
    console.error('[Sugerencias] mine error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

const MENSAJES: Record<string, string> = {
  ...MENSAJE_NO_ELEGIBLE,
  suggestion_gone: 'Esta sugerencia ya no está disponible.',
  driver_busy: 'Ya tienes una entrega en curso o un encargo en custodia.',
  driver_offline: 'Necesitas estar en línea para tomar el mandado.',
  order_taken: 'Otro repartidor ya tomó este mandado.',
}

async function responder(req: Request, res: Response, acepta: boolean) {
  try {
    const r = await responderSugerencia(String(req.params.id), req.user!.userId, acepta)
    if (!r.ok) {
      res.status(409).json({ error: MENSAJES[r.error] ?? 'No se pudo completar', code: r.error })
      return
    }
    if ('declined' in r) {
      res.json({ ok: true })
      return
    }
    res.json({ ok: true, orderId: String(req.params.id), deliveryId: r.deliveryId, deliveryFee: r.amount })
  } catch (err) {
    console.error('[Sugerencias] respond error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
}

router.post('/orders/:id/suggestion/accept', requireAuth, requireRole('DRIVER'), (req, res) => responder(req, res, true))
router.post('/orders/:id/suggestion/decline', requireAuth, requireRole('DRIVER'), (req, res) => responder(req, res, false))

export default router
