/**
 * Ciclo 60: Rutas admin para gestionar suscripciones de turnos.
 *
 * GET    /admin/driver-shifts         — Lista suscripciones (filtro)
 * POST   /admin/driver-shifts         — Asignar turno a driver
 * DELETE /admin/driver-shifts/:id     — Cancelar suscripción
 */

// `::text` sobre un timestamptz da "2026-09-18 19:24:06.411+00": espacio en
// vez de "T" y desfase sin dos puntos. Node lo parsea igual, pero Hermes —el
// motor de React Native— devuelve Invalid Date, y así se veía en la app:
// "vence Invalid Date". Sin el cast, el driver de pg entrega un Date y
// `res.json` lo serializa en ISO 8601, que sí entienden los dos.
import { Router, Request, Response } from 'express';
import { query, queryOne, withTransaction } from '../db';
import { requireAuth, requireRole } from '../middleware/auth';
import { SHIFT_CONFIG, type ShiftType } from '../config/shifts';
import { getCurrentShift, shiftCoversCurrent, overlapsShift } from '../utils/shifts';

const router = Router();

// Todas las rutas requieren admin
router.use(requireAuth, requireRole('PLATFORM_ADMIN'));

/**
 * GET /admin/driver-shifts
 *
 * Lista suscripciones de turnos con filtros opcionales.
 * Query params: driverId, shiftType, status, page, limit
 */
router.get('/', async (req: Request, res: Response) => {
  const {
    driverId,
    shiftType,
    status = 'ACTIVE',
    page = '1',
    limit = '20',
  } = req.query as Record<string, string | undefined>;

  const pageNum = Math.max(1, parseInt(page ?? '1', 10));
  const limitNum = Math.min(100, Math.max(1, parseInt(limit ?? '20', 10)));
  const offset = (pageNum - 1) * limitNum;

  try {
    const conditions: string[] = [];
    const params: any[] = [];
    let paramIdx = 1;

    if (driverId) {
      conditions.push(`s.driver_id = $${paramIdx++}`);
      params.push(driverId);
    }
    if (shiftType) {
      conditions.push(`s.shift_type = $${paramIdx++}`);
      params.push(shiftType);
    }
    if (status) {
      conditions.push(`s.status = $${paramIdx++}`);
      params.push(status);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const rows = await query<{
      id: string;
      driver_id: string;
      driver_name: string;
      driver_email: string;
      shift_type: string;
      status: string;
      paid_amount: string;
      payment_method: string | null;
      starts_at: string;
      ends_at: string;
      created_at: string;
    }>(
      `SELECT s.id, s.driver_id,
              u.first_name || ' ' || u.last_name AS driver_name,
              u.email AS driver_email,
              s.shift_type, s.status, s.paid_amount::text,
              s.payment_method, s.starts_at, s.ends_at,
              s.created_at
         FROM driver_shift_subscriptions s
         JOIN users u ON u.id = s.driver_id
        ${where}
        ORDER BY s.created_at DESC
        LIMIT $${paramIdx++} OFFSET $${paramIdx++}`,
      [...params, limitNum, offset],
    );

    const countRow = await queryOne<{ total: string }>(
      `SELECT count(*)::text AS total
         FROM driver_shift_subscriptions s
        ${where}`,
      params,
    );

    res.json({
      subscriptions: rows.map((r) => ({
        id: r.id,
        driverId: r.driver_id,
        driverName: r.driver_name,
        driverEmail: r.driver_email,
        shiftType: r.shift_type as ShiftType,
        status: r.status,
        paidAmount: Number(r.paid_amount),
        paymentMethod: r.payment_method,
        startsAt: r.starts_at,
        endsAt: r.ends_at,
        createdAt: r.created_at,
      })),
      total: Number(countRow?.total ?? 0),
      page: pageNum,
      limit: limitNum,
    });
  } catch (err) {
    console.error('[AdminShifts] list:', err);
    res.status(500).json({ error: 'No pudimos cargar las suscripciones' });
  }
});

/**
 * POST /admin/driver-shifts
 *
 * Asigna un turno a un driver (pago externo).
 * Body: { driverId, shiftType, paidAmount, paymentMethod?, notes? }
 */
router.post('/', async (req: Request, res: Response) => {
  const { driverId, shiftType, paidAmount, paymentMethod, notes } = req.body as {
    driverId?: string;
    shiftType?: ShiftType;
    paidAmount?: number;
    paymentMethod?: string;
    notes?: string;
  };

  if (!driverId || !shiftType) {
    res.status(400).json({ error: 'Faltan driverId y shiftType' });
    return;
  }

  if (!SHIFT_CONFIG[shiftType]) {
    res.status(400).json({ error: `shiftType inválido: ${shiftType}` });
    return;
  }

  // Que sea repartidor. Ciclo 89: por `is_driver`, no por el modo; el turno se
  // le puede asignar aunque ahora esté pidiendo algo en modo cliente.
  const driver = await queryOne<{ id: string; is_driver: boolean }>(
    `SELECT id, is_driver FROM users WHERE id = $1 AND deleted_at IS NULL`,
    [driverId],
  );
  if (!driver || !driver.is_driver) {
    res.status(404).json({ error: 'Repartidor no encontrado' });
    return;
  }

  const config = SHIFT_CONFIG[shiftType];
  const amount = paidAmount ?? config.price;

  try {
    await withTransaction(async (client) => {
      // Verificar si hay una suscripción activa
      const currentSubRes = await client.query<{ shift_type: string }>(
        `SELECT shift_type FROM driver_shift_subscriptions
          WHERE driver_id = $1 AND status = 'ACTIVE'`,
        [driverId],
      );
      const currentSub = currentSubRes.rows[0] ?? null;

      // La nueva suscripción cubre el turno actual?
      const coversNow = shiftCoversCurrent(shiftType);

      // Lógica:
      //   1. Sin ACTIVE existente → nueva es ACTIVE
      //   2. La nueva cubre el turno actual → cancelar vieja, nueva es ACTIVE
      //   3. La nueva NO cubre y NO se superpone → PENDING (se activa después)
      //   4. La nueva NO cubre pero SÍ se superpone → cancelar vieja, nueva es ACTIVE
      //      (caso raro: assign BOTH cuando el driver tiene MORNING activo)
      let newStatus: 'ACTIVE' | 'PENDING' = 'ACTIVE';
      if (currentSub) {
        const overlaps = overlapsShift(currentSub.shift_type as ShiftType, shiftType);
        if (coversNow || overlaps) {
          // Reemplazo: cancelar la vieja
          await client.query(
            `UPDATE driver_shift_subscriptions
                SET status = 'CANCELLED',
                    cancelled_at = now(),
                    cancelled_by = $1,
                    cancel_reason = 'Reemplazada por nueva suscripción'
              WHERE driver_id = $2
                AND status = 'ACTIVE'`,
            [req.user!.userId, driverId],
          );
        } else {
          // No cubre ahora y no se superpone → PENDING
          newStatus = 'PENDING';
        }
      }

      // Calcular periodo: desde ahora hasta el final del turno actual
      const now = new Date();
      const hourPeru = (now.getUTCHours() - 5 + 24) % 24;
      const startsAt = now;

      let endsAt = new Date(now);
      if (shiftType === 'MORNING') {
        // Si estamos en turno MORNING, vence a las 18:00 PM Perú (23:00 UTC)
        // Si estamos en NIGHT, vence mañana a las 18:00 PM Perú
        if (hourPeru >= 6 && hourPeru < 18) {
          endsAt.setUTCHours(23, 0, 0, 0); // Hoy 18:00 PM Perú
        } else {
          endsAt.setUTCDate(endsAt.getUTCDate() + 1);
          endsAt.setUTCHours(23, 0, 0, 0); // Mañana 18:00 PM Perú
        }
      } else if (shiftType === 'NIGHT') {
        // Si estamos en turno NIGHT, vence mañana a las 06:00 AM Perú (11:00 UTC)
        // Si estamos en MORNING, vence hoy a las 06:00 AM Perú
        if (hourPeru >= 6) {
          // Ya pasó la madrugada → vence mañana
          endsAt.setUTCDate(endsAt.getUTCDate() + 1);
          endsAt.setUTCHours(11, 0, 0, 0); // Mañana 06:00 AM Perú
        } else {
          endsAt.setUTCHours(11, 0, 0, 0); // Hoy 06:00 AM Perú
        }
      } else {
        // BOTH: vence en 24 horas
        endsAt.setHours(endsAt.getHours() + 24);
      }

      const row = await client.query<{ id: string }>(
        `INSERT INTO driver_shift_subscriptions
           (driver_id, shift_type, status, paid_amount, payment_method,
            starts_at, ends_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [driverId, shiftType, newStatus, amount, paymentMethod ?? 'EFECTIVO', startsAt, endsAt],
      );

      res.status(201).json({
        subscription: {
          id: row.rows[0].id,
          driverId,
          shiftType,
          status: newStatus,
          paidAmount: amount,
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
        },
      });
    });
  } catch (err) {
    console.error('[AdminShifts] create:', err);
    res.status(500).json({ error: 'No pudimos asignar el turno' });
  }
});

/**
 * DELETE /admin/driver-shifts/:id
 *
 * Cancela una suscripción activa.
 */
router.delete('/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const { reason } = req.body as { reason?: string };

  try {
    const sub = await queryOne<{ id: string; status: string }>(
      `SELECT id, status FROM driver_shift_subscriptions WHERE id = $1`,
      [id],
    );

    if (!sub) {
      res.status(404).json({ error: 'Suscripción no encontrada' });
      return;
    }

    if (sub.status !== 'ACTIVE' && sub.status !== 'PENDING') {
      res.status(409).json({ error: 'La suscripción ya no está activa ni pendiente' });
      return;
    }

    await query(
      `UPDATE driver_shift_subscriptions
          SET status = 'CANCELLED',
              cancelled_at = now(),
              cancelled_by = $1,
              cancel_reason = $2
        WHERE id = $3`,
      [req.user!.userId, reason ?? 'Cancelada por administrador', id],
    );

    res.json({ ok: true });
  } catch (err) {
    console.error('[AdminShifts] cancel:', err);
    res.status(500).json({ error: 'No pudimos cancelar la suscripción' });
  }
});

export default router;
