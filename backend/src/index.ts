import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import path from 'path'
import { createServer } from 'http'
import authRoutes from './routes/auth'
import orderRoutes from './routes/orders'
import paymentRoutes, { webhookRouter } from './routes/payments'
import gpsRoutes from './routes/gps'
import offlineRoutes from './routes/offline'
import pushRoutes from './routes/push'
import adminRoutes from './routes/admin'
import { initTrackingWs } from './ws/tracking'

const app = express()
const PORT = Number(process.env.PORT) || 3000

app.use(cors({ origin: '*' }))

// Webhook route MUST come before express.json() to receive raw body
app.use(webhookRouter)

app.use(express.json())
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')))

app.use(authRoutes)
app.use(orderRoutes)
app.use(paymentRoutes)
app.use(gpsRoutes)
app.use(offlineRoutes)
app.use(pushRoutes)
app.use(adminRoutes)

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

const server = createServer(app)
initTrackingWs(server)

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Mandaditos API] running on http://0.0.0.0:${PORT} + WS`)
})
