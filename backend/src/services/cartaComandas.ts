import type { PoolClient } from 'pg'
import { query, queryOne, withTransaction } from '../db'
import { ComandasError, conexionDelGrupo, llamar, type Conexion } from './comandas'

// ============================================================
// MANDADITOS SAC - La carta sincronizada con Comandas (ciclo 82, parte 2)
// ============================================================
// Comandas es dueño de lo operativo: nombre, precio base, PLU, si una sede lo
// vende y si está agotado (también por tamaño). Mandaditos, de lo comercial:
// foto, descripción, categoría y orden en la carta, opciones, promociones y el
// precio delivery. Ver la tabla "Quién es dueño de qué" del plan 82.
//
// Tres caminos llegan aquí:
//   · el asistente (una vez por grupo): propone parejas y el local confirma;
//   · el aviso de Comandas (`product`): se lee el producto y se aplica;
//   · la reconciliación (15 min): la carta entera, por si se perdió un aviso.
//
// Las tres terminan en `aplicarProducto`, que solo escribe si la versión es
// nueva y deja cada valor cambiado en `menu_sync_log`.

export interface DisponibilidadEnSede {
  location_id: string
  sellable: boolean
  available: boolean
  price: number
  variants: { id: string; available: boolean }[]
}

export interface ProductoComandas {
  id: string
  plu: string | null
  name: string
  price: number
  category: 'food' | 'drink'
  subcategory: string | null
  description: string | null
  image_url: string | null
  version: number
  owner_location_id: string | null
  variants: { id: string; name: string; price: number }[]
  locations: DisponibilidadEnSede[]
}

interface ItemMandaditos {
  id: string
  name: string
  price: string
  plu: string | null
  comandas_product_id: string | null
}

// ── Emparejar ────────────────────────────────────────────────────

/** "Pollo  a la Brasa ¼" → "pollo a la brasa 1/4": sin tildes, mayúsculas ni signos. */
export function normalizar(nombre: string): string {
  return nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/¼/g, '1/4')
    .replace(/½/g, '1/2')
    .toLowerCase()
    .replace(/[^a-z0-9/ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Parecido entre dos nombres ya normalizados: 1 = iguales, 0 = nada que ver. */
export function parecido(a: string, b: string): number {
  if (a === b) return 1
  if (!a || !b) return 0
  const fila = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let previo = fila[0]
    fila[0] = i
    for (let j = 1; j <= b.length; j++) {
      const guardado = fila[j]
      fila[j] = Math.min(fila[j] + 1, fila[j - 1] + 1, previo + (a[i - 1] === b[j - 1] ? 0 : 1))
      previo = guardado
    }
  }
  return 1 - fila[b.length] / Math.max(a.length, b.length)
}

/** Con este parecido o más, la pareja se propone como dudosa (el local decide). */
const UMBRAL_DUDOSA = 0.75

const PALABRAS_BEBIDA = /\b(bebida|chicha|gaseosa|cerveza|jugo|agua|inca|coca|limonada|refresco|vino|pisco|cafe|te|emoliente|maracuya)\b/

/** Para crear en Comandas lo que solo existe aquí: Comandas separa cocina y barra por esto. */
export function categoriaSugerida(nombre: string, categoria: string | null): 'food' | 'drink' {
  return PALABRAS_BEBIDA.test(normalizar(`${nombre} ${categoria ?? ''}`)) ? 'drink' : 'food'
}

export interface Pareja {
  itemId: string
  itemName: string
  itemPrice: number
  productId: string
  productName: string
  productPrice: number
  /** Por qué se propone: mismo código, mismo nombre, o nombre parecido. */
  motivo: 'plu' | 'nombre' | 'parecido'
  parecido: number
}

export interface Propuesta {
  seguras: Pareja[]
  dudosas: Pareja[]
  soloComandas: { productId: string; name: string; price: number; category: string }[]
  soloMandaditos: { itemId: string; name: string; price: number; suggestedCategory: 'food' | 'drink' }[]
  vinculados: number
}

/**
 * La propuesta del asistente. No escribe nada: es lo que el local revisa antes
 * de aplicar. Una pareja por producto, nunca dos productos a uno.
 */
export function proponer(items: (ItemMandaditos & { categoria: string | null })[], productos: ProductoComandas[]): Propuesta {
  const libres = items.filter((i) => !i.comandas_product_id)
  const yaVinculados = new Set(items.map((i) => i.comandas_product_id).filter(Boolean))
  const disponibles = productos.filter((p) => !yaVinculados.has(p.id))
  const usados = new Set<string>()
  const emparejados = new Set<string>()
  const seguras: Pareja[] = []
  const dudosas: Pareja[] = []

  const pareja = (i: ItemMandaditos, p: ProductoComandas, motivo: Pareja['motivo'], valor: number): Pareja => ({
    itemId: i.id,
    itemName: i.name,
    itemPrice: Number(i.price),
    productId: p.id,
    productName: p.name,
    productPrice: p.price,
    motivo,
    parecido: Math.round(valor * 100) / 100,
  })

  // 1. Mismo PLU
  for (const i of libres) {
    if (!i.plu) continue
    const p = disponibles.find((x) => !usados.has(x.id) && x.plu && x.plu.toLowerCase() === i.plu!.toLowerCase())
    if (p) {
      seguras.push(pareja(i, p, 'plu', 1))
      usados.add(p.id)
      emparejados.add(i.id)
    }
  }
  // 2. Mismo nombre normalizado
  for (const i of libres) {
    if (emparejados.has(i.id)) continue
    const n = normalizar(i.name)
    const p = disponibles.find((x) => !usados.has(x.id) && normalizar(x.name) === n)
    if (p) {
      seguras.push(pareja(i, p, 'nombre', 1))
      usados.add(p.id)
      emparejados.add(i.id)
    }
  }
  // 3. Parecidos: de mayor a menor parecido, uno a uno
  const candidatos: { i: ItemMandaditos; p: ProductoComandas; v: number }[] = []
  for (const i of libres) {
    if (emparejados.has(i.id)) continue
    for (const p of disponibles) {
      if (usados.has(p.id)) continue
      const v = parecido(normalizar(i.name), normalizar(p.name))
      if (v >= UMBRAL_DUDOSA) candidatos.push({ i, p, v })
    }
  }
  candidatos.sort((a, b) => b.v - a.v)
  for (const c of candidatos) {
    if (emparejados.has(c.i.id) || usados.has(c.p.id)) continue
    dudosas.push(pareja(c.i, c.p, 'parecido', c.v))
    usados.add(c.p.id)
    emparejados.add(c.i.id)
  }

  return {
    seguras,
    dudosas,
    soloComandas: disponibles
      .filter((p) => !usados.has(p.id))
      .map((p) => ({ productId: p.id, name: p.name, price: p.price, category: p.category })),
    soloMandaditos: libres
      .filter((i) => !emparejados.has(i.id))
      .map((i) => ({ itemId: i.id, name: i.name, price: Number(i.price), suggestedCategory: categoriaSugerida(i.name, i.categoria) })),
    vinculados: yaVinculados.size,
  }
}

// ── Leer los dos lados ───────────────────────────────────────────

export async function cartaDeComandas(c: Conexion): Promise<ProductoComandas[]> {
  return (await llamar<{ products: ProductoComandas[] }>(c, 'GET', '/menu')).products
}

async function itemsDelGrupo(groupId: string) {
  return query<ItemMandaditos & { categoria: string | null }>(
    `SELECT i.id, i.name, i.price::text, i.plu, i.comandas_product_id,
            (SELECT c.name FROM menu_list_items li JOIN menu_categories c ON c.id = li.category_id
              WHERE li.item_id = i.id LIMIT 1) AS categoria
       FROM menu_items i
      WHERE i.group_id = $1 AND NOT i.is_archived
      ORDER BY i.name`,
    [groupId],
  )
}

export async function propuestaDelGrupo(groupId: string): Promise<Propuesta> {
  const c = await conexionDelGrupo(groupId)
  if (!c) throw new ComandasError(404, 'Comandas no está conectado', 'sin_conexion')
  return proponer(await itemsDelGrupo(groupId), await cartaDeComandas(c))
}

// ── Escribir ─────────────────────────────────────────────────────

async function registrar(
  client: PoolClient,
  groupId: string,
  itemId: string,
  campo: string,
  antes: unknown,
  despues: unknown,
  origen: 'ASISTENTE' | 'COMANDAS' | 'DESVINCULAR',
  actor: string | null,
): Promise<void> {
  if (String(antes ?? '') === String(despues ?? '')) return
  await client.query(
    `INSERT INTO menu_sync_log (group_id, item_id, field, before_value, after_value, origin, actor)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [groupId, itemId, campo, antes === null || antes === undefined ? null : String(antes), despues === null || despues === undefined ? null : String(despues), origen, actor],
  )
}

/** Tamaños de Comandas ↔ opciones de Mandaditos, por nombre. Sin pareja, no se vinculan. */
async function vincularTamanos(client: PoolClient, itemId: string, producto: ProductoComandas): Promise<void> {
  if (producto.variants.length === 0) return
  const { rows: opciones } = await client.query<{ id: string; name: string }>(
    `SELECT o.id, o.name FROM menu_options o JOIN menu_option_groups g ON g.id = o.group_id WHERE g.item_id = $1`,
    [itemId],
  )
  for (const v of producto.variants) {
    const o = opciones.find((x) => normalizar(x.name) === normalizar(v.name))
    if (!o) continue
    await client.query(
      `INSERT INTO menu_variant_links (option_id, comandas_variant_id) VALUES ($1, $2)
       ON CONFLICT (option_id) DO UPDATE SET comandas_variant_id = EXCLUDED.comandas_variant_id`,
      [o.id, v.id],
    )
  }
}

/** Producto que viene de Comandas sin pareja: entra a la biblioteca, en ninguna carta (oculto). */
async function importar(
  client: PoolClient,
  groupId: string,
  merchantId: string,
  p: ProductoComandas,
  origen: 'ASISTENTE' | 'COMANDAS',
  actor: string | null,
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO menu_items (merchant_id, group_id, name, description, price, plu, comandas_product_id, comandas_version)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [merchantId, groupId, p.name.slice(0, 120), p.description, p.price > 0 ? p.price : 0.01, p.plu, p.id, p.version],
  )
  const itemId = rows[0].id
  // Con tamaños: un grupo "Tamaño" (elige 1), con el recargo de cada uno sobre el más barato
  if (p.variants.length > 0) {
    const minimo = Math.min(...p.variants.map((v) => v.price))
    await client.query('UPDATE menu_items SET price = $2 WHERE id = $1', [itemId, minimo > 0 ? minimo : 0.01])
    const { rows: g } = await client.query<{ id: string }>(
      `INSERT INTO menu_option_groups (item_id, name, min_select, max_select) VALUES ($1, 'Tamaño', 1, 1) RETURNING id`,
      [itemId],
    )
    for (const [n, v] of p.variants.entries()) {
      const { rows: o } = await client.query<{ id: string }>(
        `INSERT INTO menu_options (group_id, name, price_delta, sort_order) VALUES ($1, $2, $3, $4) RETURNING id`,
        [g[0].id, v.name.slice(0, 80), Math.round((v.price - minimo) * 100) / 100, n],
      )
      await client.query('INSERT INTO menu_variant_links (option_id, comandas_variant_id) VALUES ($1, $2)', [o[0].id, v.id])
    }
  }
  await registrar(client, groupId, itemId, 'importado', null, p.name, origen, actor)
  return itemId
}

/**
 * Lo que Comandas manda sobre un producto vinculado. Solo si la versión es nueva:
 * un aviso viejo que llega tarde no pisa uno nuevo.
 */
async function aplicarEnTx(
  client: PoolClient,
  groupId: string,
  p: ProductoComandas,
  origen: 'ASISTENTE' | 'COMANDAS',
  actor: string | null,
  forzar = false,
): Promise<boolean> {
  const { rows } = await client.query<{ id: string; name: string; price: string; plu: string | null; comandas_version: number | null; is_archived: boolean }>(
    `SELECT id, name, price::text, plu, comandas_version, is_archived FROM menu_items
      WHERE group_id = $1 AND comandas_product_id = $2 FOR UPDATE`,
    [groupId, p.id],
  )
  const item = rows[0]
  if (!item) return false
  if (!forzar && item.comandas_version !== null && p.version <= item.comandas_version) return false

  const precioBase = p.variants.length > 0 ? Math.min(...p.variants.map((v) => v.price)) : p.price
  await registrar(client, groupId, item.id, 'name', item.name, p.name, origen, actor)
  await registrar(client, groupId, item.id, 'price', Number(item.price).toFixed(2), precioBase.toFixed(2), origen, actor)
  await registrar(client, groupId, item.id, 'plu', item.plu, p.plu, origen, actor)
  if (item.is_archived) await registrar(client, groupId, item.id, 'is_archived', true, false, origen, actor)
  await client.query(
    `UPDATE menu_items SET name = $2, price = $3, plu = $4, comandas_version = $5, is_archived = false WHERE id = $1`,
    [item.id, p.name.slice(0, 120), precioBase > 0 ? precioBase : 0.01, p.plu, p.version],
  )

  // Por cada local emparejado: si su sede lo vende y si está agotado. Un local sin sede no se toca
  const { rows: locales } = await client.query<{ merchant_id: string; comandas_location_id: string }>(
    'SELECT merchant_id, comandas_location_id FROM merchant_location_links WHERE group_id = $1',
    [groupId],
  )
  for (const l of locales) {
    const enSede = p.locations.find((x) => x.location_id === l.comandas_location_id)
    const vende = enSede?.sellable ?? false
    const hay = enSede?.available ?? false
    await client.query(
      `INSERT INTO menu_item_local_overrides (merchant_id, item_id, is_hidden, sold_out)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (merchant_id, item_id) DO UPDATE SET is_hidden = EXCLUDED.is_hidden, sold_out = EXCLUDED.sold_out`,
      [l.merchant_id, item.id, !vende, !hay],
    )
    for (const v of enSede?.variants ?? []) {
      await client.query(
        `INSERT INTO menu_option_local_overrides (merchant_id, option_id, sold_out)
         SELECT $1, vl.option_id, $3 FROM menu_variant_links vl WHERE vl.comandas_variant_id = $2
         ON CONFLICT (merchant_id, option_id) DO UPDATE SET sold_out = EXCLUDED.sold_out`,
        [l.merchant_id, v.id, !v.available],
      )
    }
  }
  return true
}

/** Producto que desapareció de Comandas: se archiva, nunca se borra (el historial lo referencia). */
async function archivarEnTx(client: PoolClient, groupId: string, productId: string): Promise<void> {
  const { rows } = await client.query<{ id: string }>(
    `UPDATE menu_items SET is_archived = true
      WHERE group_id = $1 AND comandas_product_id = $2 AND NOT is_archived RETURNING id`,
    [groupId, productId],
  )
  for (const r of rows) await registrar(client, groupId, r.id, 'is_archived', false, true, 'COMANDAS', null)
}

async function localDeAlta(groupId: string): Promise<string> {
  const fila = await queryOne<{ id: string }>('SELECT id FROM merchants WHERE group_id = $1 ORDER BY created_at LIMIT 1', [groupId])
  return fila!.id
}

export interface Decisiones {
  /** Vincular un producto de aquí con uno de Comandas (segura o dudosa aceptada). */
  vincular: { itemId: string; productId: string }[]
  /** Traer de Comandas lo que aquí no existe (entra oculto). */
  importar: string[]
  /** Crear en Comandas lo que solo existe aquí. */
  exportar: { itemId: string; category: 'food' | 'drink' }[]
}

export interface ResultadoAsistente {
  vinculados: number
  importados: number
  exportados: number
  snapshotId: string
}

/**
 * Aplicar el asistente. Primero la foto de seguridad de las dos cartas; después
 * lo que se crea en Comandas (si falla a la mitad, aquí no se vinculó nada); y al
 * final todo lo de Mandaditos en una sola transacción, bajo un candado del grupo.
 */
export async function aplicarAsistente(groupId: string, actor: string, d: Decisiones): Promise<ResultadoAsistente> {
  const c = await conexionDelGrupo(groupId)
  if (!c) throw new ComandasError(404, 'Comandas no está conectado', 'sin_conexion')

  const productos = await cartaDeComandas(c)
  const items = await itemsDelGrupo(groupId)
  const snapshot = await queryOne<{ id: string }>(
    `INSERT INTO menu_sync_snapshots (group_id, created_by, mandaditos, comandas) VALUES ($1, $2, $3, $4) RETURNING id`,
    [groupId, actor, JSON.stringify(items), JSON.stringify(productos)],
  )

  const porId = new Map(productos.map((p) => [p.id, p]))
  const delGrupo = new Map(items.map((i) => [i.id, i]))
  const vincular = [...d.vincular]
  const creados = new Set<string>()

  for (const e of d.exportar) {
    const item = delGrupo.get(e.itemId)
    if (!item || item.comandas_product_id) continue
    const creado = await llamar<ProductoComandas>(c, 'POST', '/menu/products', {
      name: item.name.slice(0, 100),
      price: Number(item.price),
      category: e.category,
      subcategory: item.categoria?.slice(0, 60) ?? undefined,
    })
    porId.set(creado.id, creado)
    vincular.push({ itemId: item.id, productId: creado.id })
    creados.add(item.id)
  }

  const merchantId = await localDeAlta(groupId)
  const r = await withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`carta:${groupId}`])
    let vinculados = 0
    let importados = 0
    for (const v of vincular) {
      const item = delGrupo.get(v.itemId)
      const p = porId.get(v.productId)
      if (!item || !p) continue
      const { rows: tomado } = await client.query(
        'SELECT 1 FROM menu_items WHERE group_id = $1 AND (comandas_product_id = $2 OR (id = $3 AND comandas_product_id IS NOT NULL))',
        [groupId, p.id, item.id],
      )
      if (tomado.length > 0) continue
      // El precio de aquí no se pierde: si era otro, queda como precio delivery
      const precioComandas = p.variants.length > 0 ? Math.min(...p.variants.map((x) => x.price)) : p.price
      if (Math.abs(Number(item.price) - precioComandas) >= 0.005) {
        const { rows: dp } = await client.query<{ delivery_price: string | null }>('SELECT delivery_price::text FROM menu_items WHERE id = $1', [item.id])
        if (dp[0]?.delivery_price === null) {
          await client.query('UPDATE menu_items SET delivery_price = $2 WHERE id = $1', [item.id, Number(item.price)])
          await registrar(client, groupId, item.id, 'delivery_price', null, Number(item.price).toFixed(2), 'ASISTENTE', actor)
        }
      }
      await client.query('UPDATE menu_items SET comandas_product_id = $2 WHERE id = $1', [item.id, p.id])
      await registrar(client, groupId, item.id, 'comandas_product_id', null, p.id, 'ASISTENTE', actor)
      await vincularTamanos(client, item.id, p)
      await aplicarEnTx(client, groupId, p, 'ASISTENTE', actor, true)
      // Lo creado en Comandas se cuenta aparte: "vinculados" son las parejas que ya existían
      if (!creados.has(item.id)) vinculados++
    }
    for (const productId of d.importar) {
      const p = porId.get(productId)
      if (!p) continue
      const { rows: tomado } = await client.query('SELECT 1 FROM menu_items WHERE group_id = $1 AND comandas_product_id = $2', [groupId, p.id])
      if (tomado.length > 0) continue
      await importar(client, groupId, merchantId, p, 'ASISTENTE', actor)
      await aplicarEnTx(client, groupId, p, 'ASISTENTE', actor, true)
      importados++
    }
    await client.query('UPDATE group_integrations SET menu_linked_at = COALESCE(menu_linked_at, now()) WHERE group_id = $1', [groupId])
    return { vinculados, importados }
  })

  return { ...r, exportados: creados.size, snapshotId: snapshot!.id }
}

/** Un producto leído de Comandas: aplicar si está vinculado; importarlo oculto si es nuevo. */
export async function aplicarProducto(groupId: string, p: ProductoComandas): Promise<'aplicado' | 'importado' | 'igual'> {
  const merchantId = await localDeAlta(groupId)
  return withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`carta:${groupId}`])
    const { rows } = await client.query('SELECT 1 FROM menu_items WHERE group_id = $1 AND comandas_product_id = $2', [groupId, p.id])
    if (rows.length === 0) {
      // Solo después de pasar por el asistente: antes, lo nuevo se decide ahí
      const { rows: g } = await client.query('SELECT 1 FROM group_integrations WHERE group_id = $1 AND menu_linked_at IS NOT NULL', [groupId])
      if (g.length === 0) return 'igual'
      await importar(client, groupId, merchantId, p, 'COMANDAS', null)
      await aplicarEnTx(client, groupId, p, 'COMANDAS', null, true)
      return 'importado'
    }
    return (await aplicarEnTx(client, groupId, p, 'COMANDAS', null)) ? 'aplicado' : 'igual'
  })
}

/** El aviso de Comandas: leer el producto y aplicarlo. 404 → archivar. */
export async function sincronizarProducto(groupId: string, productId: string): Promise<string> {
  const c = await conexionDelGrupo(groupId)
  if (!c) return 'sin_conexion'
  try {
    const p = await llamar<ProductoComandas>(c, 'GET', `/menu/products/${productId}`)
    return await aplicarProducto(groupId, p)
  } catch (err) {
    if (err instanceof ComandasError && err.status === 404) {
      await withTransaction((client) => archivarEnTx(client, groupId, productId))
      return 'archivado'
    }
    throw err
  }
}

/**
 * La carta entera, por si se perdió un aviso: aplica lo que cambió y archiva lo
 * que ya no está en Comandas. Solo para grupos que pasaron por el asistente.
 */
export async function reconciliarGrupo(groupId: string): Promise<{ aplicados: number; importados: number; archivados: number }> {
  const c = await conexionDelGrupo(groupId)
  if (!c) return { aplicados: 0, importados: 0, archivados: 0 }
  const productos = await cartaDeComandas(c)
  let aplicados = 0
  let importados = 0
  for (const p of productos) {
    const r = await aplicarProducto(groupId, p)
    if (r === 'aplicado') aplicados++
    if (r === 'importado') importados++
  }
  const vivos = new Set(productos.map((p) => p.id))
  const vinculados = await query<{ comandas_product_id: string }>(
    'SELECT comandas_product_id FROM menu_items WHERE group_id = $1 AND comandas_product_id IS NOT NULL AND NOT is_archived',
    [groupId],
  )
  let archivados = 0
  for (const v of vinculados) {
    if (vivos.has(v.comandas_product_id)) continue
    await withTransaction((client) => archivarEnTx(client, groupId, v.comandas_product_id))
    archivados++
  }
  await query('UPDATE group_integrations SET menu_reconciled_at = now() WHERE group_id = $1', [groupId])
  return { aplicados, importados, archivados }
}

/**
 * Desconectar: Mandaditos se queda con la última copia de cada producto y vuelve
 * a ser editable. Nada desaparece de la app.
 */
export async function desvincularCarta(client: PoolClient, groupId: string, actor: string): Promise<void> {
  const { rows } = await client.query<{ id: string; comandas_product_id: string }>(
    `UPDATE menu_items SET comandas_product_id = NULL, comandas_version = NULL
      WHERE group_id = $1 AND comandas_product_id IS NOT NULL
      RETURNING id, (SELECT NULL::uuid) AS comandas_product_id`,
    [groupId],
  )
  for (const r of rows) await registrar(client, groupId, r.id, 'comandas_product_id', 'vinculado', null, 'DESVINCULAR', actor)
  await client.query(
    `DELETE FROM menu_variant_links vl USING menu_options o, menu_option_groups g, menu_items i
      WHERE vl.option_id = o.id AND o.group_id = g.id AND g.item_id = i.id AND i.group_id = $1`,
    [groupId],
  )
  await client.query('UPDATE group_integrations SET menu_linked_at = NULL WHERE group_id = $1', [groupId])
}
