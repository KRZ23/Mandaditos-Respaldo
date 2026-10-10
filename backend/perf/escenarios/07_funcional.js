// ============================================================
// Casos de prueba funcionales: el recorrido completo de un mandado
// ============================================================
// Cada caso tiene un ID (CP-xx), un resultado esperado y el obtenido. Corren en
// orden, porque cada uno deja el estado que necesita el siguiente: registro →
// sesión → crear mandado → ofertar → aceptar → recoger → entregar con código →
// calificar. Después: cancelación, administración y CRUD de la carta.
//
// La tabla de resultados la arma perf/apf2_casos.py a partir de las líneas
// `CASO {...}` que este script deja en el log.
import http from 'k6/http'
import { check } from 'k6'
import { BASE_URL, PASSWORD, PAITA, DESTINO, MERCHANT_ID } from '../lib/comun.js'
import { resumen } from '../lib/comun.js'

export const options = {
  vus: 1,
  iterations: 1,
  thresholds: { checks: ['rate==1'] },
}

let ipN = 0
const H = (token) => {
  const h = { 'Content-Type': 'application/json', 'X-Forwarded-For': `192.168.50.${(ipN++ % 250) + 1}` }
  if (token) h.Authorization = `Bearer ${token}`
  return h
}
const post = (ruta, body, token) => http.post(`${BASE_URL}${ruta}`, JSON.stringify(body ?? {}), { headers: H(token) })
const put = (ruta, body, token) => http.put(`${BASE_URL}${ruta}`, JSON.stringify(body ?? {}), { headers: H(token) })
const get = (ruta, token) => http.get(`${BASE_URL}${ruta}`, { headers: H(token) })
const del = (ruta, token) => http.del(`${BASE_URL}${ruta}`, null, { headers: H(token) })
const json = (r, campo) => {
  try {
    return campo ? r.json(campo) : r.json()
  } catch {
    return undefined
  }
}

/** Registra un caso: lo comprueba con k6 y deja la línea para la tabla. */
function caso(id, modulo, descripcion, esperado, res, ok, detalle) {
  check(res, { [`${id} ${descripcion}`]: () => ok })
  const obtenido = `${res ? res.status : '-'}${detalle ? ` · ${detalle}` : ''}`
  console.log(`CASO ${JSON.stringify({ id, modulo, descripcion, esperado, obtenido, ok, ms: res ? Math.round(res.timings.duration) : null })}`)
}

const login = (email) => json(post('/auth/login', { email, password: PASSWORD }), 'token')

export default function () {
  // ── Autenticación ──
  const correo = `nuevo.${Date.now()}@k6.test`
  let r = post('/auth/register', {
    email: correo, password: 'CLAVE_DE_PRUEBA', firstName: 'Nueva', lastName: 'Clienta',
    phone: '987654321', role: 'CLIENT', termsVersion: '2026-09-25',
  })
  caso('CP-01', 'Autenticación', 'Registro de un cliente nuevo', '201 y token', r,
    r.status === 201 && !!json(r, 'token'), `rol ${json(r, 'user.role')}`)

  r = post('/auth/register', {
    email: correo, password: 'CLAVE_DE_PRUEBA', firstName: 'Otra', lastName: 'Vez',
    phone: '987654321', role: 'CLIENT', termsVersion: '2026-09-25',
  })
  // 400 genérico y no 409 a propósito: un "ese correo ya existe" deja enumerar cuentas.
  caso('CP-02', 'Autenticación', 'Registro con un correo ya usado', '400 genérico, sin revelar que existe', r,
    r.status === 400 && !/existe|registrad/i.test(r.body), json(r, 'error'))

  r = post('/auth/register', {
    email: `corta.${Date.now()}@k6.test`, password: '123', firstName: 'A', lastName: 'B',
    phone: '987654321', role: 'CLIENT', termsVersion: '2026-09-25',
  })
  caso('CP-03', 'Autenticación', 'Registro con contraseña de menos de 8 caracteres', '400', r, r.status === 400)

  r = post('/auth/login', { email: 'cliente1@k6.test', password: PASSWORD })
  const tCli = json(r, 'token')
  const refresh = json(r, 'refreshToken')
  caso('CP-04', 'Autenticación', 'Inicio de sesión correcto', '200, token y refresh token', r,
    r.status === 200 && !!tCli && !!refresh, `rol ${json(r, 'user.role')}`)

  r = post('/auth/login', { email: 'cliente1@k6.test', password: 'equivocada' })
  caso('CP-05', 'Autenticación', 'Inicio de sesión con contraseña errada', '401', r, r.status === 401)

  r = get('/auth/me', tCli)
  caso('CP-06', 'Autenticación', 'Consultar el perfil propio', '200 con el correo de la sesión', r,
    r.status === 200 && json(r, 'email') === 'cliente1@k6.test')

  r = post('/auth/refresh', { refreshToken: refresh })
  caso('CP-07', 'Autenticación', 'Renovar la sesión con el refresh token', '200 y tokens nuevos', r,
    r.status === 200 && !!json(r, 'token'))
  r = post('/auth/refresh', { refreshToken: refresh })
  caso('CP-08', 'Autenticación', 'Reusar un refresh token ya rotado', '401', r, r.status === 401)

  // ── Mandados: crear, leer, actualizar ──
  r = post('/pricing/quote', { pickup: PAITA, delivery: DESTINO }, tCli)
  caso('CP-09', 'Mandados', 'Cotizar la tarifa sugerida del recorrido', '200 con banda de tarifa', r,
    r.status === 200, `${json(r, 'km')} km · sugerido S/${json(r, 'sugerido')}`)

  const nuevo = {
    itemDescription: 'Recoger un sobre en la notaría', pickupAddress: 'Plaza de Armas, Paita',
    pickupLat: PAITA.lat, pickupLng: PAITA.lng, deliveryAddress: 'Malecón, Paita',
    deliveryLat: DESTINO.lat, deliveryLng: DESTINO.lng, deliveryFee: 5, itemCategory: 'DOCUMENTOS',
  }
  r = post('/orders', { ...nuevo, deliveryFee: 2 }, tCli)
  caso('CP-10', 'Mandados', 'Crear un mandado con tarifa menor al mínimo (S/2)', '400', r, r.status === 400)

  r = post('/orders', nuevo, tCli)
  const orderId = json(r, 'id')
  caso('CP-11', 'Mandados', 'Crear un mandado (Create)', '201 en PENDING_ASSIGNMENT', r,
    r.status === 201 && json(r, 'status') === 'PENDING_ASSIGNMENT', `estado ${json(r, 'status')}`)

  r = post('/orders', nuevo, tCli)
  caso('CP-12', 'Mandados', 'Crear un segundo mandado con uno activo', 'Rechazado (409/429)', r,
    r.status === 409 || r.status === 429, json(r, 'code'))

  r = get(`/orders/${orderId}`, tCli)
  caso('CP-13', 'Mandados', 'Leer el mandado propio (Read)', '200 con los datos', r,
    r.status === 200 && json(r, 'id') === orderId)

  r = get('/orders', tCli)
  caso('CP-14', 'Mandados', 'Listar los mandados propios', '200 e incluye el creado', r,
    r.status === 200 && (json(r) || []).some((o) => o.id === orderId))

  r = put(`/orders/${orderId}/fee`, { deliveryFee: 7 }, tCli)
  caso('CP-15', 'Mandados', 'Subir la tarifa del mandado (Update)', '200 y tarifa nueva', r,
    r.status === 200 && Number(json(r, 'deliveryFee')) === 7, `tarifa ${json(r, 'deliveryFee')}`)

  // ── Repartidor: en línea, bolsa, oferta ──
  const tRep = login('repartidor1@k6.test')
  const tRepSinTurno = login('repartidor9@k6.test')
  const tRep2 = login('repartidor2@k6.test')

  r = post('/gps/online', { isOnline: true, latitude: PAITA.lat, longitude: PAITA.lng }, tRepSinTurno)
  caso('CP-16', 'Repartidor', 'Ponerse en línea sin turno contratado', '403 shift_required', r,
    r.status === 403 && json(r, 'code') === 'shift_required', json(r, 'code'))

  r = post('/gps/online', { isOnline: true, latitude: PAITA.lat, longitude: PAITA.lng }, tRep)
  caso('CP-17', 'Repartidor', 'Ponerse en línea con turno activo', '200', r, r.status === 200)

  r = get('/orders/available', tRep)
  caso('CP-18', 'Repartidor', 'Ver la bolsa de mandados disponibles', '200 e incluye el mandado', r,
    r.status === 200 && (json(r) || []).some((o) => o.id === orderId))

  r = get('/orders/available', tCli)
  caso('CP-19', 'Repartidor', 'Un cliente intenta ver la bolsa de repartidores', '403', r, r.status === 403)

  r = post(`/orders/${orderId}/bids`, { amount: 7 }, tRep)
  caso('CP-20', 'Ofertas', 'El repartidor oferta por el mandado', '201', r, r.status === 201 || r.status === 200)

  r = get(`/orders/${orderId}/bids`, tCli)
  const ofertas = json(r) || []
  const lista = Array.isArray(ofertas) ? ofertas : ofertas.bids || []
  const bidId = lista[0] && lista[0].id
  caso('CP-21', 'Ofertas', 'El cliente ve las ofertas de su mandado', '200 con 1 oferta', r,
    r.status === 200 && lista.length === 1, `${lista.length} oferta(s)`)

  r = post(`/orders/${orderId}/bids/${bidId}/accept`, {}, tCli)
  caso('CP-22', 'Ofertas', 'El cliente acepta la oferta', '200 y mandado ASSIGNED', r,
    r.status === 200 && json(get(`/orders/${orderId}`, tCli), 'status') === 'ASSIGNED')

  // ── Entrega ──
  r = put(`/orders/${orderId}/delivery-status`, { status: 'IN_TRANSIT' }, tRep2)
  caso('CP-23', 'Entrega', 'Otro repartidor intenta mover el mandado', '403', r, r.status === 403)

  r = put(`/orders/${orderId}/delivery-status`, { status: 'DELIVERED' }, tRep)
  caso('CP-24', 'Entrega', 'Saltar de ASSIGNED a DELIVERED', '409 (transición inválida)', r, r.status === 409)

  r = put(`/orders/${orderId}/delivery-status`, { status: 'ARRIVED_TO_PICKUP' }, tRep)
  caso('CP-25', 'Entrega', 'Llegar al punto de recojo', '200 y mandado PICKED_UP', r,
    r.status === 200 && json(get(`/orders/${orderId}`, tCli), 'status') === 'PICKED_UP')

  r = put(`/orders/${orderId}/delivery-status`, { status: 'IN_TRANSIT' }, tRep)
  caso('CP-26', 'Entrega', 'Salir hacia la entrega', '200 y mandado IN_TRANSIT', r,
    r.status === 200 && json(get(`/orders/${orderId}`, tCli), 'status') === 'IN_TRANSIT')

  r = post(`/orders/${orderId}/delivery-code`, {}, tCli)
  const codigo = json(r, 'code')
  caso('CP-27', 'Entrega', 'El cliente genera el código de entrega', '201 con código de 6 dígitos', r,
    r.status === 201 && /^\d{6}$/.test(codigo || ''))

  r = put(`/orders/${orderId}/delivery-status`, { status: 'DELIVERED' }, tRep)
  caso('CP-28', 'Entrega', 'Marcar entregado sin presentar el código', '409 delivery_code_required', r,
    r.status === 409 && json(r, 'code') === 'delivery_code_required')

  const errado = codigo === '000000' ? '111111' : '000000'
  r = post(`/orders/${orderId}/delivery-code/verify`, { code: errado }, tRep)
  caso('CP-29', 'Entrega', 'Presentar un código incorrecto', '409 invalid_code', r,
    r.status === 409 && json(r, 'code') === 'invalid_code')

  r = post(`/orders/${orderId}/delivery-code/verify`, { code: codigo }, tRep)
  caso('CP-30', 'Entrega', 'Presentar el código correcto', '200', r, r.status === 200)

  r = put(`/orders/${orderId}/delivery-status`, { status: 'DELIVERED' }, tRep)
  caso('CP-31', 'Entrega', 'Marcar el mandado como entregado', '200 y mandado DELIVERED', r,
    r.status === 200 && json(get(`/orders/${orderId}`, tCli), 'status') === 'DELIVERED')

  r = post(`/orders/${orderId}/review`, { rating: 5 }, tCli)
  caso('CP-32', 'Entrega', 'Calificar antes de confirmar la recepción', '409', r, r.status === 409)

  r = put(`/orders/${orderId}/status`, { status: 'COMPLETED_CONFIRMED' }, tCli)
  caso('CP-33', 'Entrega', 'El cliente confirma que recibió el encargo', '200 y COMPLETED_CONFIRMED', r,
    r.status === 200 && json(get(`/orders/${orderId}`, tCli), 'status') === 'COMPLETED_CONFIRMED')

  r = post(`/orders/${orderId}/review`, { rating: 5, comment: 'Rápido y amable' }, tCli)
  caso('CP-34', 'Entrega', 'El cliente califica al repartidor', '201', r, r.status === 201 || r.status === 200)

  // ── Cancelación (Delete lógico) ──
  const tCli2 = login('cliente2@k6.test')
  r = post('/orders', nuevo, tCli2)
  const otroId = json(r, 'id')
  r = put(`/orders/${otroId}/status`, { status: 'CANCELLED' }, tCli2)
  const despues = get(`/orders/${otroId}`, tCli2)
  caso('CP-35', 'Mandados', 'Cancelar un mandado sin asignar (Delete)', '200 y ya no queda activo', r,
    r.status === 200 && (despues.status === 404 || json(despues, 'status') === 'CANCELLED'),
    `después: ${despues.status === 404 ? '404 (borrado)' : json(despues, 'status')}`)

  // ── Administración ──
  const tAdm = login('admin@k6.test')
  r = get('/admin/users', tAdm)
  caso('CP-36', 'Administración', 'El administrador lista usuarios', '200', r, r.status === 200)

  const tVictima = login('cliente20@k6.test')
  const victimaId = json(get('/auth/me', tVictima), 'id')
  r = post(`/admin/users/${victimaId}/suspend`, { reason: 'Prueba funcional de suspensión (k6)', duration: 'LEVE' }, tAdm)
  // Suspender sube token_version: el token vivo muere al instante (401) y el
  // login siguiente explica por qué (403 account_suspended).
  const tras = get('/auth/me', tVictima)
  const reintento = post('/auth/login', { email: 'cliente20@k6.test', password: PASSWORD })
  caso('CP-37', 'Administración', 'Suspender una cuenta corta su sesión al instante', '200; token → 401; login → 403', r,
    r.status === 200 && tras.status === 401 && reintento.status === 403,
    `token: ${tras.status} · login: ${reintento.status} ${json(reintento, 'code') || ''}`)
  post(`/admin/users/${victimaId}/restore`, { reason: 'Fin de la prueba funcional (k6)' }, tAdm)

  // ── Courier: CRUD de la carta del comercio ──
  const tCom = login('comercio@k6.test')
  r = post(`/merchant/${MERCHANT_ID}/categories`, { name: 'Postres de prueba' }, tCom)
  const catId = json(r, 'id') || json(r, 'category.id')
  caso('CP-38', 'Courier', 'El comercio crea una categoría de su carta (Create)', '201', r,
    (r.status === 201 || r.status === 200) && !!catId)

  r = put(`/merchant/${MERCHANT_ID}/categories/${catId}`, { name: 'Postres caseros' }, tCom)
  caso('CP-39', 'Courier', 'El comercio renombra la categoría (Update)', '200', r, r.status === 200)

  r = del(`/merchant/${MERCHANT_ID}/categories/${catId}`, tCom)
  caso('CP-40', 'Courier', 'El comercio elimina la categoría (Delete)', '200/204', r,
    r.status === 200 || r.status === 204)

  r = post(`/merchant/${MERCHANT_ID}/categories`, { name: 'Intrusa' }, tCli)
  // 404 y no 403: a quien no es del comercio no se le confirma que el comercio exista.
  caso('CP-41', 'Courier', 'Un cliente intenta editar la carta del comercio', '403/404', r,
    r.status === 403 || r.status === 404)

  // ── Defecto D-04 (corregido): solo un cliente crea mandados ──
  r = post('/orders', nuevo, login('repartidor4@k6.test'))
  caso('CP-43', 'Mandados', 'Un repartidor intenta crear un mandado', '403', r, r.status === 403)
  r = post('/orders', nuevo, tCom)
  caso('CP-44', 'Mandados', 'Un comercio intenta crear un mandado', '403', r, r.status === 403)

  r = get(`/merchants?lat=${PAITA.lat}&lng=${PAITA.lng}`, tCli)
  caso('CP-42', 'Courier', 'El cliente ve los comercios cercanos (Read)', '200 e incluye el comercio', r,
    r.status === 200 && JSON.stringify(json(r)).includes(MERCHANT_ID))
}

export const handleSummary = resumen('07_funcional')
