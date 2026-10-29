// ============================================================
// MANDADITOS SAC - Ver los correos sin mandarlos (ciclo 87)
// ============================================================
// Arma cada correo con datos de ejemplo y escribe su HTML en una carpeta, para
// abrirlo en el navegador. No manda nada: reemplaza `fetch` antes de que el
// mailer llegue a Resend y se queda con lo que iba a enviar.
//
//   npx tsx scripts/vista-correos.ts [carpeta]
//
// Un navegador no es un cliente de correo: antes de dar un cambio por bueno,
// mandar uno de cada uno a Gmail y a Outlook.

import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const salida = path.resolve(process.argv[2] ?? 'vista-correos')
// Con clave el mailer intenta enviar —que es lo que se intercepta—; sin ella
// solo imprime el texto.
process.env.RESEND_API_KEY = 're_vista_previa'

const capturados: { subject: string; html?: string; text: string }[] = []
globalThis.fetch = (async (_url: string, init?: { body?: string }) => {
  capturados.push(JSON.parse(init?.body ?? '{}'))
  return new Response('{}', { status: 200 })
}) as typeof fetch

async function main() {
  const m = await import('../src/services/mailer')
  const ahora = new Date()

  await m.sendVerificationCodeEmail('ana@ejemplo.pe', '482913')
  await m.sendPasswordResetEmail({ to: 'ana@ejemplo.pe', token: 'a3f9'.repeat(16) })
  await m.sendAccountExistsEmail('ana@ejemplo.pe')
  await m.sendClaimReceiptEmail({
    to: 'ana@ejemplo.pe',
    code: 'LR-2026-000123',
    kind: 'RECLAMO',
    proveedor: 'Mandaditos',
    registradoEl: ahora,
    respondeAntesDe: new Date(ahora.getTime() + 15 * 86_400_000),
    resumen: [
      ['Pedido', 'Pollo a la brasa 1/4 · Pollería El Buen Sabor'],
      ['Detalle', 'Llegó incompleto: faltaron las papas y la gaseosa.'],
      ['Pedido del consumidor', 'Devolución de lo que faltó.'],
    ],
  })

  const { sendDriverInvitationEmail } = await import('../src/services/correoInvitacion')
  await sendDriverInvitationEmail({
    to: 'carlos@ejemplo.pe',
    firstName: 'Carlos',
    link: `${process.env.APP_URL ?? 'https://api.mandaditos.codigma.pe'}/activar-cuenta?token=${'b7e1'.repeat(16)}`,
    expiresAt: new Date(ahora.getTime() + 72 * 3_600_000),
  })

  await mkdir(salida, { recursive: true })
  const nombres = ['verificacion', 'recuperar', 'cuenta-existente', 'reclamo', 'invitacion']
  for (const [i, c] of capturados.entries()) {
    const archivo = path.join(salida, `${String(i + 1).padStart(2, '0')}-${nombres[i] ?? 'correo'}.html`)
    await writeFile(archivo, c.html ?? `<pre>${c.text}</pre>`)
    console.log(`${archivo}  ·  ${c.subject}`)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
