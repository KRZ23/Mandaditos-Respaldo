import { Request, Response, NextFunction } from 'express'
import { queryOne } from '../db'

// ============================================================
// MANDADITOS SAC - Quién puede tocar un comercio (ciclo 44)
// ============================================================
// El JWT dice quién eres, no qué comercio manejas. Esa relación vive en
// `merchant_users` porque una persona puede llevar dos locales, y un claim fijo
// en el token obligaría a re-loguearse para cambiar de uno a otro.
//
// Se monta con un solo `router.use('/merchant/:merchantId', ...)` por archivo,
// no ruta por ruta: es el patrón del ciclo 39 con `PLATFORM_ADMIN`, y su razón
// es que **una ruta nueva nazca protegida** en vez de nacer abierta y depender
// de que alguien se acuerde.

export type MerchantRole = 'OWNER' | 'STAFF'

declare global {
  namespace Express {
    interface Request {
      /** Comercio del que se comprobó la pertenencia, y con qué papel. */
      merchant?: { id: string; role: MerchantRole }
    }
  }
}

/**
 * Exige que el autenticado pertenezca al comercio de `:merchantId`.
 *
 * El admin de plataforma pasa siempre: modera comercios, revisa incidentes y
 * resuelve reclamos, y pedirle que se dé de alta como STAFF de cada local para
 * poder mirar sería inventarse un trámite. Entra como `OWNER` a efectos de
 * permisos, y lo que haga queda en `admin_audit` como todo lo suyo.
 *
 * 404 y no 403 cuando no pertenece: responder "existe pero no es tuyo" deja
 * enumerar comercios ajenos probando UUIDs. Misma disciplina que el ciclo 28.
 */
export async function requireMerchantMember(req: Request, res: Response, next: NextFunction) {
  // Express 5 tipa los params como `string | string[]`. Un array llegaría de
  // una ruta con el mismo nombre repetido, que acá no existe, pero el tipo hay
  // que estrecharlo igual antes de meterlo en una consulta.
  const merchantId = typeof req.params.merchantId === 'string' ? req.params.merchantId : undefined
  if (!merchantId) {
    res.status(400).json({ error: 'Falta el comercio' })
    return
  }

  if (req.user?.role === 'PLATFORM_ADMIN') {
    const existe = await queryOne<{ id: string }>('SELECT id FROM merchants WHERE id = $1', [
      merchantId,
    ])
    if (!existe) {
      res.status(404).json({ error: 'Comercio no encontrado' })
      return
    }
    req.merchant = { id: merchantId, role: 'OWNER' }
    next()
    return
  }

  const fila = await queryOne<{ merchant_role: MerchantRole }>(
    `SELECT mu.merchant_role
       FROM merchant_users mu
       JOIN merchants m ON m.id = mu.merchant_id
      WHERE mu.merchant_id = $1 AND mu.user_id = $2`,
    [merchantId, req.user!.userId],
  )

  if (!fila) {
    res.status(404).json({ error: 'Comercio no encontrado' })
    return
  }

  req.merchant = { id: merchantId, role: fila.merchant_role }
  next()
}

/**
 * Además de pertenecer, ser dueño.
 *
 * La separación importa en lo que cuesta plata o deja fuera a alguien: cambiar
 * la cuenta de cobro, dar de alta a otra persona, cerrar el local. Marcar un
 * plato como agotado o mover el tiempo de preparación lo hace el que atiende, y
 * pedirle el dueño para eso convertiría la herramienta en un estorbo — que es
 * exactamente lo que hace que los locales dejen de mantener su carta al día.
 */
export function requireMerchantOwner(req: Request, res: Response, next: NextFunction) {
  if (req.merchant?.role !== 'OWNER') {
    res.status(403).json({ error: 'Solo el dueño del comercio puede hacer esto' })
    return
  }
  next()
}
