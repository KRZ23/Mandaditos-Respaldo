import { Router, Request, Response } from 'express'
import { requireAuth } from '../middleware/auth'
import { queryOne } from '../db'
import { requireMerchantMember, requireMerchantOwner } from '../middleware/merchant'
import { isMercadoPagoConfigured } from '../config/mercadopago'
import { isSecretBoxConfigured } from '../services/secretBox'
import {
  ConexionInvalida,
  completarConexion,
  desconectar,
  estadoDeCuenta,
  iniciarConexion,
} from '../services/merchantPaymentAccounts'

// ============================================================
// MANDADITOS SAC - Conectar la cuenta de Mercado Pago del comercio
// ============================================================
// El dinero de la comida entra a la cuenta del comercio, no a la de
// Mandaditos (Split de Pagos 1:1). Para eso el dueño autoriza a la aplicación
// de Mandaditos desde su cuenta de Mercado Pago, una vez.
//
//   GET    /merchant/:merchantId/payment-account          estado (miembros)
//   POST   /merchant/:merchantId/payment-account/connect  → { authorizeUrl } (dueño)
//   DELETE /merchant/:merchantId/payment-account          desconectar (dueño)
//   GET    /mercadopago/oauth/callback                    vuelta del OAuth (pública)

const router = Router()

router.use('/merchant/:merchantId/payment-account', requireAuth, requireMerchantMember)

router.get('/merchant/:merchantId/payment-account', async (req: Request, res: Response) => {
  try {
    // Ciclo 81: además de la cuenta de Mercado Pago, el modo de cobro y el QR
    // de Yape del modo manual. Es uno u otro.
    const m = await queryOne<{
      payment_mode: string
      payment_qr_file_name: string | null
      payment_qr_holder: string | null
      payment_qr_phone: string | null
    }>(
      `SELECT payment_mode, payment_qr_file_name, payment_qr_holder, payment_qr_phone
         FROM merchants WHERE id = $1`,
      [req.merchant!.id],
    )
    const base = process.env.APP_URL?.replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`
    res.json({
      provider: 'MERCADOPAGO',
      available: isMercadoPagoConfigured() && isSecretBoxConfigured(),
      ...(await estadoDeCuenta(req.merchant!.id)),
      paymentMode: m?.payment_mode ?? 'MERCADOPAGO',
      qr: m?.payment_qr_file_name
        ? {
            url: `${base}/merchant-images/${m.payment_qr_file_name}`,
            holder: m.payment_qr_holder,
            phone: m.payment_qr_phone,
          }
        : null,
    })
  } catch (err) {
    console.error('[MpConnect] estado:', err)
    res.status(500).json({ error: 'No se pudo consultar la cuenta de cobro' })
  }
})

// Solo el dueño: cambiar a dónde va el dinero de las ventas es lo más delicado
// que se puede hacer con un comercio (ver `requireMerchantOwner`).
router.post(
  '/merchant/:merchantId/payment-account/connect',
  requireMerchantOwner,
  async (req: Request, res: Response) => {
    if (!isMercadoPagoConfigured() || !isSecretBoxConfigured()) {
      res.status(503).json({ error: 'Los cobros con Mercado Pago todavía no están habilitados.' })
      return
    }
    try {
      const authorizeUrl = await iniciarConexion(req.merchant!.id, req.user!.userId)
      res.json({ authorizeUrl })
    } catch (err) {
      console.error('[MpConnect] iniciar:', err)
      res.status(500).json({ error: 'No se pudo iniciar la conexión' })
    }
  },
)

router.delete(
  '/merchant/:merchantId/payment-account',
  requireMerchantOwner,
  async (req: Request, res: Response) => {
    try {
      await desconectar(req.merchant!.id)
      res.json({ ok: true })
    } catch (err) {
      console.error('[MpConnect] desconectar:', err)
      res.status(500).json({ error: 'No se pudo desconectar la cuenta' })
    }
  },
)

/**
 * A dónde vuelve el navegador del dueño. Al panel si se conoce su URL; si no,
 * una página mínima, que es lo que pasa en desarrollo.
 */
function volver(res: Response, resultado: 'ok' | 'error', mensaje: string) {
  const panel = process.env.MERCHANT_PANEL_URL?.replace(/\/$/, '')
  if (panel) {
    const q = new URLSearchParams({ mp: resultado, ...(resultado === 'error' ? { motivo: mensaje } : {}) })
    // El panel es una sola página: lee `?mp=` al cargar y abre Configuración.
    res.redirect(303, `${panel}/?${q}`)
    return
  }
  const titulo = resultado === 'ok' ? 'Cuenta conectada' : 'No se pudo conectar'
  const seguro = mensaje.replace(/[<>&"]/g, '')
  res
    .status(resultado === 'ok' ? 200 : 400)
    .type('html')
    .send(
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
        `<title>${titulo}</title><body style="font-family:sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem">` +
        `<h1>${titulo}</h1><p>${seguro}</p><p>Ya puedes cerrar esta pestaña y volver al panel.</p></body>`,
    )
}

// Pública por necesidad: quien llega es el navegador del dueño redirigido por
// Mercado Pago, sin nuestro JWT. Lo que la protege es el `state`, que solo
// existe si un dueño autenticado abrió la conexión hace menos de 10 minutos.
router.get('/mercadopago/oauth/callback', async (req: Request, res: Response) => {
  const code = typeof req.query.code === 'string' ? req.query.code : ''
  const state = typeof req.query.state === 'string' ? req.query.state : ''

  // El dueño tocó "cancelar" en Mercado Pago.
  if (!code || !state) {
    volver(res, 'error', 'La autorización se canceló en Mercado Pago.')
    return
  }

  try {
    await completarConexion(state, code)
    volver(res, 'ok', 'Tu cuenta de Mercado Pago quedó conectada. Las ventas pagadas en la app entran directo a ella.')
  } catch (err) {
    if (err instanceof ConexionInvalida) {
      volver(res, 'error', err.message)
      return
    }
    console.error('[MpConnect] callback:', err)
    volver(res, 'error', 'Mercado Pago no confirmó la autorización. Vuelve a intentarlo desde el panel.')
  }
})

export default router
