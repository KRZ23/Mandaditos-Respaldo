import type { PoolClient } from 'pg'
import { query, queryOne } from '../db'

// ============================================================
// MANDADITOS SAC - La carta de un local (ciclo 83)
// ============================================================
// "Qué vende este local y a cuánto" tiene UNA respuesta: `fn_carta_del_local`
// en la base. La carta pública, el checkout y el panel la leen de ahí, y por eso
// el cliente no puede ver un precio y pagar otro.
//
// Precio: local > carta > base, salvo producto bloqueado por el grupo. Agotado,
// oculto y stock son del local. Ver plan/83-grupos-cartas-y-locales.md.

export interface FilaCarta {
  item_id: string
  list_id: string | null
  category_id: string | null
  name: string
  description: string | null
  photo_url: string | null
  base_price: string
  price: string
  is_available: boolean
  stock: number | null
  prep_minutes_override: number | null
  requires_age_check: boolean
  sale_starts_at: string | null
  sale_ends_at: string | null
  sort_order: number
  owner_merchant_id: string | null
  price_locked: boolean
  is_hidden: boolean
  local_price: string | null
  list_price_override: string | null
  sold_out: boolean
}

const COLUMNAS = `item_id, list_id, category_id, name, description, photo_url, base_price, price,
  is_available, stock, prep_minutes_override, requires_age_check,
  sale_starts_at::text, sale_ends_at::text, sort_order, owner_merchant_id, price_locked,
  is_hidden, local_price, list_price_override, sold_out`

/**
 * La carta del local. `incluirOcultos` solo para el panel: el cliente y el
 * checkout nunca ven lo que el local ocultó.
 */
export async function cartaDelLocal(
  merchantId: string,
  opts: { incluirOcultos?: boolean; itemIds?: string[]; client?: PoolClient; listId?: string | null } = {},
): Promise<FilaCarta[]> {
  // Plan 84: con `listId`, solo esa carta (y sin los productos sueltos del local).
  const params: unknown[] = [merchantId, opts.listId ?? null]
  const filtros: string[] = []
  if (!opts.incluirOcultos) filtros.push('NOT is_hidden')
  if (opts.itemIds) {
    params.push(opts.itemIds)
    filtros.push(`item_id = ANY($${params.length})`)
  }
  const sql = `SELECT ${COLUMNAS} FROM fn_carta_del_local($1, $2::uuid)
    ${filtros.length ? 'WHERE ' + filtros.join(' AND ') : ''}
    ORDER BY sort_order, name`
  if (opts.client) return (await opts.client.query<FilaCarta>(sql, params)).rows
  return query<FilaCarta>(sql, params)
}

/** Las cartas que vende un local, en su orden. */
export async function cartasDelLocal(merchantId: string): Promise<{ id: string; name: string }[]> {
  return query<{ id: string; name: string }>(
    `SELECT l.id, l.name
       FROM merchant_menu_lists ml JOIN menu_lists l ON l.id = ml.list_id
      WHERE ml.merchant_id = $1
      ORDER BY l.sort_order, l.created_at, l.id`,
    [merchantId],
  )
}

/**
 * El local que resuelve un producto cuando la petición no lo dice.
 *
 * La app publicada pide las opciones con `/menu-items/:id/options`, sin
 * comercio. Mientras el grupo tenga un solo local la respuesta es inequívoca;
 * con varios, devuelve null y las opciones salen sin las excepciones de ningún
 * local (el checkout las vuelve a validar contra el local real).
 */
export async function localUnicoDelProducto(itemId: string): Promise<string | null> {
  const fila = await queryOne<{ id: string | null }>(
    `SELECT CASE WHEN count(*) = 1 THEN (array_agg(m.id))[1] END AS id
       FROM menu_items i JOIN merchants m ON m.group_id = i.group_id
      WHERE i.id = $1 AND m.status = 'ACTIVE'`,
    [itemId],
  )
  return fila?.id ?? null
}

/**
 * De qué carta es un pedido: la única que vende el local, o la única que
 * contiene todas sus líneas. Si es ambiguo, null — la app nueva la mandará.
 */
export async function cartaDelPedido(
  client: PoolClient,
  merchantId: string,
  itemIds: string[],
): Promise<string | null> {
  const { rows } = await client.query<{ list_id: string }>(
    `SELECT ml.list_id
       FROM merchant_menu_lists ml
      WHERE ml.merchant_id = $1
        AND NOT EXISTS (
          SELECT 1 FROM unnest($2::uuid[]) AS x(item_id)
           WHERE NOT EXISTS (
             SELECT 1 FROM menu_list_items li WHERE li.list_id = ml.list_id AND li.item_id = x.item_id
           )
        )`,
    [merchantId, itemIds],
  )
  return rows.length === 1 ? rows[0].list_id : null
}

/**
 * Plan 84: la carta, si este local la vende y está publicada. `null` si no:
 * una carta ajena o despublicada no se le muestra ni se le cobra al cliente.
 */
export async function cartaPublicadaDelLocal(
  merchantId: string,
  listId: string,
  client?: PoolClient,
): Promise<{ id: string; name: string; logo_file_name: string | null } | null> {
  const sql = `SELECT l.id, l.name, l.logo_file_name
       FROM merchant_menu_lists ml JOIN menu_lists l ON l.id = ml.list_id
      WHERE ml.merchant_id = $1 AND ml.list_id = $2 AND l.is_published`
  const filas = client
    ? (await client.query<{ id: string; name: string; logo_file_name: string | null }>(sql, [merchantId, listId])).rows
    : await query<{ id: string; name: string; logo_file_name: string | null }>(sql, [merchantId, listId])
  return filas[0] ?? null
}
