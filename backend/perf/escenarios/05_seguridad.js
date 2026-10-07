// ============================================================
// Seguridad: cada capa del backend, comprobada desde afuera
// ============================================================
// No mide tiempos: cada `check` es una afirmación de seguridad que tiene que
// cumplirse. 1 VU, 1 iteración, en orden. Si un check falla, el umbral
// `checks: rate==1` hace que k6 salga con error.
import http from 'k6/http'
import { check, group } from 'k6'
import encoding from 'k6/encoding'
import crypto from 'k6/crypto'
import { BASE_URL, PASSWORD, PAITA, DESTINO, login } from '../lib/comun.js'
import { resumen } from '../lib/comun.js'

export const options = {
  vus: 1,
  iterations: 1,
  thresholds: { checks: ['rate==1'] },
}

const JSON_H = { 'Content-Type': 'application/json' }
// Cada grupo con su IP, para que el límite de uno no contamine al siguiente.
const ip = (n) => ({ ...JSON_H, 'X-Forwarded-For': `172.16.0.${n}` })
const conToken = (t, n) => ({ ...ip(n), Authorization: `Bearer ${t}` })

function b64url(obj) {
  return encoding.b64encode(JSON.stringify(obj), 'rawurl')
}

export default function () {
  const tCliente1 = login('cliente1@k6.test')
  const tCliente2 = login('cliente2@k6.test')
  const tRepartidor = login('repartidor1@k6.test')

  group('1. Autenticación (JWT)', () => {
    let r = http.get(`${BASE_URL}/orders`, { headers: ip(1) })
    check(r, { 'sin token → 401': (x) => x.status === 401 })

    r = http.get(`${BASE_URL}/orders`, { headers: conToken('no.es.un.jwt', 1) })
    check(r, { 'token basura → 401': (x) => x.status === 401 })

    // Mismo payload que un token real, firmado con un secreto inventado.
    const [, payload] = tCliente1.split('.')
    const head = b64url({ alg: 'HS256', typ: 'JWT' })
    const firma = crypto.hmac('sha256', 'secreto-falso', `${head}.${payload}`, 'base64rawurl')
    r = http.get(`${BASE_URL}/orders`, { headers: conToken(`${head}.${payload}.${firma}`, 1) })
    check(r, { 'firma con otro secreto → 401': (x) => x.status === 401 })

    // `alg: none` con rol de administrador: el ataque clásico a JWT.
    const claims = JSON.parse(encoding.b64decode(payload, 'rawurl', 's'))
    claims.role = 'PLATFORM_ADMIN'
    const none = `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url(claims)}.`
    r = http.get(`${BASE_URL}/admin/users`, { headers: conToken(none, 1) })
    check(r, { 'alg none + rol admin → 401': (x) => x.status === 401 })

    // El mensaje no distingue "expirado" de "firma inválida".
    check(r, { 'error sin detalle del motivo': (x) => x.json('error') === 'Invalid token' })
  })

  group('2. Autorización (roles y propiedad)', () => {
    let r = http.get(`${BASE_URL}/orders/available`, { headers: conToken(tCliente1, 2) })
    check(r, { 'cliente pide ruta de repartidor → 403': (x) => x.status === 403 })

    r = http.get(`${BASE_URL}/admin/users`, { headers: conToken(tRepartidor, 2) })
    check(r, { 'repartidor pide ruta de admin → 403': (x) => x.status === 403 })

    // IDOR: el cliente 1 crea un mandado; el cliente 2 intenta leerlo.
    r = http.post(
      `${BASE_URL}/orders`,
      JSON.stringify({
        itemDescription: 'Sobre con documentos (prueba de seguridad k6)',
        pickupAddress: 'Plaza de Armas, Paita',
        pickupLat: PAITA.lat,
        pickupLng: PAITA.lng,
        deliveryAddress: 'Malecón, Paita',
        deliveryLat: DESTINO.lat,
        deliveryLng: DESTINO.lng,
        deliveryFee: 5,
      }),
      { headers: conToken(tCliente1, 2) },
    )
    check(r, { 'cliente crea su mandado → 201': (x) => x.status === 201 || x.status === 200 })
    const orderId = r.json('id') || r.json('order.id')

    r = http.get(`${BASE_URL}/orders/${orderId}`, { headers: conToken(tCliente2, 2) })
    check(r, { 'otro cliente lee el mandado ajeno → 403': (x) => x.status === 403 })

    r = http.get(`${BASE_URL}/orders/${orderId}/contact`, { headers: conToken(tCliente2, 2) })
    check(r, { 'otro cliente pide teléfonos ajenos → 403/404': (x) => x.status === 403 || x.status === 404 })

    r = http.get(`${BASE_URL}/orders/${orderId}`, { headers: conToken(tCliente1, 2) })
    check(r, { 'el dueño sí lo lee → 200': (x) => x.status === 200 })

    // Limpieza: el mandado de prueba no se queda vivo.
    http.del(`${BASE_URL}/orders/${orderId}`, null, { headers: conToken(tCliente1, 2) })
  })

  group('3. Validación de entrada', () => {
    let r = http.post(
      `${BASE_URL}/auth/login`,
      JSON.stringify({ email: "' OR '1'='1' --", password: "' OR '1'='1" }),
      { headers: ip(3) },
    )
    check(r, { 'inyección SQL en login → 400/401, nunca 200 ni 500': (x) => x.status === 400 || x.status === 401 })

    r = http.post(`${BASE_URL}/pricing/quote`, JSON.stringify({ pickup: { lat: 999, lng: 0 }, delivery: DESTINO }), {
      headers: conToken(tCliente1, 3),
    })
    check(r, { 'coordenada fuera de rango → 400 (zod)': (x) => x.status === 400 })

    r = http.post(
      `${BASE_URL}/orders`,
      JSON.stringify({ itemDescription: 'x', pickupAddress: 'a', deliveryAddress: 'b', deliveryFee: 1 }),
      { headers: conToken(tCliente1, 3) },
    )
    check(r, { 'tarifa bajo el mínimo (S/1) → 400': (x) => x.status === 400 })

    // 100 KB de JSON: el tope es 64 KB.
    const grande = JSON.stringify({ email: 'a@b.c', password: 'x'.repeat(100 * 1024) })
    r = http.post(`${BASE_URL}/auth/login`, grande, { headers: ip(4) })
    check(r, { 'cuerpo de 100 KB → 413': (x) => x.status === 413 })
  })

  group('4. Cabeceras HTTP (helmet)', () => {
    const r = http.get(`${BASE_URL}/health`, { headers: ip(5) })
    check(r, {
      'X-Content-Type-Options: nosniff': (x) => x.headers['X-Content-Type-Options'] === 'nosniff',
      'Strict-Transport-Security presente': (x) => !!x.headers['Strict-Transport-Security'],
      'Content-Security-Policy presente': (x) => !!x.headers['Content-Security-Policy'],
      'X-Frame-Options presente': (x) => !!x.headers['X-Frame-Options'],
      'sin X-Powered-By (no delata Express)': (x) => !x.headers['X-Powered-By'],
    })
  })

  group('5. Archivos privados', () => {
    const r = http.get(`${BASE_URL}/uploads/receipt_00000000000000000000000000000000.jpg`, { headers: ip(6) })
    check(r, { '/uploads no se sirve estático → 404': (x) => x.status === 404 })
  })

  group('6. Login sin pistas (enumeración de cuentas)', () => {
    const noExiste = http.post(
      `${BASE_URL}/auth/login`,
      JSON.stringify({ email: 'nadie@k6.test', password: 'Cualquier-Cosa-1' }),
      { headers: ip(7) },
    )
    const malaClave = http.post(
      `${BASE_URL}/auth/login`,
      JSON.stringify({ email: 'cliente3@k6.test', password: 'Cualquier-Cosa-1' }),
      { headers: ip(7) },
    )
    check(null, {
      'correo inexistente y clave errada → mismo 401': () =>
        noExiste.status === 401 && malaClave.status === 401 && noExiste.body === malaClave.body,
      // Sin DUMMY_HASH la cuenta inexistente respondería ~0 ms y la real ~bcrypt.
      'tiempos parecidos (< 2x)': () => {
        const a = noExiste.timings.duration
        const b = malaClave.timings.duration
        return Math.max(a, b) / Math.min(a, b) < 2
      },
    })
  })

  group('7. Límites de peticiones (fuerza bruta)', () => {
    // authLimiter: 10 intentos / 15 min por IP. El 11.º tiene que rebotar.
    const estados = []
    for (let i = 0; i < 11; i++) {
      const r = http.post(
        `${BASE_URL}/auth/login`,
        JSON.stringify({ email: 'cliente4@k6.test', password: `clave-mala-${i}` }),
        { headers: ip(8) },
      )
      estados.push(r.status)
    }
    check(null, {
      'intentos 1-10 → 401': () => estados.slice(0, 10).every((s) => s === 401),
      'intento 11 → 429': () => estados[10] === 429,
    })

    // Y bloqueada esa IP, ni la contraseña correcta entra.
    const r = http.post(
      `${BASE_URL}/auth/login`,
      JSON.stringify({ email: 'cliente4@k6.test', password: PASSWORD }),
      { headers: ip(8) },
    )
    check(r, { 'IP bloqueada: ni con la clave correcta → 429': (x) => x.status === 429 })
    check(r, { 'cabecera RateLimit-Reset presente': (x) => !!x.headers['Ratelimit-Reset'] })

    // writeLimiter: 240 escrituras / min por IP. Ráfaga de 250.
    const reqs = []
    for (let i = 0; i < 250; i++) {
      reqs.push(['POST', `${BASE_URL}/pricing/quote`, JSON.stringify({ pickup: PAITA, delivery: DESTINO }), { headers: conToken(tCliente1, 9) }])
    }
    const resps = http.batch(reqs)
    const n429 = resps.filter((x) => x.status === 429).length
    const n200 = resps.filter((x) => x.status === 200).length
    console.log(`ráfaga de 250 escrituras: ${n200} → 200, ${n429} → 429`)
    check(null, { 'ráfaga de 250 escrituras → ~240 pasan, el resto 429': () => n200 <= 240 && n429 >= 10 })
  })
}

export const handleSummary = resumen('05_seguridad')
