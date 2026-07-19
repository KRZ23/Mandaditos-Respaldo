import express from 'express'
import cors from 'cors'
import authRoutes from './routes/auth'
import orderRoutes from './routes/orders'
import paymentRoutes from './routes/payments'
import gpsRoutes from './routes/gps'
import offlineRoutes from './routes/offline'

const app = express()
const PORT = Number(process.env.PORT) || 3000

app.use(cors({ origin: '*' }))
app.use(express.json())

app.use(authRoutes)
app.use(orderRoutes)
app.use(paymentRoutes)
app.use(gpsRoutes)
app.use(offlineRoutes)

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[Mandaditos API] running on http://0.0.0.0:${PORT}`)
})
