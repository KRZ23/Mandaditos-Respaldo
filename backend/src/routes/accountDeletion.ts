import { Router, Request, Response } from 'express'
import express from 'express'
import { z } from 'zod'
import { query, queryOne } from '../db'
import { requireAuth, requireRole } from '../middleware/auth'
import { deletionRequestLimiter } from '../middleware/rateLimit'
import { auditarAdmin } from '../services/adminAudit'
import {
  borrarCuenta,
  buscarCuentaPorCorreo,
  motivoQueImpideBorrar,
  registrarSolicitudWeb,
} from '../services/accountDeletion'
import { paginaBorrado } from '../views/borrarCuenta'
import { paginaPrivacidad } from '../views/privacidad'

// ============================================================
// Borrado de cuenta (ciclo 66)
// ============================================================
// Tres caminos para lo mismo:
//
//   - `DELETE /users/me` — el de la app, con sesión. Es el que exige Play.
//   - `GET|POST /borrar-cuenta` — la página pública, para quien ya desinstaló.
//     Deja una solicitud; no borra.
//   - `/admin/account-deletions` — la bandeja donde esas solicitudes se
//     resuelven, que es lo que evita que la página pública sea un buzón sin
//     fondo.

const router = Router()

/**
 * ¿Puedo borrar mi cuenta ahora?
 *
 * Existe aparte del `DELETE` para que la pantalla pueda avisar ANTES de que la
 * persona se decida. Enterarse de que hay un pedido en curso después de
 * confirmar "sí, borrala" es hacerle vivir el susto para nada.
 */
router.get('/users/me/deletion', requireAuth, async (req: Request, res: Response) => {
  try {
    const bloqueo = await motivoQueImpideBorrar(req.user!.userId, req.user!.role)
    res.json({
      canDelete: bloqueo === null,
      reason: bloqueo?.code ?? null,
      message: bloqueo?.message ?? null,
    })
  } catch (err) {
    console.error('[BorrarCuenta] elegibilidad error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/** Borrar mi cuenta. Sin vuelta atrás. */
router.delete('/users/me', requireAuth, async (req: Request, res: Response) => {
  try {
    // Se vuelve a comprobar acá y no se confía en lo que vio la pantalla: entre
    // que la abrió y que confirmó pudo aceptar un pedido.
    const bloqueo = await motivoQueImpideBorrar(req.user!.userId, req.user!.role)
    if (bloqueo) {
      res.status(409).json({ error: bloqueo.message, code: bloqueo.code })
      return
    }

    await borrarCuenta(req.user!.userId)
    // 200 y no 204: la app necesita leer algo para saber que salió bien.
    res.json({ success: true })
  } catch (err) {
    console.error('[BorrarCuenta] borrado error:', err)
    res.status(500).json({ error: 'No se pudo borrar la cuenta' })
  }
})

// ── La página pública ──
//
// Sin sesión y sin la app: es literalmente el requisito de Play. Va en HTML
// servido por el backend y no en una web aparte para que no haya un segundo
// despliegue que se pueda caer sin que nadie se entere; la URL es la que se
// pega en la ficha de Play Console.

const solicitudSchema = z.object({
  email: z.string().trim().email('Escribí un correo válido').max(255),
  notes: z.string().trim().max(1000).optional(),
})

// Ciclo 67. Va en este router y no en uno propio porque es la otra mitad de lo
// mismo: las dos páginas públicas que Play mira antes de aprobar el envío.
router.get('/privacidad', (_req: Request, res: Response) => {
  res.type('html').send(paginaPrivacidad())
})

router.get('/borrar-cuenta', (_req: Request, res: Response) => {
  res.type('html').send(paginaBorrado({ estado: 'formulario' }))
})

router.post(
  '/borrar-cuenta',
  deletionRequestLimiter,
  // Solo acá: el resto de la API habla JSON, y un formulario HTML manda
  // `application/x-www-form-urlencoded`.
  express.urlencoded({ extended: false, limit: '8kb' }),
  async (req: Request, res: Response) => {
    const parsed = solicitudSchema.safeParse(req.body)
    if (!parsed.success) {
      res
        .status(400)
        .type('html')
        .send(paginaBorrado({ estado: 'error', mensaje: parsed.error.errors[0].message }))
      return
    }

    try {
      await registrarSolicitudWeb({
        email: parsed.data.email,
        notes: parsed.data.notes ?? null,
        ip: req.ip ?? null,
      })
    } catch (err) {
      console.error('[BorrarCuenta] solicitud web error:', err)
      res
        .status(500)
        .type('html')
        .send(paginaBorrado({ estado: 'error', mensaje: 'No pudimos registrar la solicitud. Prueba de nuevo en un rato.' }))
      return
    }

    // La respuesta es la misma exista o no la cuenta. Decir "ese correo no
    // está registrado" convertiría el formulario en una forma de averiguar
    // quién usa la app.
    res.type('html').send(paginaBorrado({ estado: 'recibido' }))
  },
)

// ── La bandeja del panel ──

router.use('/admin/account-deletions', requireAuth, requireRole('PLATFORM_ADMIN'))

router.get('/admin/account-deletions', async (_req: Request, res: Response) => {
  try {
    const filas = await query(
      `SELECT id, email, notes, requested_at, handled_at, outcome
         FROM account_deletion_requests
        ORDER BY handled_at IS NOT NULL, requested_at DESC
        LIMIT 200`,
    )
    res.json(filas)
  } catch (err) {
    console.error('[BorrarCuenta] bandeja error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

const resolverSchema = z.object({
  /** `false` cuando el admin comprobó que quien pide no es el dueño. */
  execute: z.boolean(),
  reason: z.string().trim().min(3).max(300),
})

/**
 * Resolver una solicitud de la web.
 *
 * Es el admin quien confirma que quien escribió es el dueño del correo —por
 * teléfono, por el chat, como sea—. La página no puede hacerlo sola: bastaría
 * saber el correo de otro para borrarle la cuenta.
 */
router.post('/admin/account-deletions/:id/resolve', async (req: Request, res: Response) => {
  const parsed = resolverSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.errors[0].message })
    return
  }

  try {
    const solicitud = await queryOne<{ id: string; email: string; handled_at: Date | null }>(
      'SELECT id, email, handled_at FROM account_deletion_requests WHERE id = $1',
      [req.params.id],
    )
    if (!solicitud) {
      res.status(404).json({ error: 'Solicitud no encontrada' })
      return
    }
    if (solicitud.handled_at) {
      res.status(409).json({ error: 'Esa solicitud ya está resuelta' })
      return
    }

    let outcome: 'DELETED' | 'NOT_FOUND' | 'REJECTED' = 'REJECTED'

    if (parsed.data.execute) {
      const cuenta = await buscarCuentaPorCorreo(solicitud.email)
      if (!cuenta) {
        outcome = 'NOT_FOUND'
      } else {
        const bloqueo = await motivoQueImpideBorrar(cuenta.id, cuenta.role)
        if (bloqueo) {
          res.status(409).json({ error: bloqueo.message, code: bloqueo.code })
          return
        }
        await borrarCuenta(cuenta.id)
        outcome = 'DELETED'
        await auditarAdmin({
          adminId: req.user!.userId,
          action: 'USER_DELETED',
          targetType: 'USER',
          targetId: cuenta.id,
          reason: parsed.data.reason,
          // La lápida ya no dice de quién era: esta fila es lo único que queda
          // para atender un "¿por qué desapareció mi cuenta?".
          snapshot: { email: solicitud.email, requestId: solicitud.id },
        })
      }
    }

    await query(
      `UPDATE account_deletion_requests
          SET handled_at = now(), handled_by = $2, outcome = $3
        WHERE id = $1`,
      [solicitud.id, req.user!.userId, outcome],
    )

    res.json({ outcome })
  } catch (err) {
    console.error('[BorrarCuenta] resolver error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
