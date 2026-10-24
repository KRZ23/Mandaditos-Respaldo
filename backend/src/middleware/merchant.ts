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
export type GroupRole = 'GROUP_OWNER' | 'GROUP_MANAGER'

declare global {
  namespace Express {
    interface Request {
      /**
       * Comercio (local) del que se comprobó la pertenencia, y con qué papel.
       *
       * Ciclo 83: `groupRole` es el papel en el GRUPO del local, si lo tiene.
       * Quien maneja el grupo entra a cualquier local suyo, pero en el local es
       * `STAFF` salvo que también figure como dueño ahí: la cuenta de cobro, el
       * horario y el personal de un franquiciado son suyos, no del grupo.
       */
      merchant?: {
        id: string
        role: MerchantRole
        groupId: string
        groupRole: GroupRole | null
        /** Cuántos locales tiene el grupo. Con uno, el grupo es invisible. */
        localesEnGrupo: number
      }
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
    const existe = await queryOne<{ group_id: string; locales: number }>(
      `SELECT m.group_id,
              (SELECT count(*)::int FROM merchants x WHERE x.group_id = m.group_id) AS locales
         FROM merchants m WHERE m.id = $1`,
      [merchantId],
    )
    if (!existe) {
      res.status(404).json({ error: 'Comercio no encontrado' })
      return
    }
    req.merchant = {
      id: merchantId,
      role: 'OWNER',
      groupId: existe.group_id,
      groupRole: 'GROUP_OWNER',
      localesEnGrupo: existe.locales,
    }
    next()
    return
  }

  // Dos caminos de entrada: ser del local (`merchant_users`) o ser del grupo
  // del local (`group_users`). Con ninguno, 404 como siempre.
  const fila = await queryOne<{
    merchant_role: MerchantRole | null
    group_role: GroupRole | null
    group_id: string
    locales: number
  }>(
    `SELECT mu.merchant_role, gu.group_role, m.group_id,
            (SELECT count(*)::int FROM merchants x WHERE x.group_id = m.group_id) AS locales
       FROM merchants m
       LEFT JOIN merchant_users mu ON mu.merchant_id = m.id AND mu.user_id = $2
       LEFT JOIN group_users gu ON gu.group_id = m.group_id AND gu.user_id = $2
      WHERE m.id = $1`,
    [merchantId, req.user!.userId],
  )

  if (!fila || (!fila.merchant_role && !fila.group_role)) {
    res.status(404).json({ error: 'Comercio no encontrado' })
    return
  }

  req.merchant = {
    id: merchantId,
    role: fila.merchant_role ?? 'STAFF',
    groupId: fila.group_id,
    groupRole: fila.group_role,
    localesEnGrupo: fila.locales,
  }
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

/** El grupo entero: cartas, biblioteca, locales y reportes consolidados. */
export function requireGroupManager(req: Request, res: Response, next: NextFunction) {
  if (!req.merchant?.groupRole) {
    res.status(403).json({ error: 'Solo quien maneja el grupo puede hacer esto' })
    return
  }
  next()
}

/**
 * ¿Puede editar la biblioteca del grupo (nombre, precio base, opciones) y sus
 * cartas?
 *
 * Con un solo local el grupo es invisible y la carta se edita como siempre:
 * cualquiera del local, igual que antes del ciclo 83. Con dos o más, solo quien
 * maneja el grupo: el franquiciado cambia lo suyo con excepciones.
 */
export function puedeEditarBiblioteca(req: Request): boolean {
  const m = req.merchant
  if (!m) return false
  return m.groupRole !== null || m.localesEnGrupo <= 1
}
