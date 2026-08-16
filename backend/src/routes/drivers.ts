import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { query, queryOne } from '../db'
import { requireAuth } from '../middleware/auth'

const router = Router()

/**
 * Perfil público del repartidor (ciclo 34).
 *
 * Cualquier autenticado lo puede ver: es lo que el cliente consulta antes de
 * decidir sobre una oferta. Lo que sale acá es lo que el propio repartidor
 * eligió mostrar (nombre, matrícula) más lo que su historial dice de él
 * (rating, entregas, comentarios). Lo que NO sale: email, teléfono, clave
 * pública — el teléfono sigue viviendo en GET /orders/:id/contact, que exige
 * pedido activo compartido.
 */
router.get('/drivers/:id/profile', requireAuth, async (req: Request, res: Response) => {
  try {
    const driver = await queryOne<{
      id: string
      first_name: string
      last_name: string
      vehicle_plate: string | null
      deliveries: string
      rating_avg: string | null
      review_count: string
    }>(
      `SELECT u.id, u.first_name, u.last_name, u.vehicle_plate,
              (SELECT count(*) FROM deliveries d
                JOIN orders o ON o.id = d.order_id
                WHERE d.driver_id = u.id AND o.status = 'COMPLETED_CONFIRMED' AND d.released_at IS NULL) AS deliveries,
              (SELECT round(avg(r.rating), 1) FROM driver_reviews r
                WHERE r.driver_id = u.id) AS rating_avg,
              (SELECT count(*) FROM driver_reviews r
                WHERE r.driver_id = u.id) AS review_count
       FROM users u
       WHERE u.id = $1 AND u.role = 'DRIVER'`,
      [req.params.id]
    )

    if (!driver) {
      res.status(404).json({ error: 'Repartidor no encontrado' })
      return
    }

    const reviews = await query<{
      rating: number
      comment: string | null
      client_first_name: string
      client_last_name: string
      created_at: Date
    }>(
      `SELECT r.rating, r.comment, cu.first_name AS client_first_name,
              cu.last_name AS client_last_name, r.created_at
       FROM driver_reviews r
       JOIN users cu ON cu.id = r.client_id
       WHERE r.driver_id = $1
       ORDER BY r.created_at DESC
       LIMIT 10`,
      [req.params.id]
    )

    res.json({
      id: driver.id,
      firstName: driver.first_name,
      lastName: driver.last_name,
      vehiclePlate: driver.vehicle_plate,
      deliveriesCount: Number(driver.deliveries),
      ratingAvg: driver.rating_avg != null ? Number(driver.rating_avg) : null,
      reviewCount: Number(driver.review_count),
      // El apellido del autor va truncado a su inicial: la review muestra quién
      // la dejó sin exponer el apellido completo de un tercero.
      reviews: reviews.map((r) => ({
        rating: Number(r.rating),
        comment: r.comment,
        author: `${r.client_first_name} ${r.client_last_name.charAt(0)}.`,
        createdAt: r.created_at,
      })),
    })
  } catch (err) {
    console.error('[Drivers] profile error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * Estadísticas del propio perfil (ciclo 34). Lo que el repartidor ve en su
 * pestaña de perfil — reemplaza los "--" que estaban hardcodeados.
 */
router.get('/drivers/me/stats', requireAuth, async (req: Request, res: Response) => {
  try {
    const { role } = req.user!
    if (role !== 'DRIVER') {
      res.status(403).json({ error: 'Solo repartidores' })
      return
    }

    const stats = await queryOne<{
      deliveries: string
      rating_avg: string | null
      review_count: string
      active_days: string
      vehicle_plate: string | null
    }>(
      `SELECT
         (SELECT count(*) FROM deliveries d
           JOIN orders o ON o.id = d.order_id
           WHERE d.driver_id = $1 AND o.status = 'COMPLETED_CONFIRMED' AND d.released_at IS NULL) AS deliveries,
         (SELECT round(avg(r.rating), 1) FROM driver_reviews r
           WHERE r.driver_id = $1) AS rating_avg,
         (SELECT count(*) FROM driver_reviews r
           WHERE r.driver_id = $1) AS review_count,
         GREATEST(EXTRACT(DAY FROM now() - created_at)::int, 1) AS active_days,
         vehicle_plate
       FROM users WHERE id = $1`,
      [req.user!.userId]
    )

    if (!stats) {
      res.status(404).json({ error: 'User not found' })
      return
    }

    res.json({
      deliveriesCount: Number(stats.deliveries),
      ratingAvg: stats.rating_avg != null ? Number(stats.rating_avg) : null,
      reviewCount: Number(stats.review_count),
      activeDays: Number(stats.active_days),
      vehiclePlate: stats.vehicle_plate,
    })
  } catch (err) {
    console.error('[Drivers] stats error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
