import type { NextFunction, Request, Response } from 'express'
import { query, withTransaction } from '../db'
import { auditarAdmin } from './adminAudit'

// ============================================================
// Ajustes de la plataforma (2026-11-30)
// ============================================================
// Hoy uno solo: si Courier está abierto a los clientes. Se lee en cada pedido
// de catálogo o checkout, así que va con una caché corta en memoria. Con varias
// instancias, la otra se entera a los `CACHE_MS` como mucho.

const CACHE_MS = 10_000
// UUID fijo para el `target_id` de admin_audit: un ajuste no es una fila con id.
const SETTING_TARGET_ID = '00000000-0000-0000-0000-000000000001'

let cache: { courierEnabled: boolean; at: number } | null = null

export interface Ajustes {
  courierEnabled: boolean
  updatedAt: string | null
}

export async function leerAjustes(): Promise<Ajustes> {
  const rows = await query<{ value: unknown; updated_at: string }>(
    `SELECT value, updated_at FROM platform_settings WHERE key = 'courier_enabled'`,
  )
  // Sin fila (base sin la migración 102): Courier sigue como estaba, abierto.
  const courierEnabled = rows[0] ? rows[0].value === true : true
  cache = { courierEnabled, at: Date.now() }
  return { courierEnabled, updatedAt: rows[0]?.updated_at ?? null }
}

export async function courierHabilitado(): Promise<boolean> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.courierEnabled
  return (await leerAjustes()).courierEnabled
}

export async function cambiarCourier(enabled: boolean, adminId: string, reason: string): Promise<Ajustes> {
  await withTransaction(async (client) => {
    const previo = await client.query<{ value: unknown }>(
      `SELECT value FROM platform_settings WHERE key = 'courier_enabled' FOR UPDATE`,
    )
    await client.query(
      `INSERT INTO platform_settings (key, value, updated_at, updated_by)
       VALUES ('courier_enabled', $1::jsonb, now(), $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = $2`,
      [JSON.stringify(enabled), adminId],
    )
    await auditarAdmin(
      {
        adminId,
        action: 'SETTING_UPDATED',
        targetType: 'SETTING',
        targetId: SETTING_TARGET_ID,
        reason,
        snapshot: { key: 'courier_enabled', before: previo.rows[0]?.value ?? null, after: enabled },
      },
      client,
    )
  })
  cache = null
  return leerAjustes()
}

/**
 * Corta lo que sirve para EMPEZAR un pedido de Courier: catálogo, carta y
 * checkout. Lo que ya está en curso (seguimiento, destino, pago, ofertas)
 * sigue funcionando, para no dejar a nadie con comida pagada a medio camino.
 */
const RUTAS_COURIER: Array<[string, RegExp]> = [
  ['GET', /^\/courier\/discovery\/?$/],
  ['GET', /^\/merchants\/?$/],
  ['GET', /^\/catalog(\/.*)?$/],
  ['GET', /^\/merchants\/[^/]+\/menu\/?$/],
  ['POST', /^\/merchants\/[^/]+\/checkout(-preview)?\/?$/],
]

export async function bloquearCourierApagado(req: Request, res: Response, next: NextFunction) {
  const ruta = req.path
  if (!RUTAS_COURIER.some(([m, re]) => m === req.method && re.test(ruta))) return next()
  try {
    if (await courierHabilitado()) return next()
  } catch {
    // Si no se puede leer el ajuste, no se corta el servicio por eso.
    return next()
  }
  res.status(409).json({
    code: 'courier_deshabilitado',
    error: 'Los pedidos a restaurantes y tiendas no están disponibles por ahora.',
  })
}
