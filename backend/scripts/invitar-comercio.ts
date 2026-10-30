/**
 * Anula la contraseña que el admin le puso al dueño de un comercio y le manda
 * el correo para que cree la suya.
 *
 *   npx tsx scripts/invitar-comercio.ts <merchantId>            # muestra a quién iría
 *   npx tsx scripts/invitar-comercio.ts <merchantId> --enviar   # lo hace
 *
 * Para los comercios dados de alta ANTES de que el alta mandara el enlace
 * (2026-10-30): su contraseña la escribió el admin en la app y puede no ser la
 * que el dueño cree. Después de esto, la única forma de entrar es el enlace.
 * No toca una cuenta cuyo dueño ya eligió su contraseña (`activated_at`).
 *
 * Contra producción va por un proxy TCP temporal del Postgres (ver
 * `infra/postgres/README.md`) con las variables del backend:
 *
 *   DATABASE_URL=<proxy> railway run --service backend -- npx tsx scripts/invitar-comercio.ts …
 *
 * Imprime si el correo salió, nunca el enlace: es una credencial.
 */
import 'dotenv/config'
import { pool } from '../src/db'
import {
  anularClaveDelAdmin,
  buscarDuenoComercio,
  emitirInvitacionComercio,
} from '../src/services/invitacionComercio'

const ocultar = (email: string) => email.replace(/^(.{3}).*(@.*)$/, '$1***$2')

async function main() {
  const [merchantId, bandera] = process.argv.slice(2)
  if (!merchantId) {
    console.error('Uso: npx tsx scripts/invitar-comercio.ts <merchantId> [--enviar]')
    process.exit(1)
  }

  const dueno = await buscarDuenoComercio(merchantId)
  if (!dueno) {
    console.error('Ese comercio no tiene dueño con cuenta.')
    process.exit(1)
  }
  console.log(`Comercio: ${dueno.merchant_name}`)
  console.log(`Dueño:    ${dueno.first_name} <${ocultar(dueno.email)}>`)

  if (dueno.activated_at) {
    console.error('Ya eligió su contraseña: que use "Olvidé mi contraseña" en el panel.')
    process.exit(1)
  }
  if (bandera !== '--enviar') {
    console.log('\nNo se hizo nada. Repite con --enviar para anular la contraseña y mandar el correo.')
    return
  }

  if (!(await anularClaveDelAdmin(dueno.id))) {
    console.error('No se pudo anular la contraseña (¿cambió la cuenta mientras tanto?).')
    process.exit(1)
  }
  const inv = await emitirInvitacionComercio(dueno)
  console.log('\nContraseña anterior anulada y sesiones cerradas.')
  console.log(`Correo:   ${inv.emailSent ? 'enviado' : 'NO salió (revisa RESEND_API_KEY)'}`)
  console.log(`Enlace:   ${inv.link ? 'al panel' : 'sin MERCHANT_PANEL_URL: solo código'}`)
  console.log(`Vence:    ${inv.expiresAt}`)
}

main()
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(() => pool.end())
