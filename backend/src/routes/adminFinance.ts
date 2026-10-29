import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { requireAuth, requireRole } from '../middleware/auth'
import {
  resolverPeriodo,
  PeriodoInvalido,
  resumen,
  repartidores,
  detalleRepartidor,
  comercios,
  agruparPorGrupo,
  detalleComercio,
  type OrdenRepartidores,
} from '../services/finanzas'

// ============================================================
// MANDADITOS SAC - Finanzas del panel (ciclo 86)
// ============================================================
// Solo lectura: no escribe ni audita. Las cuentas viven en `services/finanzas.ts`.
// Todas aceptan `?from=YYYY-MM-DD&to=YYYY-MM-DD` (inclusive, hora de Lima); sin
// fechas, los últimos 30 días.

const router = Router()

router.use('/admin/finance', requireAuth, requireRole('PLATFORM_ADMIN'))

const fecha = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha con formato AAAA-MM-DD')
  .optional()

const periodoSchema = z.object({ from: fecha, to: fecha })

/** Responde el 400 de un período mal formado; si no, devuelve el período. */
async function periodoDe(req: Request, res: Response) {
  const parsed = periodoSchema.safeParse(req.query)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.errors[0].message })
    return null
  }
  try {
    return await resolverPeriodo(parsed.data.from, parsed.data.to)
  } catch (err) {
    if (err instanceof PeriodoInvalido) {
      res.status(400).json({ error: err.message })
      return null
    }
    // Una fecha imposible (2026-02-30) la rechaza Postgres al castear.
    if ((err as { code?: string }).code === '22008' || (err as { code?: string }).code === '22007') {
      res.status(400).json({ error: 'Fecha inválida' })
      return null
    }
    throw err
  }
}

router.get('/admin/finance/summary', async (req: Request, res: Response) => {
  try {
    const p = await periodoDe(req, res)
    if (!p) return
    res.json(await resumen(p))
  } catch (err) {
    console.error('[Finanzas] summary error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

const ORDENES = ['ganado', 'neto', 'entregas', 'abandonos'] as const

router.get('/admin/finance/drivers', async (req: Request, res: Response) => {
  try {
    const p = await periodoDe(req, res)
    if (!p) return
    const sort = z.enum(ORDENES).catch('ganado').parse(req.query.sort) as OrdenRepartidores
    res.json({ periodo: { from: p.from, to: p.to }, filas: await repartidores(p, sort) })
  } catch (err) {
    console.error('[Finanzas] drivers error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/admin/finance/drivers/:id', async (req: Request, res: Response) => {
  try {
    const id = z.string().uuid().safeParse(req.params.id)
    if (!id.success) {
      res.status(404).json({ error: 'Repartidor no encontrado' })
      return
    }
    const p = await periodoDe(req, res)
    if (!p) return
    const detalle = await detalleRepartidor(p, id.data)
    if (!detalle) {
      res.status(404).json({ error: 'Repartidor no encontrado' })
      return
    }
    res.json(detalle)
  } catch (err) {
    console.error('[Finanzas] driver detail error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/admin/finance/merchants', async (req: Request, res: Response) => {
  try {
    const p = await periodoDe(req, res)
    if (!p) return
    const filas = await comercios(p)
    const periodo = { from: p.from, to: p.to }
    if (req.query.groupBy === 'group') {
      res.json({ periodo, grupos: agruparPorGrupo(filas) })
      return
    }
    res.json({ periodo, filas })
  } catch (err) {
    console.error('[Finanzas] merchants error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.get('/admin/finance/merchants/:id', async (req: Request, res: Response) => {
  try {
    const id = z.string().uuid().safeParse(req.params.id)
    if (!id.success) {
      res.status(404).json({ error: 'Comercio no encontrado' })
      return
    }
    const p = await periodoDe(req, res)
    if (!p) return
    const detalle = await detalleComercio(p, id.data)
    if (!detalle) {
      res.status(404).json({ error: 'Comercio no encontrado' })
      return
    }
    res.json(detalle)
  } catch (err) {
    console.error('[Finanzas] merchant detail error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
