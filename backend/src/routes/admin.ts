import { Router, Request, Response } from 'express'
import { query, queryOne } from '../db'
import { requireAuth, requireRole } from '../middleware/auth'
import { canceladosDelDia } from '../services/cancelados'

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

/**
 * Los cancelados de un día, uno por uno, con lo que hace falta para saber si
 * fueron pruebas, errores del cliente o mandados que nadie atendió (2026-12-02).
 * `fecha` es la misma de `resumen-diario` (`fecha_completa`).
 */
router.get('/admin/reports/cancelados', async (req: Request, res: Response) => {
  const fecha = String(req.query.fecha ?? '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(fecha))) {
    res.status(400).json({ error: 'fecha debe ser AAAA-MM-DD' })
    return
  }
  try {
    res.json(await canceladosDelDia(fecha))
  } catch (err) {
    console.error('[Admin] cancelados error:', err)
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

// ── Vistas que existían sin ruta (ciclo 39) ──
//
// El DW tiene diez vistas y solo seis se exponían. Estas cuatro llevaban
// tiempo calculándose para nadie — `v_demanda_perdida` incluso es del ciclo 38,
// construida justo para responder cuándo ampliar la flota.

/**
 * Cuánta demanda se pierde, dónde y a qué hora.
 *
 * Es la consulta que decide contratar: si un día y una zona concentran pérdidas
 * Y el tiempo hasta la primera oferta es alto, ahí falta flota — y a esa hora,
 * no en general. Ver `plan/38` §3.2.
 */
router.get('/admin/reports/demanda-perdida', async (_req: Request, res: Response) => {
  try {
    const rows = await query(
      `SELECT * FROM v_demanda_perdida
        WHERE fecha_completa > current_date - interval '90 days'
        ORDER BY fecha_completa DESC, hora DESC`,
    )
    res.json(rows)
  } catch (err) {
    console.error('[Admin] demanda-perdida error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/** Cómo se está negociando el precio: cuántos ofertan, cuánto suben, qué tarda. */
router.get('/admin/reports/ofertas', async (_req: Request, res: Response) => {
  try {
    const rows = await query('SELECT * FROM v_ofertas_resumen')
    res.json(rows)
  } catch (err) {
    console.error('[Admin] ofertas error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/** Qué se manda. Sirve para saber si hace falta capacitación o equipo especial. */
router.get('/admin/reports/categorias', async (_req: Request, res: Response) => {
  try {
    const rows = await query('SELECT * FROM v_categorias_populares')
    res.json(rows)
  } catch (err) {
    console.error('[Admin] categorias error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/** Cuánto se pide para terceros, que es lo que más se complica al entregar. */
router.get('/admin/reports/destinatarios', async (_req: Request, res: Response) => {
  try {
    const rows = await query('SELECT * FROM v_destinatario_resumen')
    res.json(rows)
  } catch (err) {
    console.error('[Admin] destinatarios error:', err)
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
