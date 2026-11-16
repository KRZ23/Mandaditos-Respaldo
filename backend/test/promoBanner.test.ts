// ============================================================
// Imagen de la promoción (2026-11-15)
// ============================================================
// Subir la imagen, guardarla en la promo, reemplazarla y borrarla. Lo que se
// comprueba de verdad es el disco: una imagen reemplazada o de una promo
// borrada no puede quedarse ahí, y la carta pública tiene que traerla.

import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import http from 'node:http'

process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas-locales-0123456789'

const BASE_LOCAL = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')

// PNG de 1×1: lo mínimo que el filtro de tipo acepta.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

describe('imagen de la promoción', { skip: !BASE_LOCAL && 'DATABASE_URL no es local' }, () => {
  let server: http.Server
  let base = ''
  let db: typeof import('../src/db')
  let uploads: typeof import('../src/config/uploads')
  const merchant = randomUUID()
  const owner = randomUUID()
  const extraño = randomUUID()
  let group = ''
  const tok: Record<'owner' | 'extraño', string> = { owner: '', extraño: '' }

  const subir = (quien: 'owner' | 'extraño') => {
    const fd = new FormData()
    fd.append('file', new Blob([PNG], { type: 'image/png' }), 'promo.png')
    return fetch(`${base}/merchant/${merchant}/promotions/banner`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok[quien]}` },
      body: fd,
    })
  }

  const enDisco = (url: string) => {
    const nombre = uploads.merchantImageFilenameFromUrl(url)
    const ruta = nombre ? uploads.resolveMerchantImagePath(nombre) : null
    return Boolean(ruta && existsSync(ruta))
  }

  const json = (method: string, path: string, body?: unknown) =>
    fetch(`${base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${tok.owner}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })

  before(async () => {
    db = await import('../src/db')
    uploads = await import('../src/config/uploads')
    const { generateToken } = await import('../src/middleware/auth')
    const { setIo } = await import('../src/ws/io')
    const { Server } = await import('socket.io')
    const express = (await import('express')).default
    const menu = (await import('../src/routes/menu')).default
    const imagenes = (await import('../src/routes/merchantImages')).default

    const sufijo = randomBytes(4).toString('hex')
    await db.query(
      `INSERT INTO merchants (id, name, address, lat, lng, status) VALUES ($1, $2, 'Prueba', -5.088, -81.114, 'ACTIVE')`,
      [merchant, `Prueba banner ${sufijo}`],
    )
    group = (await db.queryOne<{ group_id: string }>('SELECT group_id FROM merchants WHERE id = $1', [merchant]))!
      .group_id
    for (const [id, k] of [[owner, 'owner'], [extraño, 'extraño']] as const) {
      await db.query(
        `INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role)
         VALUES ($1, $2, 'x', 'Prueba', 'Banner', '956000111', 'MERCHANT')`,
        [id, `${k}-${sufijo}@prueba.local`],
      )
      tok[k] = generateToken({ userId: id, email: k, role: 'MERCHANT', tokenVersion: 0 })
    }
    await db.query(`INSERT INTO merchant_users (merchant_id, user_id, merchant_role) VALUES ($1, $2, 'OWNER')`, [
      merchant,
      owner,
    ])

    const app = express()
    app.use(express.json())
    app.use(menu)
    app.use(imagenes)
    server = http.createServer(app)
    setIo(new Server(server) as never)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })

  after(async () => {
    server?.close()
    if (!db) return
    await db.query('DELETE FROM menu_promotions WHERE merchant_id = $1', [merchant])
    await db.query('DELETE FROM merchant_users WHERE merchant_id = $1', [merchant])
    await db.query('DELETE FROM merchants WHERE id = $1', [merchant])
    if (group) await db.query('DELETE FROM merchant_groups WHERE id = $1', [group])
    await db.query('DELETE FROM users WHERE id = ANY($1)', [[owner, extraño]])
    await db.pool.end()
  })

  test('alguien que no es del comercio no sube nada', async () => {
    // `requireMerchantMember` responde 404: no confirma que el comercio exista.
    const r = await subir('extraño')
    assert.equal(r.status, 404)
  })

  test('subir, guardar en la promo, reemplazar y borrar', async () => {
    const r1 = await subir('owner')
    assert.equal(r1.status, 201)
    const { bannerUrl: primera } = (await r1.json()) as { bannerUrl: string }
    assert.match(primera, /\/merchant-images\/merchant_[0-9a-f]{32}\.png$/)
    assert.ok(enDisco(primera))

    const creada = await json('POST', `/merchant/${merchant}/promotions`, {
      name: 'Promo con imagen',
      kind: 'MONTO',
      value: 5,
      scope: 'PEDIDO',
      conditionsText: 'Cinco soles menos en todo el pedido',
      bannerUrl: primera,
    })
    assert.equal(creada.status, 201)
    const promo = (await creada.json()) as { id: string; bannerUrl: string }
    assert.equal(promo.bannerUrl, primera)

    // La carta pública la trae, con su imagen, en `promotions`.
    const carta = (await (await json('GET', `/merchants/${merchant}/menu`)).json()) as {
      promotions: Array<{ id: string; bannerUrl: string | null; scope: string }>
    }
    assert.deepEqual(
      carta.promotions.find((p) => p.id === promo.id),
      { id: promo.id, name: 'Promo con imagen', scope: 'PEDIDO', targetId: null, redemptionMode: 'APPLICATIONS', maxPerOrder: 1, maxPerCustomer: 1, remainingTotal: null, remainingCustomer: 1, conditionsText: 'Cinco soles menos en todo el pedido', minOrder: null, endsAt: null, bannerUrl: primera },
    )

    // Reemplazarla borra la anterior del disco.
    const { bannerUrl: segunda } = (await (await subir('owner')).json()) as { bannerUrl: string }
    const editada = await json('PUT', `/merchant/${merchant}/promotions/${promo.id}`, { bannerUrl: segunda })
    assert.equal(editada.status, 200)
    assert.ok(!enDisco(primera), 'la imagen reemplazada sigue en el disco')
    assert.ok(enDisco(segunda))

    // Quitarla (null) también.
    const sinImagen = await json('PUT', `/merchant/${merchant}/promotions/${promo.id}`, { bannerUrl: null })
    assert.equal(((await sinImagen.json()) as { bannerUrl: string | null }).bannerUrl, null)
    assert.ok(!enDisco(segunda))

    // Y borrar la promo se lleva la suya.
    const { bannerUrl: tercera } = (await (await subir('owner')).json()) as { bannerUrl: string }
    await json('PUT', `/merchant/${merchant}/promotions/${promo.id}`, { bannerUrl: tercera })
    const borrada = await json('DELETE', `/merchant/${merchant}/promotions/${promo.id}`)
    assert.equal(borrada.status, 200)
    assert.ok(!enDisco(tercera))
  })
  test('controles de límites: valores seguros, quitar límite y validación', async () => {
    const created=await json('POST',`/merchant/${merchant}/promotions`,{name:'Límites prueba',kind:'MONTO',value:2,scope:'PEDIDO',conditionsText:'Dos soles menos en el pedido'})
    assert.equal(created.status,201)
    const promo=await created.json() as any
    assert.equal(promo.maxPerOrder,1);assert.equal(promo.maxPerCustomer,1)
    assert.equal(promo.redemptionMode,'APPLICATIONS')
    const update=await json('PUT',`/merchant/${merchant}/promotions/${promo.id}`,{maxPerOrder:2,maxPerCustomer:null,maxRedemptions:5})
    assert.equal(update.status,200)
    const changed=await update.json() as any
    assert.equal(changed.maxPerOrder,2);assert.equal(changed.maxPerCustomer,null)
    assert.equal((await json('PUT',`/merchant/${merchant}/promotions/${promo.id}`,{maxPerCustomer:0})).status,400)
    const list=await (await json('GET',`/merchant/${merchant}/promotions`)).json() as any
    const row=list.promotions.find((p:any)=>p.id===promo.id)
    assert.equal(row.redemptionsReserved,0);assert.equal(row.redemptionsConsumed,0)
    assert.equal((await json('PUT',`/merchant/${merchant}/promotions/${promo.id}`,{maxRedemptions:null})).status,200)
    await json('DELETE',`/merchant/${merchant}/promotions/${promo.id}`)
  })

})
