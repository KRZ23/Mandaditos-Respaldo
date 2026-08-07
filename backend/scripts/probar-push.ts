/**
 * Manda una notificación de prueba a un usuario y dice qué pasó con ella.
 *
 *   npx tsx scripts/probar-push.ts cristopherspier23@gmail.com
 *   npx tsx scripts/probar-push.ts cristopherspier23@gmail.com "Título" "Cuerpo"
 *
 * Usa el mismo camino que la app en producción (`notifyUser`), así que prueba
 * de verdad la prioridad, el canal y las credenciales de FCM — no una ruta
 * paralela que podría funcionar cuando la real no.
 *
 * Además consulta los RECIBOS. El ticket solo dice que Expo aceptó el mensaje;
 * el recibo dice si FCM llegó a entregarlo, que es la pregunta que importa
 * cuando "no me llega la notificación".
 */
import 'dotenv/config'
import { query, pool } from '../src/db'

const EXPO_RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts'
const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send'

async function main() {
  const [email, titulo, cuerpo] = process.argv.slice(2)
  if (!email) {
    console.error('Falta el correo. Uso: npx tsx scripts/probar-push.ts <correo> [título] [cuerpo]')
    process.exit(1)
  }

  const filas = await query<{ token: string; role: string; user_id: string }>(
    `SELECT p.token, u.role, u.id AS user_id
       FROM push_tokens p JOIN users u ON u.id = p.user_id
      WHERE u.email = $1`,
    [email],
  )

  if (filas.length === 0) {
    console.error(`\n✖ ${email} no tiene ningún token registrado.`)
    console.error('  Inicia sesión en la app con esa cuenta y acepta el permiso de notificaciones.')
    await pool.end()
    process.exit(1)
  }

  console.log(`\n${email} (${filas[0].role}) — ${filas.length} dispositivo(s)\n`)

  const mensajes = filas.map((f) => ({
    to: f.token,
    title: titulo ?? 'Prueba de Tu Encargo Ya!',
    body: cuerpo ?? 'Si ves esto con la pantalla apagada, las push funcionan.',
    data: { type: 'sync_complete' as const },
    sound: 'default',
    channelId: 'default',
    priority: 'high' as const,
    interruptionLevel: 'time-sensitive' as const,
  }))

  const res = await fetch(EXPO_PUSH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(mensajes),
  })

  const enviado = (await res.json()) as {
    data?: { status: string; id?: string; message?: string; details?: { error?: string } }[]
    errors?: unknown
  }

  if (enviado.errors) {
    console.error('✖ Expo rechazó la petición entera:', JSON.stringify(enviado.errors, null, 2))
    await pool.end()
    process.exit(1)
  }

  const ids: string[] = []
  ;(enviado.data ?? []).forEach((ticket, i) => {
    const aparato = `dispositivo ${i + 1}`
    if (ticket.status === 'ok') {
      console.log(`  ✓ ${aparato}: aceptado por Expo (ticket ${ticket.id})`)
      if (ticket.id) ids.push(ticket.id)
    } else {
      console.log(`  ✖ ${aparato}: ${ticket.details?.error ?? 'error'} — ${ticket.message ?? ''}`)
    }
  })

  if (ids.length === 0) {
    await pool.end()
    return
  }

  // Los recibos tardan: FCM tiene que intentar la entrega primero.
  console.log('\nEsperando los recibos de entrega (15 s)...')
  await new Promise((r) => setTimeout(r, 15000))

  const recibosRes = await fetch(EXPO_RECEIPTS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ ids }),
  })
  const recibos = (await recibosRes.json()) as {
    data?: Record<string, { status: string; message?: string; details?: { error?: string } }>
  }

  console.log('')
  for (const [id, recibo] of Object.entries(recibos.data ?? {})) {
    if (recibo.status === 'ok') {
      console.log(`  ✓ ${id}: ENTREGADO a FCM`)
    } else {
      console.log(`  ✖ ${id}: ${recibo.details?.error ?? 'error'} — ${recibo.message ?? ''}`)
      if (recibo.details?.error === 'DeviceNotRegistered') {
        console.log('    → el token ya no vale: desinstalaron la app o revocaron el permiso')
      }
      if (recibo.details?.error === 'MessageRateExceeded') {
        console.log('    → demasiados mensajes seguidos a ese aparato; espera un momento')
      }
      if (recibo.details?.error === 'MismatchSenderId') {
        console.log('    → el google-services.json y las credenciales de FCM no son del mismo proyecto')
      }
    }
  }

  if (Object.keys(recibos.data ?? {}).length === 0) {
    console.log('  (todavía sin recibos; Expo puede tardar más. Reintenta en un minuto)')
  }

  await pool.end()
}

main().catch(async (err) => {
  console.error('Error:', err)
  await pool.end()
  process.exit(1)
})
