import { Router, Request, Response } from 'express'
import multer from 'multer'
import { unlink } from 'fs/promises'
import { query, queryOne } from '../db'
import { requireAuth } from '../middleware/auth'
import {
  UPLOADS_DIR,
  AVATAR_MIME_TO_EXT,
  AVATAR_MAX_BYTES,
  generateAvatarFilename,
  resolveAvatarPath,
} from '../config/uploads'

// ============================================================
// Foto de perfil (ciclo 64)
// ============================================================
// Quien sube es siempre el dueño de la foto: no hay `:userId` en la ruta de
// escritura, sale del token. Quien la mira puede ser otro —el cliente ve al
// repartidor que le toca la puerta— así que la lectura sí acepta un id, pero
// detrás de autenticación: la cara de alguien no se sirve desde una carpeta
// pública con nombre adivinable.

const router = Router()

const storage = multer.diskStorage({
  destination: UPLOADS_DIR,
  filename: (_req, file, cb) => {
    const filename = generateAvatarFilename(file.mimetype)
    if (!filename) {
      cb(new Error('Tipo de archivo no permitido'), '')
      return
    }
    cb(null, filename)
  },
})

const upload = multer({
  storage,
  limits: { fileSize: AVATAR_MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    cb(null, file.mimetype in AVATAR_MIME_TO_EXT)
  },
})

/** Borra del disco lo que multer ya escribió cuando la fila no llegó a existir. */
async function borrarHuerfano(filename: string | undefined): Promise<void> {
  if (!filename) return
  const ruta = resolveAvatarPath(filename)
  if (ruta) await unlink(ruta).catch(() => {})
}

/**
 * Subir o reemplazar mi foto.
 *
 * Reemplazar borra la anterior: guardarlas todas llenaría el disco de caras que
 * nadie va a volver a mirar, y sería conservar datos personales sin motivo.
 */
router.post(
  '/users/me/photo',
  requireAuth,
  upload.single('file'),
  async (req: Request, res: Response) => {
    const subido = req.file?.filename
    try {
      if (!subido) {
        res.status(400).json({ error: 'Falta la imagen' })
        return
      }

      const previo = await queryOne<{ photo_file_name: string | null }>(
        'SELECT photo_file_name FROM users WHERE id = $1',
        [req.user!.userId],
      )

      await query('UPDATE users SET photo_file_name = $2 WHERE id = $1', [
        req.user!.userId,
        subido,
      ])

      // Después del UPDATE: si algo falla antes, la foto vieja sigue siendo la
      // buena y no queremos haberla borrado.
      if (previo?.photo_file_name) await borrarHuerfano(previo.photo_file_name)

      res.status(201).json({ photoFileName: subido })
    } catch (err) {
      await borrarHuerfano(subido)
      console.error('[ProfilePhoto] upload error:', err)
      res.status(500).json({ error: 'No se pudo guardar la foto' })
    }
  },
)

/** Quitar mi foto. Vuelve a mostrarse la inicial. */
router.delete('/users/me/photo', requireAuth, async (req: Request, res: Response) => {
  try {
    const previo = await queryOne<{ photo_file_name: string | null }>(
      'SELECT photo_file_name FROM users WHERE id = $1',
      [req.user!.userId],
    )
    await query('UPDATE users SET photo_file_name = NULL WHERE id = $1', [req.user!.userId])
    if (previo?.photo_file_name) await borrarHuerfano(previo.photo_file_name)
    res.json({ success: true })
  } catch (err) {
    console.error('[ProfilePhoto] delete error:', err)
    res.status(500).json({ error: 'No se pudo quitar la foto' })
  }
})

/**
 * La foto de alguien.
 *
 * Cualquier sesión válida puede pedirla: ya se ven las caras entre cliente y
 * repartidor durante un mandado, y restringirlo a las partes del pedido
 * obligaría a resolver "¿tenemos un pedido en común?" en cada render de un
 * avatar. Lo que sí se evita es que sea pública sin sesión.
 */
router.get('/users/:id/photo', requireAuth, async (req: Request, res: Response) => {
  try {
    const fila = await queryOne<{ photo_file_name: string | null }>(
      'SELECT photo_file_name FROM users WHERE id = $1',
      [req.params.id],
    )
    const ruta = fila?.photo_file_name ? resolveAvatarPath(fila.photo_file_name) : null
    if (!ruta) {
      res.status(404).json({ error: 'Sin foto' })
      return
    }

    // `private`: es de una persona, no de un CDN. El nombre es aleatorio y
    // cambia al reemplazarla, así que el caché del dispositivo no sirve viejo.
    res.setHeader('Cache-Control', 'private, max-age=86400')
    res.sendFile(ruta, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'Sin foto' })
    })
  } catch (err) {
    console.error('[ProfilePhoto] read error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
