import { Router, Request, Response } from 'express'
import multer from 'multer'
import { unlink } from 'fs/promises'
import { query, queryOne } from '../db'
import { requireAuth } from '../middleware/auth'
import { requireMerchantOwner, requireMerchantMember, requireGroupManager, puedeEditarBiblioteca } from '../middleware/merchant'
import {
  MERCHANT_IMAGE_MAX_BYTES,
  MERCHANT_IMAGE_MIME_TO_EXT,
  UPLOADS_DIR,
  generateMerchantImageFilename,
  merchantImageFilenameFromUrl,
  resolveMerchantImagePath,
} from '../config/uploads'

// ============================================================
// MANDADITOS SAC - Imágenes del comercio
// ============================================================
// El panel de comercios pedía un ENLACE para la foto de un producto, porque no
// había dónde subir el archivo. Nadie tiene un hosting a mano, así que o se
// dejaba vacío o se pegaba lo primero que diera el navegador: en producción
// había un `blob:http://localhost:3001/…` guardado en la base, que no apunta a
// nada desde ninguna otra máquina.
//
// Acá se sube de verdad. El archivo se guarda con nombre aleatorio y la base
// se queda con la URL absoluta —no con una ruta relativa— porque quien la
// consume es la app móvil, que no tiene un origen contra el que resolverla.

const router = Router()

// Memoria y no disco: el archivo solo se escribe si quien sube es del comercio.
// Con `diskStorage` un extraño dejaría bytes en el servidor antes del 403.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MERCHANT_IMAGE_MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    cb(null, file.mimetype in MERCHANT_IMAGE_MIME_TO_EXT)
  },
})

/**
 * La base pública desde la que se sirve esto.
 *
 * Sale de la propia petición en vez de una variable de entorno: el backend ya
 * corre detrás del proxy de Railway con `trust proxy`, así que `req.protocol`
 * y el host son los que ve el cliente. Una variable más es una variable que
 * alguien olvida de poner y deja URLs rotas en la base.
 */
function baseUrl(req: Request): string {
  return process.env.APP_URL?.replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`
}

async function guardar(
  req: Request,
  buffer: Buffer,
  mimetype: string,
): Promise<{ filename: string; url: string }> {
  const filename = generateMerchantImageFilename(mimetype)
  if (!filename) throw new Error('mimetype no permitido')

  const ruta = resolveMerchantImagePath(filename)
  if (!ruta) throw new Error('nombre de archivo inválido')

  const { writeFile, mkdir } = await import('fs/promises')
  await mkdir(UPLOADS_DIR, { recursive: true })
  await writeFile(ruta, buffer)

  return { filename, url: `${baseUrl(req)}/merchant-images/${filename}` }
}

/** Borra del disco una imagen que ya nadie referencia. Nunca es fatal. */
/**
 * Plan 84: al migrar a grupos (ciclo 83) el local, su grupo y su carta quedaron
 * apuntando al MISMO archivo de logo. Cambiar uno no puede dejar sin imagen a
 * los otros: se borra solo si ya nadie lo usa.
 */
async function borrarLogoSinUso(nombre: string | null): Promise<void> {
  if (!nombre) return
  const enUso = await queryOne<{ n: number }>(
    `SELECT ((SELECT count(*) FROM merchants WHERE logo_file_name = $1)
           + (SELECT count(*) FROM merchant_groups WHERE logo_file_name = $1)
           + (SELECT count(*) FROM menu_lists WHERE logo_file_name = $1))::int AS n`,
    [nombre],
  )
  if ((enUso?.n ?? 0) === 0) await borrarSiEsNuestra(nombre)
}

async function borrarSiEsNuestra(nombre: string | null): Promise<void> {
  if (!nombre) return
  const ruta = resolveMerchantImagePath(nombre)
  if (ruta) await unlink(ruta).catch(() => {})
}

/**
 * Lo mismo a partir de la URL guardada en la base. Una URL que no es nuestra
 * (un enlace externo de antes) no se toca.
 */
export async function borrarImagenDeUrl(url: string | null | undefined): Promise<void> {
  await borrarSiEsNuestra(merchantImageFilenameFromUrl(url ?? null))
}

// ============================================================
// Servir
// ============================================================
// Sin `requireAuth` a propósito: ver esto en el panel y en la app significa
// meterlo en un `<img>`, que no manda cabeceras. Es material de escaparate.
router.get('/merchant-images/:filename', (req: Request, res: Response) => {
  const ruta = resolveMerchantImagePath(String(req.params.filename))
  if (!ruta) {
    res.status(404).json({ error: 'Imagen no encontrada' })
    return
  }

  // El nombre es aleatorio y cambia al reemplazar la imagen, así que se puede
  // cachear fuerte sin miedo a servir una foto vieja.
  res.setHeader('Cache-Control', 'public, max-age=604800, immutable')
  // helmet pone CORP `same-origin`, y el panel vive en otro origen
  // (comercios.* contra api.*): el navegador bloqueaba el `<img>` del logo y
  // del QR. Es imagen pública, así que se abre a cualquier origen.
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
  res.sendFile(ruta, (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: 'Imagen no encontrada' })
  })
})

// ============================================================
// Subir
// ============================================================

/**
 * Plan 84: el logo de una carta, que es lo que el cliente ve en su tarjeta.
 * Lo cambia quien administra el grupo, igual que el resto de la carta.
 */
router.post(
  '/merchant/:merchantId/group/lists/:listId/logo',
  requireAuth,
  requireMerchantMember,
  requireGroupManager,
  upload.single('file'),
  async (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Falta la imagen (JPG, PNG o WebP, hasta 3 MB)' })
      return
    }
    try {
      const carta = await queryOne<{ logo_file_name: string | null }>(
        'SELECT logo_file_name FROM menu_lists WHERE id = $1 AND group_id = $2',
        [String(req.params.listId), req.merchant!.groupId],
      )
      if (!carta) {
        res.status(404).json({ error: 'Carta no encontrada' })
        return
      }
      const { filename, url } = await guardar(req, req.file.buffer, req.file.mimetype)
      await query('UPDATE menu_lists SET logo_file_name = $2 WHERE id = $1', [String(req.params.listId), filename])
      // Al migrar (ciclo 83) la carta heredó el MISMO archivo que el logo del
      // local y del grupo: solo se borra si ya nadie lo usa.
      await borrarLogoSinUso(carta.logo_file_name)
      res.status(201).json({ logoFileName: filename, url })
    } catch (err) {
      console.error('[MerchantImages] logo de carta:', err)
      res.status(500).json({ error: 'No pudimos guardar el logo' })
    }
  },
)

/** El logo es la identidad del negocio: solo el dueño lo cambia. */
router.post(
  '/merchant/:merchantId/logo',
  requireAuth,
  requireMerchantMember,
  requireMerchantOwner,
  upload.single('file'),
  async (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Falta la imagen (JPG, PNG o WebP, hasta 3 MB)' })
      return
    }

    try {
      const previo = await queryOne<{ logo_file_name: string | null }>(
        'SELECT logo_file_name FROM merchants WHERE id = $1',
        [req.merchant!.id],
      )

      const { filename, url } = await guardar(req, req.file.buffer, req.file.mimetype)

      await query('UPDATE merchants SET logo_file_name = $2 WHERE id = $1', [
        req.merchant!.id,
        filename,
      ])

      // Después del UPDATE: si algo falla antes, el logo viejo sigue siendo el
      // bueno y no queremos haberlo borrado.
      await borrarLogoSinUso(previo?.logo_file_name ?? null)

      res.status(201).json({ logoFileName: filename, url })
    } catch (err) {
      console.error('[MerchantImages] logo:', err)
      res.status(500).json({ error: 'No pudimos guardar el logo' })
    }
  },
)

/**
 * 2026-11-17. El banner es la portada de la ficha del local en la app: una
 * imagen ancha que el logo cuadrado no cubre. Como el logo, es identidad del
 * negocio y solo la cambia el dueño. Nadie más apunta a este archivo, así que
 * el anterior se borra sin más.
 */
router.post(
  '/merchant/:merchantId/banner',
  requireAuth,
  requireMerchantMember,
  requireMerchantOwner,
  upload.single('file'),
  async (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Falta la imagen (JPG, PNG o WebP, hasta 3 MB)' })
      return
    }
    try {
      const previo = await queryOne<{ banner_file_name: string | null }>(
        'SELECT banner_file_name FROM merchants WHERE id = $1',
        [req.merchant!.id],
      )
      const { filename, url } = await guardar(req, req.file.buffer, req.file.mimetype)
      await query('UPDATE merchants SET banner_file_name = $2 WHERE id = $1', [req.merchant!.id, filename])
      // Después del UPDATE, por lo mismo que el logo.
      await borrarSiEsNuestra(previo?.banner_file_name ?? null)
      res.status(201).json({ bannerFileName: filename, url })
    } catch (err) {
      console.error('[MerchantImages] banner:', err)
      res.status(500).json({ error: 'No pudimos guardar el banner' })
    }
  },
)

/** Quitar el banner: la app vuelve a usar una foto de la carta como portada. */
router.delete(
  '/merchant/:merchantId/banner',
  requireAuth,
  requireMerchantMember,
  requireMerchantOwner,
  async (req: Request, res: Response) => {
    try {
      const previo = await queryOne<{ banner_file_name: string | null }>(
        'UPDATE merchants m SET banner_file_name = NULL FROM merchants p WHERE m.id = p.id AND m.id = $1 RETURNING p.banner_file_name',
        [req.merchant!.id],
      )
      await borrarSiEsNuestra(previo?.banner_file_name ?? null)
      res.json({ ok: true })
    } catch (err) {
      console.error('[MerchantImages] quitar banner:', err)
      res.status(500).json({ error: 'No pudimos quitar el banner' })
    }
  },
)

/** La foto de un plato la cambia cualquiera que atienda: es trabajo de carta. */
router.post(
  '/merchant/:merchantId/items/:itemId/photo',
  requireAuth,
  requireMerchantMember,
  upload.single('file'),
  async (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Falta la imagen (JPG, PNG o WebP, hasta 3 MB)' })
      return
    }

    try {
      // Ciclo 83: el producto es del grupo. La foto es de la biblioteca, así
      // que la cambia quien la edita, o el local si el producto es suyo.
      const item = await queryOne<{ photo_url: string | null; owner_merchant_id: string | null }>(
        'SELECT photo_url, owner_merchant_id FROM menu_items WHERE id = $1 AND group_id = $2',
        [req.params.itemId, req.merchant!.groupId],
      )
      if (!item) {
        res.status(404).json({ error: 'Producto no encontrado' })
        return
      }
      if (!puedeEditarBiblioteca(req) && item.owner_merchant_id !== req.merchant!.id) {
        res.status(403).json({ error: 'La foto de un producto del grupo la cambia el grupo', code: 'producto_del_grupo' })
        return
      }

      const { url } = await guardar(req, req.file.buffer, req.file.mimetype)

      await query('UPDATE menu_items SET photo_url = $3 WHERE id = $1 AND group_id = $2', [
        req.params.itemId,
        req.merchant!.groupId,
        url,
      ])

      // Solo se borra lo que subimos nosotros: si antes había un enlace externo
      // no hay archivo que limpiar, y `merchantImageFilenameFromUrl` devuelve
      // null para cualquier cosa que no tenga nuestra forma.
      await borrarSiEsNuestra(merchantImageFilenameFromUrl(item.photo_url))

      res.status(201).json({ photoUrl: url })
    } catch (err) {
      console.error('[MerchantImages] foto de producto:', err)
      res.status(500).json({ error: 'No pudimos guardar la foto' })
    }
  },
)

/**
 * Imagen de una promoción (2026-11-15). El backend ya guardaba `banner_url` y
 * la app ya la mostraba, pero el panel no tenía dónde subirla: solo aceptaba
 * un enlace. Se sube primero y la URL viaja en el POST/PUT de la promo, igual
 * que una promo nueva todavía no tiene id al elegir la imagen.
 *
 * Una imagen subida y nunca guardada en una promo queda en el disco. Es raro
 * (cancelar el formulario) y pesa poco; el barrido de huérfanos no la conoce.
 */
router.post(
  '/merchant/:merchantId/promotions/banner',
  requireAuth,
  requireMerchantMember,
  upload.single('file'),
  async (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Falta la imagen (JPG, PNG o WebP, hasta 3 MB)' })
      return
    }
    try {
      const { url } = await guardar(req, req.file.buffer, req.file.mimetype)
      res.status(201).json({ bannerUrl: url })
    } catch (err) {
      console.error('[MerchantImages] banner de promo:', err)
      res.status(500).json({ error: 'No pudimos guardar la imagen' })
    }
  },
)

export default router
