import { Router, Request, Response } from 'express'
import { query, queryOne } from '../db'
import { requireAuth, requireRole } from '../middleware/auth'

const router = Router()

router.use('/admin', requireAuth, requireRole('PLATFORM_ADMIN'))

router.get('/admin/reports/resumen-diario', async (_req: Request, res: Response) => {
  try {
    const rows = await query('SELECT * FROM v_resumen_diario LIMIT 90')
    res.json(rows)
  } catch (err) {
    console.error('[Admin] resumen-diario error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/admin/reports/conductores', async (_req: Request, res: Response) => {
  try {
    const rows = await query('SELECT * FROM v_rendimiento_conductores')
    res.json(rows)
  } catch (err) {
    console.error('[Admin] conductores error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/admin/reports/ubicaciones', async (_req: Request, res: Response) => {
  try {
    const rows = await query('SELECT * FROM v_analisis_ubicaciones')
    res.json(rows)
  } catch (err) {
    console.error('[Admin] ubicaciones error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/admin/reports/financiero', async (_req: Request, res: Response) => {
  try {
    const rows = await query('SELECT * FROM v_flujo_financiero LIMIT 90')
    res.json(rows)
  } catch (err) {
    console.error('[Admin] financiero error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/admin/reports/hora-pico', async (_req: Request, res: Response) => {
  try {
    const rows = await query('SELECT * FROM v_hora_pico')
    res.json(rows)
  } catch (err) {
    console.error('[Admin] hora-pico error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/admin/reports/auditoria/:orderId', async (req: Request, res: Response) => {
  try {
    const row = await queryOne(
      'SELECT * FROM v_auditoria_pedidos WHERE pedido_id_original = $1',
      [req.params.orderId]
    )
    if (!row) {
      res.status(404).json({ error: 'Order not found in DW' })
      return
    }
    res.json(row)
  } catch (err) {
    console.error('[Admin] auditoria error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
