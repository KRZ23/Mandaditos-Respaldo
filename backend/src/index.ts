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
import adminFinanceRoutes from './routes/adminFinance'
import documentRoutes from './routes/documents'
import profilePhotoRoutes from './routes/profilePhoto'
import accountDeletionRoutes from './routes/accountDeletion'
import marcaRoutes from './routes/marca'
import pricingRoutes from './routes/pricing'
import appVersionRoutes from './routes/appVersion'
import ajustesRoutes from './routes/ajustes'
import { bloquearCourierApagado } from './services/ajustes'
import { medirPeticiones, servirMetricas, startRespaldoMetricas } from './services/metricas'
import attachmentRoutes from './routes/attachments'
import messageRoutes from './routes/messages'
import chatSafetyRoutes from './routes/chatSafety'
import driverRoutes from './routes/drivers'
import sugerenciaRoutes from './routes/sugerencias'
import sosRoutes from './routes/sos'
import handoffRoutes from './routes/handoff'
import merchantRoutes from './routes/merchants'
import merchantGroupRoutes from './routes/merchantGroups'
import comandasRoutes from './routes/comandas'
import menuRoutes from './routes/menu'
import merchantImageRoutes from './routes/merchantImages'
import merchantOrderRoutes from './routes/merchantOrders'
import claimsRoutes from './routes/claims'
import paymentRoutes from './routes/payments'
import mercadoPagoConnectRoutes from './routes/mercadoPagoConnect'
import pagoManualRoutes from './routes/pagoManual'
import chatComercioRoutes from './routes/chatComercio'
import { startMpTokenSweep } from './services/merchantPaymentAccounts'
import { startRecordatoriosSweep } from './services/recordatorios'
import adminShiftRoutes from './routes/adminShifts'
import driverShiftRoutes from './routes/driverShifts'
import adminMerchantRoutes from './routes/adminMerchants'
import { initTrackingWs } from './ws/tracking'
import { startPresenceSweep } from './services/presence'
import { startBidSweep } from './services/bidSweep'
import { startOrderSweep } from './services/orderSweep'
import { startComandasSweep } from './services/comandas'
import { startDocumentSweep } from './services/documentSweep'
import { startAttachmentSweep } from './services/attachmentSweep'
import { startUploadsBackupSweep } from './services/uploadsBackup'
import { startSanctionSweep } from './services/sanctionSweep'
import { startShiftSweep } from './services/shiftSweep'
import { startUnverifiedSweep } from './services/emailVerification'
import { writeLimiter } from './middleware/rateLimit'

const app = express()
const PORT = Number(process.env.PORT) || 3000

// Detrás de ngrok o de un PaaS, `req.ip` es la del proxy y todos los límites de
// peticiones contarían como si fueran un solo cliente. Con esto Express lee
// `X-Forwarded-For`. Se activa solo cuando se declara, porque confiar en esa
// cabecera sin proxy delante deja que cualquiera se invente su IP y esquive los
// límites escribiéndola a mano.
//
// `true` confía en un salto (ngrok). Un número, en esa cantidad: Railway pone
// dos (su borde agrega su IP al `X-Forwarded-For` y la conexión llega de su
// proxy interno), así que allá va `TRUST_PROXY=2`; con 1, `req.ip` era la del
// borde y el límite de login se compartía entre todos (medido en el ciclo 78).
// Railway descarta el `X-Forwarded-For` que manda el cliente, no se puede falsear.
const trustProxy = process.env.TRUST_PROXY
if (trustProxy === 'true') app.set('trust proxy', 1)
else if (trustProxy && /^\d+$/.test(trustProxy)) app.set('trust proxy', Number(trustProxy))

// Cabeceras de seguridad: CSP, HSTS, X-Content-Type-Options, sin X-Powered-By.
// Con los valores por defecto: ya no hay estáticos que servir a otro origen.
app.use(helmet())

// Métricas para Grafana (APF3, O-02): se mide todo lo que entra, incluido lo que
// rebota en un límite. `/metrics` responde 404 sin `METRICS_TOKEN`.
app.use(medirPeticiones)
app.get('/metrics', (req, res, next) => {
  servirMetricas(req, res).catch(next)
})

/**
 * Orígenes permitidos.
 *
 * `*` por defecto: la app móvil no manda cabecera `Origin` y su token viaja en
 * `Authorization`. El panel web, en cambio, guarda el refresh en una cookie
 * HttpOnly (`services/webSession.ts`), y el navegador solo la manda y la acepta
 * con `credentials` contra un origen EXPLÍCITO — nunca con `*`. Por eso las
 * credenciales se abren solo si `CORS_ORIGINS` está puesto (separado por comas):
 * en producción tiene que incluir el dominio del panel.
 */
// El panel web vive en otro origen: sin exponerlas, el navegador esconde estas
// cabeceras y no puede decirle al usuario cuánto falta tras un 429.
const CABECERAS_DE_LIMITE = ['Retry-After', 'RateLimit-Reset', 'RateLimit-Remaining', 'RateLimit-Limit']
const corsOrigins = process.env.CORS_ORIGINS?.split(',').map((o) => o.trim()).filter(Boolean)
app.use(
  corsOrigins?.length
    ? cors({ origin: corsOrigins, credentials: true, exposedHeaders: CABECERAS_DE_LIMITE })
    : cors({ origin: '*', exposedHeaders: CABECERAS_DE_LIMITE }),
)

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

// Techo global de escrituras (ciclo 43).
//
// `writeLimiter` llevaba escrito desde que se creó y **nunca se montó**: estaba
// exportado y ningún router lo usaba, así que los 120 por minuto que dice su
// documentación no existían en ningún sitio. No busca frenar a una persona
// —para eso están los frenos por acción—, sino que un bucle en la app o una
// cola offline que reintenta mal no tumbe el servidor para todos los demás.
//
// Va antes de las rutas y solo sobre los métodos que escriben: un GET de más no
// hace daño, y meter las lecturas acá dentro convertiría el límite en algo que
// se agota mirando la pantalla.
app.use((req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next()
  return writeLimiter(req, res, next)
})

app.use(authRoutes)
// Handoff va ANTES de orders: `GET /orders/custody` y `POST /orders/:id/release`
// son literales que compiten con `GET /orders/:id` — montarlos después hacía
// que Express capturara "custody" como id y reventara en uuid.
app.use(handoffRoutes)
app.use(orderRoutes)
app.use(bidRoutes)
app.use(gpsRoutes)
app.use(offlineRoutes)
app.use(pushRoutes)
app.use(adminRoutes)
app.use(adminActionRoutes)
// Ciclo 86: cuánto ganó cada quien. Solo lectura.
app.use(adminFinanceRoutes)
app.use(documentRoutes)
app.use(profilePhotoRoutes)
// Ciclo 66: borrado de cuenta (app, página pública y bandeja del panel).
app.use(accountDeletionRoutes)
// Ciclo 87: el logo que muestran los correos.
app.use(marcaRoutes)
// Ciclo 70: precio sugerido por distancia y hora.
app.use(pricingRoutes)
// 2026-11-13: sin sesión. La app pregunta si hay una versión nueva antes de entrar.
app.use(appVersionRoutes)
// 2026-11-30: el interruptor de Courier del panel admin.
app.use(ajustesRoutes)
app.use(attachmentRoutes)
app.use(messageRoutes)
app.use(chatSafetyRoutes)
app.use(driverRoutes)
// Plan 93: sugerencias de traspaso al repartidor más cercano.
app.use(sugerenciaRoutes)
app.use(sosRoutes)
// Courier (ciclo 44). Va al final: sus rutas viven bajo /merchants y
// /merchant/:merchantId, que no compiten con ningún literal de las anteriores.
// Con Courier apagado, nadie empieza un pedido nuevo (catálogo, carta, checkout).
app.use(bloquearCourierApagado)
app.use(merchantRoutes)
app.use(merchantGroupRoutes)
app.use(comandasRoutes)
app.use(menuRoutes)
app.use(merchantImageRoutes)
// Pedidos de comercio: checkout, panel y código de recojo.
app.use(merchantOrderRoutes)
app.use(claimsRoutes)
// Cobro de la comida de Courier con Mercado Pago Split 1:1: cada comercio
// conecta su cuenta y el dinero entra directo a ella.
app.use(paymentRoutes)
app.use(mercadoPagoConnectRoutes)
// Y el modo manual: QR de Yape del propio comercio, que confirma él.
app.use(pagoManualRoutes)
// Plan 100: chat cliente ↔ local.
app.use(chatComercioRoutes)
// Ciclo 60: suscripciones de turnos para repartidores.
app.use('/admin/driver-shifts', adminShiftRoutes)
app.use('/driver/shifts', driverShiftRoutes)
// Ciclo 44: administración de comercios/restaurantes.
app.use('/admin', adminMerchantRoutes)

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
startComandasSweep()
// Manda a revisión a quien se le venció la licencia o el SOAT (ciclo 39).
startDocumentSweep()
// Borra del disco los adjuntos que `purge-chat` dejó sin fila (ciclo 41).
startAttachmentSweep()
// Copia cifrada de los archivos subidos hacia R2 (plan de backups, APF3).
startUploadsBackupSweep()
// RPO medido: la hora del último dump de la base en R2, para Grafana.
startRespaldoMetricas()
// Levanta las suspensiones cumplidas y avisa al equipo de lo que lleva días
// esperando en la bandeja (ciclo 43).
startSanctionSweep()
// Activa turnos PENDING que ya deberían estar activos, y expira los vencidos (ciclo 61).
startShiftSweep()
// Ciclo 76: cuentas que no verificaron su correo en 7 días.
startUnverifiedSweep()
// Renueva los tokens de Mercado Pago de los comercios antes de que venzan.
startMpTokenSweep()
// 2026-11-15: recordatorios de una sola vez y promocionales (plan 99).
startRecordatoriosSweep()

// `LISTEN_HOST=::` escucha también por IPv6: la red privada de Railway lo es en
// los proyectos viejos, y sin eso Prometheus no llega a `/metrics` (APF3, O-02).
const LISTEN_HOST = process.env.LISTEN_HOST || '0.0.0.0'
server.listen(PORT, LISTEN_HOST, () => {
  console.log(`[Mandaditos API] running on ${LISTEN_HOST}:${PORT} + WS`)
})
