import { Router, Request, Response } from 'express'
import multer from 'multer'
import { query, queryOne } from '../db'
import { requireAuth } from '../middleware/auth'
import { assertCanChat, getParticipants, ChatError } from '../services/chat'
import {
  UPLOADS_DIR,
  ATTACHMENT_MAX_BYTES,
  MAX_ATTACHMENTS_PER_ORDER,
  generateAttachmentFilename,
  resolveAttachmentPath,
} from '../config/uploads'

// ============================================================
// MANDADITOS SAC - Adjuntos del chat (ciclo 41)
// ============================================================
// Lo que sube y baja de acá son BYTES OPACOS. El servidor no sabe —ni puede
// saber— si son una foto, un PDF o ruido: el teléfono los cifra con una clave
// de un solo uso, y esa clave viaja dentro de un mensaje de chat normal, o sea
// cifrado. Ver `plan/41`.
//
// Consecuencia directa: **acá no se valida el contenido**. No se puede. Los
// primeros bytes de un blob cifrado son aleatorios por diseño. La comprobación
// por firmas se hace en los extremos —antes de cifrar y después de descifrar—,
// que es lo que el ciclo 41 §3b explica. En los uploads que el servidor SÍ lee
// (recibos, documentos) la validación por magic numbers sigue en su sitio.

const router = Router()

// Memoria y no disco: el archivo se escribe solo si la autorización pasa. Con
// `diskStorage` un no-participante conseguiría dejar bytes en el servidor antes
// de recibir su 403.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: ATTACHMENT_MAX_BYTES, files: 1 },
})

router.post(
  '/orders/:id/attachments',
  requireAuth,
  upload.single('blob'),
  async (req: Request, res: Response) => {
    const orderId = String(req.params.id)
    try {
      // Mismas reglas que mandar un mensaje: participante, con repartidor
      // asignado y con el pedido vivo. Un adjunto es un mensaje con otro
      // envoltorio; permitirlo donde no se puede escribir sería una puerta
      // trasera al chat cerrado.
      await assertCanChat(orderId, req.user!.userId)

      if (!req.file) {
        res.status(400).json({ error: 'Falta el archivo' })
        return
      }

      // Sin tope, el chat de un pedido es almacenamiento gratis e ilimitado.
      const cuantos = await queryOne<{ n: string }>(
        'SELECT count(*)::text AS n FROM order_attachments WHERE order_id = $1',
        [orderId],
      )
      if (Number(cuantos?.n ?? 0) >= MAX_ATTACHMENTS_PER_ORDER) {
        res.status(409).json({
          error: `Ya se enviaron ${MAX_ATTACHMENTS_PER_ORDER} fotos en este mandado`,
          code: 'too_many_attachments',
        })
        return
      }

      const fileName = generateAttachmentFilename()
      const ruta = resolveAttachmentPath(fileName)
      if (!ruta) {
        res.status(500).json({ error: 'Internal server error' })
        return
      }

      const fs = await import('fs/promises')
      await fs.writeFile(ruta, req.file.buffer)

      const fila = await queryOne<{ id: string }>(
        `INSERT INTO order_attachments (order_id, sender_id, file_name, byte_size)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [orderId, req.user!.userId, fileName, req.file.buffer.length],
      )

      res.status(201).json({ id: fila?.id, byteSize: req.file.buffer.length })
    } catch (err) {
      if (err instanceof ChatError) {
        const status = err.code === 'NOT_FOUND' ? 404 : err.code === 'NOT_PARTICIPANT' ? 403 : 409
        res.status(status).json({ error: err.message, code: err.code })
        return
      }
      console.error('[Attachments] upload error:', err)
      res.status(500).json({ error: 'Internal server error' })
    }
  },
)

/**
 * Sirve el blob cifrado.
 *
 * La autorización es la del chat, pero **sin exigir que el pedido siga vivo**:
 * `assertCanChat` rechaza los cerrados, y una foto recibida ayer tiene que
 * poder volver a verse mientras el mandado exista. Por eso se comprueba la
 * participación a mano en vez de reusar esa función entera.
 */
router.get('/attachments/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const adjunto = await queryOne<{ order_id: string; file_name: string }>(
      'SELECT order_id, file_name FROM order_attachments WHERE id = $1',
      [req.params.id],
    )
    if (!adjunto) {
      res.status(404).json({ error: 'No existe' })
      return
    }

    const partes = await getParticipants(adjunto.order_id)
    const yo = req.user!.userId
    if (!partes || (yo !== partes.clientId && yo !== partes.driverId)) {
      res.status(403).json({ error: 'No es tuyo' })
      return
    }

    const ruta = resolveAttachmentPath(adjunto.file_name)
    if (!ruta) {
      res.status(404).json({ error: 'No existe' })
      return
    }

    // `octet-stream` porque es exactamente eso: bytes sin tipo. Decir otra cosa
    // sería inventarse un dato que el servidor no tiene.
    res.setHeader('Content-Type', 'application/octet-stream')
    res.setHeader('Cache-Control', 'private, no-store')
    res.sendFile(ruta, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'No existe' })
    })
  } catch (err) {
    console.error('[Attachments] read error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
