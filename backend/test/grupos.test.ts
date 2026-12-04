// ============================================================
// Pruebas de grupos, cartas y locales (ciclo 83)
// ============================================================
// Un restaurante de un local sigue igual; al abrir el segundo, la carta se
// comparte, cada local guarda lo suyo (precio, agotado, oculto) y el
// franquiciado no toca lo del grupo.

import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import http from 'node:http'

process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas-locales-0123456789'

const BASE_LOCAL = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(process.env.DATABASE_URL ?? '')

describe('grupos, cartas y locales', { skip: !BASE_LOCAL && 'DATABASE_URL no es local' }, () => {
  let server: http.Server
  let base = ''
  let db: typeof import('../src/db')
  const ids = { dueno: randomUUID(), franquiciado: randomUUID(), cliente: randomUUID(), gestor: randomUUID() }
  const tok: Record<keyof typeof ids, string> = { dueno: '', franquiciado: '', cliente: '', gestor: '' }
  const sufijo = randomBytes(4).toString('hex')
  let localA = ''
  let localB = ''
  let groupId = ''
  let cartaPrincipal = ''

  const pedir = (method: string, p: string, t: string, b?: unknown) =>
    fetch(`${base}${p}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
      body: b === undefined ? undefined : JSON.stringify(b),
    })
  const json = async (r: Response) => ({ status: r.status, body: (await r.json()) as any })

  /** Lo que ve el cliente en la app publicada: id → precio. */
  async function cartaPublica(merchantId: string): Promise<Map<string, number>> {
    const { body } = await json(await pedir('GET', `/merchants/${merchantId}/menu`, tok.cliente))
    const todos = [...body.categories.flatMap((c: any) => c.items), ...body.uncategorized]
    return new Map(todos.map((i: any) => [i.id, i.price]))
  }

  before(async () => {
    db = await import('../src/db')
    const { generateToken } = await import('../src/middleware/auth')
    const { setIo } = await import('../src/ws/io')
    const { Server } = await import('socket.io')
    const express = (await import('express')).default

    const roles: Record<keyof typeof ids, string> = {
      dueno: 'MERCHANT',
      franquiciado: 'MERCHANT',
      cliente: 'CLIENT',
      gestor: 'MERCHANT',
    }
    for (const k of Object.keys(ids) as (keyof typeof ids)[]) {
      await db.query(
        `INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role)
         VALUES ($1, $2, 'x', 'Prueba', 'Grupo', '999000444', $3)`,
        [ids[k], `${k}-${sufijo}@prueba.local`, roles[k]],
      )
      tok[k] = generateToken({ userId: ids[k], email: k, role: roles[k] as never, tokenVersion: 0 })
    }

    // Un restaurante independiente, como los de hoy: nace con grupo y carta solo.
    const m = await db.queryOne<{ id: string; group_id: string }>(
      `INSERT INTO merchants (name, address, lat, lng, status, is_open)
       VALUES ($1, 'Av. Prueba 1', -5.0892, -81.1144, 'ACTIVE', true) RETURNING id, group_id`,
      [`Cevichería ${sufijo}`],
    )
    localA = m!.id
    groupId = m!.group_id
    await db.query(`INSERT INTO merchant_users (merchant_id, user_id, merchant_role) VALUES ($1, $2, 'OWNER')`, [
      localA,
      ids.dueno,
    ])

    const app = express()
    app.use(express.json())
    for (const r of ['merchants', 'merchantGroups', 'menu']) {
      app.use((await import(`../src/routes/${r}`)).default)
    }
    server = http.createServer(app)
    setIo(new Server(server) as never)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })

  after(async () => {
    server?.close()
    if (!db) return
    const locales = [localA, localB].filter(Boolean)
    await db.query('DELETE FROM dim_menu_item WHERE merchant_id = ANY($1)', [locales])
    await db.query('DELETE FROM menu_items WHERE group_id = $1', [groupId])
    await db.query('DELETE FROM merchants WHERE id = ANY($1)', [locales])
    await db.query('DELETE FROM dim_merchant WHERE merchant_id = ANY($1)', [locales])
    await db.query('DELETE FROM merchant_groups WHERE id = $1', [groupId])
    await db.query('DELETE FROM users WHERE id = ANY($1)', [Object.values(ids)])
    await db.query('DELETE FROM dim_usuarios WHERE usuario_id = ANY($1)', [Object.values(ids)])
    await db.pool?.end()
  })

  let ceviche = ''
  let chicha = ''

  test('el restaurante de un local edita su carta como siempre', async () => {
    const mis = await json(await pedir('GET', '/my-merchants', tok.dueno))
    assert.equal(mis.body.merchants[0].groupRole, 'GROUP_OWNER')
    assert.equal(mis.body.merchants[0].localsInGroup, 1)

    const cat = await json(await pedir('POST', `/merchant/${localA}/categories`, tok.dueno, { name: 'Ceviches' }))
    assert.equal(cat.status, 201)
    ceviche = (await json(await pedir('POST', `/merchant/${localA}/items`, tok.dueno, {
      name: 'Ceviche clásico', price: 30, categoryId: cat.body.id,
    }))).body.id
    chicha = (await json(await pedir('POST', `/merchant/${localA}/items`, tok.dueno, { name: 'Chicha', price: 6 }))).body.id

    const panel = await json(await pedir('GET', `/merchant/${localA}/menu`, tok.dueno))
    cartaPrincipal = panel.body.lists[0].id
    assert.equal(panel.body.lists.length, 1)
    assert.equal(panel.body.items.length, 2)
    assert.ok(panel.body.items.every((i: any) => i.editable && !i.isExclusive))

    const publica = await cartaPublica(localA)
    assert.equal(publica.get(ceviche), 30)
    assert.equal(publica.get(chicha), 6)
  })

  test('abrir otro local: hereda la carta, nace en revisión y su dueño no es del grupo', async () => {
    const r = await json(await pedir('POST', `/merchant/${localA}/group/locals`, tok.dueno, {
      name: `Cevichería Paita ${sufijo}`, address: 'Malecón 2', lat: -5.08, lng: -81.11, listIds: [cartaPrincipal],
    }))
    assert.equal(r.status, 201)
    assert.equal(r.body.status, 'PENDING_REVIEW')
    localB = r.body.id

    // El dueño lo pasa a una franquiciada y el admin lo aprueba.
    await db.query(`INSERT INTO merchant_users (merchant_id, user_id, merchant_role) VALUES ($1, $2, 'OWNER')`, [
      localB,
      ids.franquiciado,
    ])
    await db.query(`UPDATE merchants SET status = 'ACTIVE', is_open = true WHERE id = $1`, [localB])

    const mis = await json(await pedir('GET', '/my-merchants', tok.franquiciado))
    assert.deepEqual(mis.body.merchants.map((m: any) => m.id), [localB])
    assert.equal(mis.body.merchants[0].groupRole, null)
    assert.equal(mis.body.merchants[0].localsInGroup, 2)

    // La franquiciada no entra al otro local.
    assert.equal((await pedir('GET', `/merchant/${localA}/menu`, tok.franquiciado)).status, 404)
    assert.deepEqual([...(await cartaPublica(localB)).keys()].sort(), [ceviche, chicha].sort())
  })

  test('el franquiciado cambia lo de su local y no lo del grupo', async () => {
    const renombrar = await pedir('PUT', `/merchant/${localB}/items/${ceviche}`, tok.franquiciado, { name: 'Otro' })
    assert.equal(renombrar.status, 403)
    assert.equal((await pedir('DELETE', `/merchant/${localB}/items/${ceviche}`, tok.franquiciado)).status, 403)
    assert.equal((await pedir('POST', `/merchant/${localB}/categories`, tok.franquiciado, { name: 'Mías' })).status, 403)

    // Precio propio en Paita: solo en Paita.
    assert.equal((await pedir('PUT', `/merchant/${localB}/items/${ceviche}`, tok.franquiciado, { price: 32 })).status, 200)
    assert.equal((await cartaPublica(localB)).get(ceviche), 32)
    assert.equal((await cartaPublica(localA)).get(ceviche), 30)

    // Agotado en Paita: sigue a la venta en el otro local.
    await pedir('PUT', `/merchant/${localB}/items/${chicha}/availability`, tok.franquiciado, { isAvailable: false })
    assert.equal((await cartaPublica(localB)).has(chicha), false)
    assert.equal((await cartaPublica(localA)).has(chicha), true)

    // Oculto en Paita.
    await pedir('PUT', `/merchant/${localB}/items/${chicha}/local`, tok.franquiciado, { isHidden: true })
    const panelB = await json(await pedir('GET', `/merchant/${localB}/menu`, tok.franquiciado))
    assert.equal(panelB.body.items.find((i: any) => i.id === chicha).isHidden, true)
    assert.equal(panelB.body.permissions.library, false)
  })

  test('el precio bloqueado por el grupo manda sobre el del local', async () => {
    assert.equal((await pedir('PUT', `/merchant/${localA}/items/${ceviche}`, tok.dueno, { priceLocked: true, price: 31 })).status, 200)
    assert.equal((await cartaPublica(localB)).get(ceviche), 31)
    const r = await json(await pedir('PUT', `/merchant/${localB}/items/${ceviche}/local`, tok.franquiciado, { price: 40 }))
    assert.equal(r.status, 409)
    assert.equal(r.body.code, 'precio_bloqueado')
  })

  test('el exclusivo del franquiciado solo se vende en su local', async () => {
    const r = await json(await pedir('POST', `/merchant/${localB}/items`, tok.franquiciado, { name: 'Conchas negras', price: 40 }))
    assert.equal(r.status, 201)
    assert.equal((await cartaPublica(localB)).get(r.body.id), 40)
    assert.equal((await cartaPublica(localA)).has(r.body.id), false)
    // Y lo puede editar entero.
    assert.equal((await pedir('PUT', `/merchant/${localB}/items/${r.body.id}`, tok.franquiciado, { name: 'Conchas negras x6' })).status, 200)
  })

  test('cartas: otro concepto en el mismo grupo, sin dejar ningún local sin carta', async () => {
    const pizzas = await json(await pedir('POST', `/merchant/${localA}/group/lists`, tok.dueno, {
      name: 'Pizzas', merchantIds: [localB],
    }))
    assert.equal(pizzas.status, 201)
    const pizza = (await json(await pedir('POST', `/merchant/${localA}/items`, tok.dueno, { name: 'Pizza', price: 25, listIds: [] }))).body.id
    // La chicha va en las dos cartas: un solo producto.
    const put = await pedir('PUT', `/merchant/${localA}/group/lists/${pizzas.body.id}/items`, tok.dueno, {
      items: [{ itemId: pizza }, { itemId: chicha, priceOverride: 7 }],
    })
    assert.equal(put.status, 200)

    // Paita vende Pizzas además de la principal; el otro local no.
    assert.equal((await cartaPublica(localB)).get(pizza), 25)
    assert.equal((await cartaPublica(localA)).has(pizza), false)

    // Quitarle a Paita la carta principal la deja con Pizzas: se puede.
    assert.equal((await pedir('PUT', `/merchant/${localA}/group/lists/${cartaPrincipal}`, tok.dueno, { merchantIds: [localA] })).status, 200)
    assert.equal((await cartaPublica(localB)).has(ceviche), false)
    // Quitarle Pizzas también la dejaría sin nada: no.
    const sin = await json(await pedir('DELETE', `/merchant/${localA}/group/lists/${pizzas.body.id}`, tok.dueno))
    assert.equal(sin.status, 409)
    assert.equal(sin.body.code, 'local_sin_carta')

    // El franquiciado no maneja cartas.
    assert.equal((await pedir('POST', `/merchant/${localB}/group/lists`, tok.franquiciado, { name: 'X' })).status, 403)
  })

  test('menu_version sube en cada local que vende la carta que cambió', async () => {
    const antes = await db.query<{ id: string; menu_version: number }>(
      'SELECT id, menu_version FROM merchants WHERE id = ANY($1)',
      [[localA, localB]],
    )
    await pedir('PUT', `/merchant/${localA}/items/${chicha}`, tok.dueno, { description: 'Morada' })
    const despues = await db.query<{ id: string; menu_version: number }>(
      'SELECT id, menu_version FROM merchants WHERE id = ANY($1)',
      [[localA, localB]],
    )
    for (const d of despues) {
      assert.ok(d.menu_version > antes.find((a) => a.id === d.id)!.menu_version)
    }
  })

  test('un feriado cerrado saca al local de la app ese día', async () => {
    const { comprobarDisponibilidad } = await import('../src/services/merchantAvailability')
    await db.query(
      // Hasta el último microsegundo del día y no 23:59: si no, el CI que corría
      // en el último minuto (hora de Lima) veía el local fuera de horario. No
      // '24:00': Postgres lo vuelve 00:00 al restarle minutos para el corte.
      `INSERT INTO merchant_hours (merchant_id, weekday, opens_at, closes_at)
       SELECT $1, d, '00:00', '23:59:59.999999' FROM generate_series(0, 6) d`,
      [localA],
    )
    const hoy = (await db.queryOne<{ d: string }>(`SELECT (now() AT TIME ZONE 'America/Lima')::date::text AS d`))!.d
    assert.notEqual((await comprobarDisponibilidad(localA)).motivo, 'fuera_de_horario')
    assert.equal((await pedir('PUT', `/merchant/${localA}/hour-exceptions/${hoy}`, tok.dueno, { slots: [], note: 'Feriado' })).status, 200)
    assert.equal((await comprobarDisponibilidad(localA)).motivo, 'fuera_de_horario')
    const lista = await json(await pedir('GET', `/merchant/${localA}/hour-exceptions`, tok.dueno))
    assert.equal(lista.body.exceptions[0].note, 'Feriado')
    assert.equal((await pedir('DELETE', `/merchant/${localA}/hour-exceptions/${hoy}`, tok.dueno)).status, 200)
    assert.notEqual((await comprobarDisponibilidad(localA)).motivo, 'fuera_de_horario')
  })

  test('equipo y ventas del grupo: solo para quien maneja el grupo', async () => {
    assert.equal((await pedir('GET', `/merchant/${localB}/group/sales`, tok.franquiciado)).status, 403)
    const ventas = await json(await pedir('GET', `/merchant/${localA}/group/sales`, tok.dueno))
    assert.equal(ventas.status, 200)
    assert.ok(Array.isArray(ventas.body.porLocal))

    const alta = await pedir('POST', `/merchant/${localA}/group/users`, tok.dueno, {
      email: `gestor-${sufijo}@prueba.local`, role: 'GROUP_MANAGER',
    })
    assert.equal(alta.status, 201)
    // El gestor ve los dos locales y entra a Paita como personal.
    const mis = await json(await pedir('GET', '/my-merchants', tok.gestor))
    assert.equal(mis.body.merchants.length, 2)
    assert.ok(mis.body.merchants.every((m: any) => m.role === 'STAFF' && m.groupRole === 'GROUP_MANAGER'))

    const ultimo = await json(await pedir('DELETE', `/merchant/${localA}/group/users/${ids.dueno}`, tok.dueno))
    assert.equal(ultimo.body.code, 'ultimo_dueno')
  })
})
