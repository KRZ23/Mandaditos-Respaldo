import { Router, Request, Response } from 'express'
import path from 'path'

// ============================================================
// MANDADITOS SAC - El logo de los correos (ciclo 87)
// ============================================================
// Un correo no puede traer la imagen dentro: Gmail bloquea las `data:` y
// muestra las imágenes a través de su propio proxy, que las pide por URL. Así
// que el logo necesita una dirección pública.
//
// Es UN archivo fijo, del repo, servido por su nombre exacto. No es un
// `express.static`: el ciclo 28 retiró el de `/uploads` porque servía lo que
// subían los usuarios, y esto no expone ningún directorio.

const router = Router()

/** `backend/assets/`, igual desde `src/routes` (tsx) que desde `dist/routes`. */
const LOGO = path.join(__dirname, '..', '..', 'assets', 'logo-correo.png')

router.get('/marca/logo-correo.png', (_req: Request, res: Response) => {
  // Un día de caché: si el logo cambia, el proxy de Gmail lo vuelve a pedir
  // al día siguiente, y mientras tanto no se le pide al backend en cada correo.
  res.set('Cache-Control', 'public, max-age=86400')
  // helmet manda `Cross-Origin-Resource-Policy: same-origin`, y con eso un
  // cliente de correo web que pinte la imagen desde otro origen la descarta.
  res.set('Cross-Origin-Resource-Policy', 'cross-origin')
  res.sendFile(LOGO)
})

export default router
