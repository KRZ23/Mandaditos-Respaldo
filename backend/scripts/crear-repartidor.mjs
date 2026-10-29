#!/usr/bin/env node
// ============================================================
// MANDADITOS SAC - Dar de alta repartidores por la API
// ============================================================
// Lo mismo que el botón "Nuevo repartidor" del panel (ciclo 85), desde la
// terminal: pide los datos, llama a POST /admin/drivers con una sesión de
// admin y, si se quiere, asigna el turno y deja puesta la contraseña.
//
// Obligatorios: correo, nombre, celular y placa. Todo lo demás es opcional y
// se salta con Enter.
//
//   node scripts/crear-repartidor.mjs                 # contra producción
//   node scripts/crear-repartidor.mjs --api=http://localhost:3000
//   node scripts/crear-repartidor.mjs --correo=ana@x.pe --nombre="Ana Ruiz" \
//        --celular=987654321 --placa=ABC-123 --turno=BOTH
//
// Cada dato puede venir como `--campo=valor`; lo que no venga, se pregunta.
// Campos: correo, nombre, apellido, celular, placa, motivo, turno (MORNING,
// NIGHT, BOTH), monto, metodo, password, admin (correo del admin).
//
// Con --si no confirma ni pregunta lo opcional: lo que no venga como flag toma
// su valor por defecto (sin turno, contraseña por enlace). Lo obligatorio que
// falte se pregunta igual.
//
// La sesión de admin sale de ADMIN_TOKEN si está definida; si no, pide correo
// y contraseña (la contraseña no se ve al escribirla y no queda en ningún
// archivo ni en el historial).
//
// Sin dependencias: Node 22, el mismo del backend.
// ============================================================

import { createInterface } from 'node:readline'
import { stdin, stdout, env, argv, exit } from 'node:process'

const API_POR_DEFECTO = 'https://api.mandaditos.codigma.pe'

// Mismos turnos que `src/config/shifts.ts`. Los precios solo se muestran: si
// no se escribe un monto, el servidor usa el suyo.
const TURNOS = {
  MORNING: 'Diurno, 06:00-18:00 (S/ 20)',
  NIGHT: 'Nocturno, 18:00-06:00 (S/ 20)',
  BOTH: 'Ambos, 24 horas (S/ 30)',
}

// ── Argumentos ──

const flags = {}
for (const arg of argv.slice(2)) {
  const m = arg.match(/^--([a-z]+)(?:=(.*))?$/)
  if (!m) {
    console.error(`No entiendo "${arg}". Usa --campo=valor.`)
    exit(1)
  }
  flags[m[1]] = m[2] ?? 'true'
}
const API = (flags.api || env.MANDADITOS_API || API_POR_DEFECTO).replace(/\/$/, '')
const SIN_CONFIRMAR = flags.si === 'true'

// ── Entrada por consola ──

const rl = createInterface({ input: stdin, output: stdout, terminal: stdin.isTTY })
let silenciado = false
// Para la contraseña: lo que se teclea no se repite en pantalla.
rl._writeToOutput = (s) => {
  if (!silenciado) rl.output.write(s)
}

// Las líneas se encolan en vez de pedirse con `rl.question`: con la entrada
// redirigida (`< respuestas.txt`) llegan todas de golpe, y las que llegan
// antes de cada pregunta se perderían.
const cola = []
const esperando = []
let entradaCerrada = false
rl.on('line', (linea) => {
  const quien = esperando.shift()
  if (quien) quien.resolve(linea)
  else cola.push(linea)
})
rl.on('close', () => {
  entradaCerrada = true
  for (const quien of esperando.splice(0)) quien.reject(new Error('Se terminó la entrada sin completar los datos.'))
})

function leerLinea() {
  if (cola.length) return Promise.resolve(cola.shift())
  if (entradaCerrada) return Promise.reject(new Error('Se terminó la entrada sin completar los datos.'))
  return new Promise((resolve, reject) => esperando.push({ resolve, reject }))
}

async function preguntar(texto) {
  stdout.write(texto)
  return (await leerLinea()).trim()
}

async function preguntarOculto(texto) {
  stdout.write(texto)
  silenciado = stdin.isTTY
  try {
    return await leerLinea()
  } finally {
    if (silenciado) stdout.write('\n')
    silenciado = false
  }
}

/**
 * Pide un dato hasta que valga. `normalizar` devuelve el valor limpio o lanza
 * un Error con el motivo, que se muestra y se vuelve a preguntar. Si el dato
 * vino por flag y no vale, se pregunta igual.
 */
async function pedir(clave, etiqueta, { obligatorio = false, normalizar = (v) => v, ayuda } = {}) {
  let valor = flags[clave]
  // Con --si solo se pregunta lo obligatorio que falte; lo opcional queda en
  // su valor por defecto.
  if (valor === undefined && SIN_CONFIRMAR && !obligatorio) return undefined
  for (;;) {
    if (valor === undefined) {
      const marca = obligatorio ? ' *' : ' (opcional)'
      valor = await preguntar(`${etiqueta}${marca}${ayuda ? ` [${ayuda}]` : ''}: `)
    }
    if (!valor) {
      if (!obligatorio) return undefined
      console.log('  Es obligatorio.')
      valor = undefined
      continue
    }
    try {
      return normalizar(valor)
    } catch (err) {
      console.log(`  ${err.message}`)
      valor = undefined
    }
  }
}

async function confirmar(texto, porDefecto) {
  // Con --si cada pregunta toma su valor por defecto: crear sí, poner la
  // contraseña no, crear otro no.
  if (SIN_CONFIRMAR) return porDefecto
  const r = (await preguntar(`${texto} ${porDefecto ? '(S/n)' : '(s/N)'} `)).toLowerCase()
  return r === '' ? porDefecto : r.startsWith('s')
}

// ── Validaciones (las mismas reglas que el servidor, para no gastar un intento) ──

const correo = (v) => {
  const c = v.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c) || c.length > 255) throw new Error('Ese correo no es válido.')
  return c
}

/** Celular peruano: 9 dígitos que empiezan con 9. Acepta espacios, guiones y +51. */
const celular = (v) => {
  const c = v.replace(/[\s-]/g, '').replace(/^\+?51(?=9\d{8}$)/, '')
  if (!/^9\d{8}$/.test(c)) throw new Error('Debe ser un celular de 9 dígitos que empiece con 9 (ej. 987654321).')
  return c
}

const placa = (v) => {
  const p = v.trim().toUpperCase().replace(/\s+/g, '-')
  if (!/^[A-Z0-9-]{4,20}$/.test(p)) throw new Error('Solo letras, números y guion (ej. ABC-123 o 1234-AB).')
  return p
}

const texto = (max) => (v) => {
  if (v.length > max) throw new Error(`Máximo ${max} caracteres.`)
  return v
}

const motivo = (v) => {
  if (v.length < 10 || v.length > 500) throw new Error('El motivo va entre 10 y 500 caracteres.')
  return v
}

const turno = (v) => {
  const t = v.trim().toUpperCase()
  const porNumero = { 1: 'MORNING', 2: 'NIGHT', 3: 'BOTH' }[t]
  const elegido = porNumero ?? t
  if (!TURNOS[elegido]) throw new Error('Elige 1, 2 o 3 (o MORNING, NIGHT, BOTH).')
  return elegido
}

const monto = (v) => {
  const n = Number(v.replace(',', '.'))
  if (!Number.isFinite(n) || n < 0) throw new Error('Un número, por ejemplo 20 o 25.50.')
  return n
}

const password = (v) => {
  if (v.length < 8) throw new Error('Mínimo 8 caracteres.')
  return v
}

// ── API ──

async function llamar(metodo, ruta, cuerpo, token) {
  let res
  try {
    res = await fetch(`${API}${ruta}`, {
      method: metodo,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    })
  } catch (err) {
    throw new Error(`No hubo conexión con ${API} (${err.cause?.code ?? err.message}).`)
  }
  const datos = await res.json().catch(() => ({}))
  if (!res.ok) {
    const detalle = datos.error ?? `HTTP ${res.status}`
    const err = new Error(datos.code ? `${detalle} (${datos.code})` : detalle)
    err.status = res.status
    throw err
  }
  return datos
}

async function sesionAdmin() {
  if (env.ADMIN_TOKEN) return env.ADMIN_TOKEN
  console.log(`Sesión de administrador en ${API}`)
  const email = env.ADMIN_EMAIL || (await pedir('admin', 'Correo del admin', { obligatorio: true, normalizar: correo }))
  const clave = await preguntarOculto('Contraseña del admin: ')
  const datos = await llamar('POST', '/auth/login', { email, password: clave })
  if (datos.user?.role !== 'PLATFORM_ADMIN') {
    throw new Error(`${email} no es administrador: no puede dar de alta repartidores.`)
  }
  console.log(`Sesión abierta como ${datos.user.firstName} ${datos.user.lastName}.\n`)
  return datos.token
}

// ── Un alta ──

async function pedirDatos() {
  const datos = {}
  datos.correo = await pedir('correo', 'Correo', { obligatorio: true, normalizar: correo })
  datos.nombre = await pedir('nombre', 'Nombre', { obligatorio: true, normalizar: texto(100) })
  datos.apellido = await pedir('apellido', 'Apellido', { normalizar: texto(100) })
  // El servidor exige apellido. Si no se escribió, sale del nombre completo
  // ("Ana Ruiz" → Ana / Ruiz); con una sola palabra no hay de dónde sacarlo.
  if (!datos.apellido) {
    const partes = datos.nombre.split(/\s+/)
    if (partes.length > 1) {
      datos.apellido = partes.slice(1).join(' ')
      datos.nombre = partes[0]
    } else {
      console.log('  El servidor necesita un apellido y el nombre tiene una sola palabra.')
      delete flags.apellido
      datos.apellido = await pedir('apellido', 'Apellido', { obligatorio: true, normalizar: texto(100) })
    }
  }
  datos.celular = await pedir('celular', 'Celular', { obligatorio: true, normalizar: celular })
  datos.placa = await pedir('placa', 'Placa', { obligatorio: true, normalizar: placa })
  datos.motivo =
    (await pedir('motivo', 'Motivo para la auditoría', {
      normalizar: motivo,
      ayuda: 'Enter = "Alta de repartidor por script de administración"',
    })) ?? 'Alta de repartidor por script de administración'

  if (flags.turno === undefined && !SIN_CONFIRMAR) {
    console.log('Turno: 1) ' + TURNOS.MORNING + '   2) ' + TURNOS.NIGHT + '   3) ' + TURNOS.BOTH)
  }
  datos.turno = await pedir('turno', 'Turno', { normalizar: turno, ayuda: 'Enter = sin turno, no podrá ponerse en línea' })
  if (datos.turno) {
    datos.monto = await pedir('monto', 'Monto pagado', { normalizar: monto, ayuda: 'Enter = precio del turno' })
    datos.metodo =
      (await pedir('metodo', 'Método de pago', { normalizar: (v) => texto(20)(v.toUpperCase()), ayuda: 'Enter = EFECTIVO' })) ??
      'EFECTIVO'
  }

  // La contraseña se puede dejar puesta ya (útil para cuentas de prueba) o
  // dejar que la persona la cree con el enlace, que es lo normal.
  if (flags.password !== undefined) {
    datos.password = password(flags.password)
  } else if (await confirmar('¿Le pones tú la contraseña ahora? (si no, la crea con el enlace)', false)) {
    for (;;) {
      const p1 = await preguntarOculto('Contraseña (mín. 8): ')
      try {
        password(p1)
      } catch (err) {
        console.log(`  ${err.message}`)
        continue
      }
      if ((await preguntarOculto('Repítela: ')) === p1) {
        datos.password = p1
        break
      }
      console.log('  No coinciden.')
    }
  }
  return datos
}

function resumen(d) {
  const filas = [
    ['Correo', d.correo],
    ['Nombre', `${d.nombre} ${d.apellido}`],
    ['Celular', d.celular],
    ['Placa', d.placa],
    ['Motivo', d.motivo],
    ['Turno', d.turno ? `${TURNOS[d.turno]}, pagado ${d.monto ?? 'precio del turno'} por ${d.metodo}` : 'sin turno'],
    ['Contraseña', d.password ? 'la pones tú ahora' : 'la crea con el enlace'],
  ]
  console.log('\n' + filas.map(([k, v]) => `  ${k.padEnd(11)} ${v}`).join('\n') + '\n')
}

async function darDeAlta(token, d) {
  const alta = await llamar(
    'POST',
    '/admin/drivers',
    {
      firstName: d.nombre,
      lastName: d.apellido,
      email: d.correo,
      phone: d.celular,
      vehiclePlate: d.placa,
      reason: d.motivo,
    },
    token,
  )
  console.log(`✔ Repartidor creado: ${alta.userId}`)
  if (alta.accountStatus === 'PENDING_REVIEW') {
    console.log('  Nace en revisión: podrá entrar, pero no ponerse en línea hasta que se aprueben sus documentos.')
  }

  // Cada paso que sigue es independiente: si uno falla, el alta ya está hecha y
  // se termina a mano desde el panel. Por eso no se corta el script.
  if (d.turno) {
    try {
      const t = await llamar(
        'POST',
        '/admin/driver-shifts',
        { driverId: alta.userId, shiftType: d.turno, paidAmount: d.monto, paymentMethod: d.metodo },
        token,
      )
      const fin = new Date(t.subscription.endsAt).toLocaleString('es-PE', { timeZone: 'America/Lima' })
      console.log(`✔ Turno ${d.turno} asignado (${t.subscription.status}), vence ${fin}`)
    } catch (err) {
      console.log(`✘ El turno no se asignó: ${err.message}. Asígnalo desde el panel.`)
    }
  }

  const enlace = alta.invitation?.link
  if (d.password && enlace) {
    try {
      const tokenInvitacion = new URL(enlace).searchParams.get('token')
      await llamar('POST', '/auth/reset-password', { token: tokenInvitacion, newPassword: d.password })
      console.log('✔ Contraseña puesta: ya puede entrar a la app con su correo.')
      if (alta.invitation.emailSent) console.log('  El enlace del correo que le llegó ya no sirve: se usó para esto.')
      return
    } catch (err) {
      console.log(`✘ La contraseña no se puso: ${err.message}. Que la cree con el enlace de abajo.`)
    }
  }
  if (enlace) {
    const vence = new Date(alta.invitation.expiresAt).toLocaleString('es-PE', { timeZone: 'America/Lima' })
    console.log(alta.invitation.emailSent ? '✔ Le llegó un correo con el enlace.' : '! No se mandó el correo: compártele el enlace.')
    console.log(`  Enlace para crear su contraseña (vence ${vence}):\n  ${enlace}`)
  }
}

// ── Principal ──

async function main() {
  const token = await sesionAdmin()
  for (;;) {
    const datos = await pedirDatos()
    resumen(datos)
    if (await confirmar('¿Crear este repartidor?', true)) {
      try {
        await darDeAlta(token, datos)
      } catch (err) {
        console.log(`✘ No se creó: ${err.message}`)
        process.exitCode = 1
        if (err.status === 500) console.log('  Un 500 en el alta suele ser la migración 82 sin aplicar en esa base.')
      }
    } else {
      console.log('No se creó nada.')
    }
    // Con datos por flags se hace un alta y se termina: es para usarlo en un script.
    if (SIN_CONFIRMAR || Object.keys(flags).some((k) => !['api', 'si', 'admin'].includes(k))) break
    if (!(await confirmar('\n¿Crear otro?', false))) break
    console.log('')
  }
}

main()
  .catch((err) => {
    console.error(`✘ ${err.message}`)
    process.exitCode = 1
  })
  .finally(() => rl.close())
