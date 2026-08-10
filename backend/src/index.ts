import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { createServer } from 'http'
import authRoutes from './routes/auth'
import orderRoutes from './routes/orders'
import bidRoutes from './routes/bids'
import gpsRoutes from './routes/gps'
import offlineRoutes from './routes/offline'
import pushRoutes from './routes/push'
import adminRoutes from './routes/admin'
import adminActionRoutes from './routes/adminActions'
import documentRoutes from './routes/documents'
import attachmentRoutes from './routes/attachments'
import messageRoutes from './routes/messages'
import driverRoutes from './routes/drivers'
import handoffRoutes from './routes/handoff'
import { initTrackingWs } from './ws/tracking'
import { startPresenceSweep } from './services/presence'
import { startBidSweep } from './services/bidSweep'
import { startOrderSweep } from './services/orderSweep'
import { startDocumentSweep } from './services/documentSweep'
import { startAttachmentSweep } from './services/attachmentSweep'

const app = express()
const PORT = Number(process.env.PORT) || 3000

// Detrás de ngrok o de un PaaS, `req.ip` es la del proxy y todos los límites de
// peticiones contarían como si fueran un solo cliente. Con esto Express lee
// `X-Forwarded-For`. Se activa solo cuando se declara, porque confiar en esa
// cabecera sin proxy delante deja que cualquiera se invente su IP y esquive los
// límites escribiéndola a mano.
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1)

// Cabeceras de seguridad: CSP, HSTS, X-Content-Type-Options, sin X-Powered-By.
// Con los valores por defecto: ya no hay estáticos que servir a otro origen.
app.use(helmet())

/**
 * Orígenes permitidos.
 *
 * Sigue siendo `*` por defecto: la app móvil no manda cabecera `Origin` y el
 * token viaja en `Authorization`, no en una cookie, así que un sitio hostil no
 * puede usar la sesión de nadie desde el navegador. Restringirlo es igualmente
 * lo correcto en cuanto haya un frontend web — se hace con `CORS_ORIGINS`,
 * separando por comas.
 */
const corsOrigins = process.env.CORS_ORIGINS?.split(',').map((o) => o.trim())
app.use(cors({ origin: corsOrigins?.length ? corsOrigins : '*' }))

// Tope al cuerpo de la petición. Sin límite, `express.json()` acepta el
// tamaño que le manden y basta con un puñado de peticiones grandes para
// quedarse sin memoria. Ningún endpoint de esta API manda más de unos pocos KB;
// las fotos van por multipart, que tiene su propio límite en multer.
app.use(express.json({ limit: '64kb' }))

// `app.use('/uploads', express.static(...))` se retiró en el ciclo 28.
//
// Servía las fotos de los encargos a cualquiera que tuviera la URL, sin sesión,
// y los nombres eran `receipt_<timestamp>_<6 chars>`: adivinables. Ahora se
// piden por `GET /orders/:id/receipt`, que comprueba que quien pregunta es el
// cliente dueño o el repartidor asignado. No volver a montar esto.

app.use(authRoutes)
app.use(orderRoutes)
app.use(bidRoutes)
app.use(gpsRoutes)
app.use(offlineRoutes)
app.use(pushRoutes)
app.use(adminRoutes)
app.use(adminActionRoutes)
app.use(documentRoutes)
app.use(attachmentRoutes)
app.use(messageRoutes)
app.use(driverRoutes)
app.use(handoffRoutes)

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

const server = createServer(app)
initTrackingWs(server)
// Después de `initTrackingWs`: los barridos avisan por socket a quien apagan.
startPresenceSweep()
startBidSweep()
// Publica los mandados cuya ventana de gracia venció, y con ellos su push.
startOrderSweep()
// Manda a revisión a quien se le venció la licencia o el SOAT (ciclo 39).
startDocumentSweep()
// Borra del disco los adjuntos que `purge-chat` dejó sin fila (ciclo 41).
startAttachmentSweep()

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Mandaditos API] running on http://0.0.0.0:${PORT} + WS`)
})
