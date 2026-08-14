// Barrido de sanciones de punta a punta (ciclo 43).
// Fabrica lo que el barrido tiene que encontrar, lo corre, y lo borra.
import 'dotenv/config'
import { query } from '../src/db'

const ID = '00000000-0000-0000-0000-0000000043e1'
const ok = (m: string) => console.log(`  \x1b[32mOK\x1b[0m   ${m}`)
const bad = (m: string) => { console.log(`  \x1b[31mFALLA\x1b[0m ${m}`); fallos++ }
let fallos = 0

async function main() {
  const { restaurarSuspensionesVencidas, avisarDocumentosAtrasados } =
    await import('../src/services/sanctionSweep')

  await query(`DELETE FROM driver_documents WHERE driver_id = $1`, [ID])
  await query(`DELETE FROM users WHERE id = $1`, [ID])
  await query(
    `INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role,
                        account_status, suspended_at, suspended_until, suspended_reason)
     VALUES ($1, 'barrido@v43.test', 'x', 'B', 'V43', '999000436', 'DRIVER',
             'SUSPENDED', now() - INTERVAL '2 days', now() - INTERVAL '5 minutes', 'prueba 43')`,
    [ID],
  )
  await query(
    `INSERT INTO driver_documents (driver_id, kind, file_name, status, created_at)
     VALUES ($1, 'LICENCIA', 'noexiste.jpg', 'PENDING', now() - INTERVAL '40 hours')`,
    [ID],
  )

  const restaurados = await restaurarSuspensionesVencidas()
  restaurados >= 1 ? ok(`el barrido restauró ${restaurados} cuenta(s)`) : bad('no restauró nada')

  const estado = await query<{ account_status: string; suspended_until: Date | null }>(
    'SELECT account_status, suspended_until FROM users WHERE id = $1', [ID],
  )
  estado[0]?.account_status === 'ACTIVE' ? ok('la cuenta quedó ACTIVE') : bad(`quedó ${estado[0]?.account_status}`)
  estado[0]?.suspended_until === null ? ok('y sin fecha de fin colgando') : bad('conservó suspended_until')

  const avisados = await avisarDocumentosAtrasados()
  avisados >= 1 ? ok(`avisó de ${avisados} documento(s) atrasado(s)`) : bad('no avisó de la bandeja')

  // Segunda pasada seguida: el cooldown de seis horas tiene que callarla.
  const repetido = await avisarDocumentosAtrasados()
  repetido === 0 ? ok('no repite el aviso en la misma ventana') : bad('avisó dos veces seguidas')

  // ── El aviso al equipo por abandonos en cadena ──
  const { avisarAbandonosEnCadena } = await import('../src/services/sanctionSweep')

  // Cuatro abandonos declarados: peso 4, que es donde empieza el último escalón.
  for (let i = 0; i < 4; i++) {
    await query(
      `INSERT INTO order_audit (order_id, client_id, driver_id, action, reason_code, snapshot, created_at)
       VALUES (uuid_generate_v4(), $1, $1, 'DELIVERY_RELEASED', 'DRIVER_PERCANCE', '{}'::jsonb,
               (now() AT TIME ZONE 'UTC'))`,
      [ID],
    )
  }

  const reportados = await avisarAbandonosEnCadena()
  reportados >= 1 ? ok(`reportó ${reportados} repartidor(es) al equipo`) : bad('no reportó a nadie')

  // Segunda pasada: una vez al día por persona, no una por minuto.
  const otraVez = await avisarAbandonosEnCadena()
  otraVez === 0 ? ok('no repite el reporte el mismo día') : bad('reportó dos veces seguidas')

  const registro = await query<{ n: string }>(
    `SELECT count(*)::text AS n FROM sanction_log WHERE user_id = $1 AND kind = 'ABANDON_ALERT'`,
    [ID],
  )
  registro[0]?.n === '1' ? ok('el aviso quedó registrado una sola vez') : bad(`quedaron ${registro[0]?.n}`)

  await query(`DELETE FROM sanction_log WHERE user_id = $1`, [ID])
  await query(`DELETE FROM order_audit WHERE driver_id = $1`, [ID])
  await query(`DELETE FROM driver_documents WHERE driver_id = $1`, [ID])
  await query(`DELETE FROM users WHERE id = $1`, [ID])
  const quedan = await query<{ n: string }>(
    `SELECT count(*)::text AS n FROM users WHERE email = 'barrido@v43.test'`)
  quedan[0]?.n === '0' ? ok('la base quedó como estaba') : bad('quedó la cuenta de prueba')

  console.log(fallos === 0 ? '\n\x1b[32mBARRIDO OK\x1b[0m' : `\n\x1b[31m${fallos} FALLO(S)\x1b[0m`)
  process.exit(fallos)
}
main()
