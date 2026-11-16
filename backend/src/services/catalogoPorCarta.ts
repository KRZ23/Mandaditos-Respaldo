import { query } from '../db'
import { CATALOG_PAGE_SIZE, sqlPrepVisible } from '../config/merchants'
import { SQL_COMERCIO_PEDIBLE } from './merchantAvailability'
import { promosVigentes } from './menuPricing'

// ============================================================
// Catálogo por carta (plan 84)
// ============================================================
// El cliente elige QUÉ comer ("Pizzas del Puerto"), no qué local. Cada carta
// publicada sale una vez, atendida por el local pedible más cercano cuyo radio
// cubre la dirección. Si ninguno la cubre pero hay uno a menos de
// CATALOGO_FUERA_DE_ZONA_KM, la carta sale marcada `outOfZone`: así el cliente
// sabe que existe aunque hoy no le llegue. `GET /merchants` sigue para las
// builds anteriores.

const FUERA_DE_ZONA_KM = Number(process.env.CATALOGO_FUERA_DE_ZONA_KM ?? 15)

const SQL_DISTANCIA = `6371 * acos(LEAST(1, GREATEST(-1,
    cos(radians($1)) * cos(radians(m.lat)) * cos(radians(m.lng) - radians($2))
    + sin(radians($1)) * sin(radians(m.lat)))))`

export interface FilaLocalDeCarta {
  list_id: string
  list_name: string
  list_logo: string | null
  merchant_id: string
  merchant_name: string
  kind: string
  merchant_logo: string | null
  address: string
  distancia_km: string
  prep_minutes: number
  menu_version: number
  cubre: boolean
}

/**
 * Una fila por carta con el local elegido. `listId` restringe a una sola carta
 * (el `resolve` del carrito al cambiar de dirección).
 */
export async function localesPorCarta(opts: {
  lat: number
  lng: number
  kind?: string | null
  q?: string | null
  listId?: string | null
  limite?: number
}): Promise<FilaLocalDeCarta[]> {
  return query<FilaLocalDeCarta>(
    `WITH candidatos AS (
       SELECT l.id AS list_id, l.name AS list_name, l.logo_file_name AS list_logo,
              m.id AS merchant_id, m.name AS merchant_name, m.kind, m.logo_file_name AS merchant_logo,
              m.address, ${SQL_DISTANCIA} AS dist, m.delivery_radius_km,
              ${sqlPrepVisible('m')} AS prep_minutes, m.menu_version
         FROM menu_lists l
         JOIN merchant_menu_lists ml ON ml.list_id = l.id
         JOIN merchants m ON m.id = ml.merchant_id
        WHERE l.is_published
          AND ${SQL_COMERCIO_PEDIBLE}
          AND ($3::text IS NULL OR m.kind = $3)
          AND ($5::uuid IS NULL OR l.id = $5)
          AND ($4::text IS NULL
               OR l.name ILIKE '%' || $4 || '%'
               OR m.name ILIKE '%' || $4 || '%'
               OR EXISTS (SELECT 1 FROM menu_list_items li JOIN menu_items i ON i.id = li.item_id
                           WHERE li.list_id = l.id AND NOT i.is_archived
                             AND i.name ILIKE '%' || $4 || '%'))
     ),
     elegido AS (
       SELECT DISTINCT ON (list_id) *, dist <= delivery_radius_km AS cubre
         FROM candidatos
        WHERE dist <= delivery_radius_km OR dist <= $6
        ORDER BY list_id, (dist <= delivery_radius_km) DESC, dist
     )
     SELECT list_id, list_name, list_logo, merchant_id, merchant_name, kind, merchant_logo, address,
            round(dist::numeric, 2) AS distancia_km, prep_minutes, menu_version, cubre
       FROM elegido
      ORDER BY cubre DESC, dist
      LIMIT $7`,
    [opts.lat, opts.lng, opts.kind ?? null, opts.q ?? null, opts.listId ?? null, FUERA_DE_ZONA_KM, opts.limite ?? CATALOG_PAGE_SIZE],
  )
}

export async function catalogoPorCarta(opts: {
  lat: number
  lng: number
  kind?: string | null
  q?: string | null
  userId: string
}) {
  const filas = await localesPorCarta(opts)
  const promos = filas.length ? await promosVigentes([...new Set(filas.map((f) => f.merchant_id))], opts.userId) : []
  return filas.map((f) => ({
    listId: f.list_id,
    name: f.list_name,
    // Sin logo propio, la carta usa el del local (los grupos de uno no tienen).
    logoFileName: f.list_logo ?? f.merchant_logo,
    kind: f.kind,
    merchantId: f.merchant_id,
    merchantName: f.merchant_name,
    address: f.address,
    distanceKm: Number(f.distancia_km),
    prepMinutes: f.prep_minutes,
    outOfZone: !f.cubre,
    promoCount: f.cubre ? promos.filter((p) => p.merchantId === f.merchant_id).length : 0,
    promoBannerUrl: f.cubre ? (promos.find((p) => p.merchantId === f.merchant_id && p.bannerUrl)?.bannerUrl ?? null) : null,
  }))
}
