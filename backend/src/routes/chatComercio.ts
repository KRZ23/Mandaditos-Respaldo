import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { requireAuth } from '../middleware/auth'
import { requireMerchantMember } from '../middleware/merchant'
import {
  ChatComercioError,
  bandejaDelLocal,
  conversacion,
  enviar,
  marcarLeido,
} from '../services/chatComercio'

// ============================================================
// Chat cliente ↔ local (plan 100)
// ============================================================
//   Cliente: GET/POST /orders/:id/merchant-chat, PUT /orders/:id/merchant-chat/read
//   Local:   GET /merchant/:merchantId/chats (bandeja),
//            GET/POST /merchant/:merchantId/chats/:orderId, PUT …/read

const router = Router()
router.use('/merchant/:merchantId/chats', requireAuth, requireMerchantMember)

const mensajeSchema = z.object({
  body: z.string().trim().min(1).max(1000),
  clientMsgId: z.string().trim().min(8).max(64),
})
const uuid = z.string().uuid()

function fallo(res: Response, err: unknown, que: string) {
  if (err instanceof ChatComercioError) {
    const status = err.codigo === 'no_encontrado' ? 404 : err.codigo === 'cerrado' ? 409 : 429
    res.status(status).json({ code: err.codigo === 'cerrado' ? 'chat_cerrado' : err.codigo, error: err.message })
    return
  }
  console.error(`[ChatComercio] ${que}:`, err)
  res.status(500).json({ error: 'No pudimos cargar el chat' })
}

// ── Cliente ──

router.get('/orders/:id/merchant-chat', requireAuth, async (req: Request, res: Response) => {
  if (!uuid.safeParse(req.params.id).success) { res.status(404).json({ error: 'Pedido no encontrado' }); return }
  try {
    const c = await conversacion(String(req.params.id), { lado: 'CLIENT', userId: req.user!.userId })
    if (!c) { res.status(404).json({ error: 'Pedido no encontrado' }); return }
    res.json(c)
  } catch (err) { fallo(res, err, 'leer (cliente)') }
})

router.post('/orders/:id/merchant-chat', requireAuth, async (req: Request, res: Response) => {
  const parsed = mensajeSchema.safeParse(req.body)
  if (!parsed.success || !uuid.safeParse(req.params.id).success) { res.status(400).json({ error: 'Mensaje inválido' }); return }
  try {
    const m = await enviar(String(req.params.id), { lado: 'CLIENT', userId: req.user!.userId }, parsed.data.body, parsed.data.clientMsgId)
    res.status(201).json(m)
  } catch (err) { fallo(res, err, 'enviar (cliente)') }
})

router.put('/orders/:id/merchant-chat/read', requireAuth, async (req: Request, res: Response) => {
  if (!uuid.safeParse(req.params.id).success) { res.status(404).json({ error: 'Pedido no encontrado' }); return }
  try {
    const c = await conversacion(String(req.params.id), { lado: 'CLIENT', userId: req.user!.userId })
    if (!c) { res.status(404).json({ error: 'Pedido no encontrado' }); return }
    await marcarLeido(c.orderId, 'CLIENT')
    res.json({ ok: true })
  } catch (err) { fallo(res, err, 'leído (cliente)') }
})

// ── Local ──

router.get('/merchant/:merchantId/chats', async (req: Request, res: Response) => {
  try {
    res.json({ chats: await bandejaDelLocal(req.merchant!.id) })
  } catch (err) { fallo(res, err, 'bandeja') }
})

router.get('/merchant/:merchantId/chats/:orderId', async (req: Request, res: Response) => {
  if (!uuid.safeParse(req.params.orderId).success) { res.status(404).json({ error: 'Pedido no encontrado' }); return }
  try {
    const c = await conversacion(String(req.params.orderId), { lado: 'MERCHANT', merchantId: req.merchant!.id })
    if (!c) { res.status(404).json({ error: 'Pedido no encontrado' }); return }
    res.json(c)
  } catch (err) { fallo(res, err, 'leer (local)') }
})

router.post('/merchant/:merchantId/chats/:orderId', async (req: Request, res: Response) => {
  const parsed = mensajeSchema.safeParse(req.body)
  if (!parsed.success || !uuid.safeParse(req.params.orderId).success) { res.status(400).json({ error: 'Mensaje inválido' }); return }
  try {
    const m = await enviar(
      String(req.params.orderId),
      { lado: 'MERCHANT', merchantId: req.merchant!.id, userId: req.user!.userId },
      parsed.data.body,
      parsed.data.clientMsgId,
    )
    res.status(201).json(m)
  } catch (err) { fallo(res, err, 'enviar (local)') }
})

router.put('/merchant/:merchantId/chats/:orderId/read', async (req: Request, res: Response) => {
  if (!uuid.safeParse(req.params.orderId).success) { res.status(404).json({ error: 'Pedido no encontrado' }); return }
  try {
    const c = await conversacion(String(req.params.orderId), { lado: 'MERCHANT', merchantId: req.merchant!.id })
    if (!c) { res.status(404).json({ error: 'Pedido no encontrado' }); return }
    await marcarLeido(c.orderId, 'MERCHANT')
    res.json({ ok: true })
  } catch (err) { fallo(res, err, 'leído (local)') }
})

export default router
