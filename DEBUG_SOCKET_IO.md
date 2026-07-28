# Socket.IO — Diagnóstico de conexión fallida (React Native ↔ Node.js)

## Problema
React Native (Expo SDK 56, RN 0.85.3) Android **no puede conectarse** a un Socket.IO server en la misma red LAN. Error siempre: `"websocket error"`. El servidor **nunca loggea ningún intento de conexión** — ni auth errors, ni connection events. REST API en el mismo puerto funciona perfecto.

## Verificación clave del servidor
El servidor Socket.IO funciona correctamente — probado con curl desde la misma máquina:
```
GET http://127.0.0.1:3001/socket.io/?EIO=4&transport=polling
→ 0{"sid":"0R30rlII8rcRtInnAAAA","upgrades":["websocket"],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}
```
Express 5.2.1 + Socket.IO 4.8.3 funcionan correctamente en el server side.

## Entorno
| Componente | Versión | Notas |
|---|---|---|
| Backend Node.js | tsx watch | `npx tsx src/index.ts` |
| Express | 5.2.1 | NO es Express 4 |
| Socket.IO server | 4.8.3 | engine.io 6.6.9 |
| React Native | 0.85.3 | MUY reciente |
| Expo SDK | 56.0.11 | |
| socket.io-client | 4.8.3 | |
| Dispositivo | Xiaomi Redmi Note 11 Pro (22101316UG) | Android físico |
| IP backend | 192.168.1.8:3000 | LAN |
| UFW | Puerto 3000 abierto TCP | |
| Cleartext | `usesCleartextTraffic="true"` en main + debug manifests | |

## Lo que SÍ funciona
- `POST http://192.168.1.8:3000/orders` → 200 OK (REST funciona)
- `GET http://192.168.1.8:3000/health` → `{"status":"ok"}`
- Socket.IO polling test desde curl en el servidor → funciona

## Lo que NO funciona
- Socket.IO client desde React Native → siempre `"websocket error"`
- Server NO loggea absolutamente nada cuando el phone intenta conectar

---

## Código del Backend

### `backend/src/index.ts`
```typescript
import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import path from 'path'
import { createServer } from 'http'
import authRoutes from './routes/auth'
import orderRoutes from './routes/orders'
import gpsRoutes from './routes/gps'
import offlineRoutes from './routes/offline'
import pushRoutes from './routes/push'
import adminRoutes from './routes/admin'
import { initTrackingWs } from './ws/tracking'

const app = express()
const PORT = Number(process.env.PORT) || 3000

app.use(cors({ origin: '*' }))
app.use(express.json())
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')))

app.use(authRoutes)
app.use(orderRoutes)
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
```

### `backend/src/ws/tracking.ts`
```typescript
import { Server as HttpServer } from 'http'
import { Server } from 'socket.io'
import jwt from 'jsonwebtoken'
import type { ServerToClientEvents, ClientToServerEvents } from './events'

const JWT_SECRET = process.env.JWT_SECRET || 'mandaditos-dev-secret'

interface SocketData {
  userId: string
  role: string
}

export function initTrackingWs(server: HttpServer) {
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(server, {
    cors: { origin: '*', methods: ['GET', 'POST'] },
    pingInterval: 25000,
    pingTimeout: 10000,
  })

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.query?.token
    if (!token || typeof token !== 'string') {
      return next(new Error('Authentication required'))
    }
    try {
      const payload = jwt.verify(token, JWT_SECRET) as { userId: string; role: string }
      socket.data.userId = payload.userId
      socket.data.role = payload.role
      next()
    } catch {
      next(new Error('Invalid token'))
    }
  })

  io.on('connection', (socket) => {
    const { userId, role } = socket.data as SocketData
    console.log(`[WS] Connected: ${userId} (${role})`)

    socket.on('driver:gps', (data) => {
      const { latitude, longitude, orderId } = data
      if (typeof latitude !== 'number' || typeof longitude !== 'number') return
      const payload = {
        driverId: userId,
        latitude,
        longitude,
        orderId: orderId ?? null,
        timestamp: new Date().toISOString(),
      }
      if (orderId) {
        io.to(`order:${orderId}`).emit('driver:location', payload)
      } else {
        socket.broadcast.emit('driver:location', payload)
      }
    })

    socket.on('client:subscribe', (data) => {
      const { orderId } = data
      if (typeof orderId !== 'string') return
      socket.join(`order:${orderId}`)
      console.log(`[WS] ${userId} joined room order:${orderId}`)
    })

    socket.on('driver:status', (data) => {
      const { orderId, status } = data
      if (!orderId || !status) return
      io.to(`order:${orderId}`).emit('order:status', {
        orderId,
        status,
        timestamp: new Date().toISOString(),
      })
    })

    socket.on('disconnect', (reason) => {
      console.log(`[WS] Disconnected: ${userId} (${reason})`)
    })
  })

  console.log('[WS] Socket.IO tracking ready')
}
```

### `backend/src/ws/events.ts` (tipos compartidos)
```typescript
export interface ServerToClientEvents {
  'driver:location': (data: DriverLocationEvent) => void
  'order:status': (data: OrderStatusEvent) => void
  'error': (data: { message: string }) => void
}
export interface ClientToServerEvents {
  'driver:gps': (data: DriverGpsPayload) => void
  'client:subscribe': (data: SubscribePayload) => void
  'driver:status': (data: DriverStatusPayload) => void
}
export interface DriverLocationEvent { driverId: string; latitude: number; longitude: number; orderId: string | null; timestamp: string }
export interface OrderStatusEvent { orderId: string; status: string; timestamp: string }
export interface DriverGpsPayload { latitude: number; longitude: number; orderId?: string }
export interface SubscribePayload { orderId: string }
export interface DriverStatusPayload { orderId: string; status: string }
```

### `backend/package.json`
```json
{
  "dependencies": {
    "cors": "^2.8.5",
    "dotenv": "^17.4.2",
    "express": "^5.1.0",
    "jsonwebtoken": "^9.0.0",
    "multer": "^2.2.0",
    "pg": "^8.14.0",
    "socket.io": "^4.8.3",
    "zod": "^3.24.0"
  }
}
```

---

## Código del Mobile

### `mobile/src/ws/trackingSocket.ts` (singleton)
```typescript
import { io, Socket } from 'socket.io-client'
import type { ServerToClientEvents, ClientToServerEvents } from './types'
import { useAuthStore } from '../store/authStore'
import { API_BASE_URL } from '../services'

type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>

let socket: TypedSocket | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | undefined

export function getTrackingSocket(): TypedSocket {
  if (socket && socket.connected) return socket
  if (socket) return socket

  const token = useAuthStore.getState().token

  socket = io(API_BASE_URL, {
    auth: { token: token || '' },
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
    timeout: 20000,
    transports: ['polling', 'websocket'],
  })

  socket.on('connect', () => {
    console.log('[SocketIO] Connected:', socket?.id)
  })

  socket.on('disconnect', (reason) => {
    console.log('[SocketIO] Disconnected:', reason)
  })

  socket.on('connect_error', (err) => {
    console.error('[SocketIO] Connection error:', err.message)
  })

  return socket
}

export function disconnectTrackingSocket(): void {
  if (socket) {
    socket.disconnect()
    socket = null
  }
  clearTimeout(reconnectTimer)
}

export function updateSocketToken(): void {
  const token = useAuthStore.getState().token
  if (socket) {
    socket.auth = { token: token || '' }
    socket.disconnect()
    socket.connect()
  }
}
```

### `mobile/src/services/index.ts`
```typescript
import { ApiService } from './api'
import { AuthService } from './authService'
import { OrderService } from './orderService'
import { GpsService } from './gpsService'
import { mapsService } from './maps'

export const API_BASE_URL = __DEV__ ? 'http://192.168.1.8:3000' : 'https://api.mandaditos.pe'

export const apiService = new ApiService({ baseURL: API_BASE_URL })
export const authService = new AuthService(apiService)
export const orderService = new OrderService(apiService)
export const gpsService = new GpsService(apiService)
export { mapsService }
export type { IMapsService, RouteInfo, AddressResult } from './maps'
```

### `mobile/src/hooks/useTrackingSocket.ts`
```typescript
import { useEffect, useCallback, useState, useRef } from 'react'
import { getTrackingSocket } from '../ws/trackingSocket'
import type { Socket } from 'socket.io-client'
import type { ServerToClientEvents, ClientToServerEvents, DriverLocationEvent, OrderStatusEvent } from '../ws/types'

type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>

interface UseTrackingSocketOptions {
  orderId?: string
  onDriverLocation?: (latitude: number, longitude: number) => void
  onOrderStatus?: (status: string) => void
  enabled?: boolean
}

export function useTrackingSocket({
  orderId,
  onDriverLocation,
  onOrderStatus,
  enabled = true,
}: UseTrackingSocketOptions = {}) {
  const [isConnected, setIsConnected] = useState(false)
  const socketRef = useRef<TypedSocket | null>(null)
  const callbacksRef = useRef({ onDriverLocation, onOrderStatus })
  callbacksRef.current = { onDriverLocation, onOrderStatus }

  useEffect(() => {
    if (!enabled) return
    const socket = getTrackingSocket()
    socketRef.current = socket
    setIsConnected(socket.connected)

    const handleConnect = () => {
      setIsConnected(true)
      if (orderId) socket.emit('client:subscribe', { orderId })
    }
    const handleDisconnect = () => setIsConnected(false)
    const handleDriverLocation = (data: DriverLocationEvent) => {
      callbacksRef.current.onDriverLocation?.(data.latitude, data.longitude)
    }
    const handleOrderStatus = (data: OrderStatusEvent) => {
      callbacksRef.current.onOrderStatus?.(data.status)
    }

    socket.on('connect', handleConnect)
    socket.on('disconnect', handleDisconnect)
    socket.on('driver:location', handleDriverLocation)
    socket.on('order:status', handleOrderStatus)

    if (orderId && socket.connected) socket.emit('client:subscribe', { orderId })

    return () => {
      socket.off('connect', handleConnect)
      socket.off('disconnect', handleDisconnect)
      socket.off('driver:location', handleDriverLocation)
      socket.off('order:status', handleOrderStatus)
    }
  }, [orderId, enabled])

  const emit = useCallback((event: string, payload: Record<string, unknown>) => {
    socketRef.current?.emit(event as any, payload as any)
  }, [])

  const reportLocation = useCallback((latitude: number, longitude: number) => {
    socketRef.current?.emit('driver:gps', { latitude, longitude, orderId })
  }, [orderId])

  const reportStatus = useCallback((status: string) => {
    if (orderId) socketRef.current?.emit('driver:status', { orderId, status })
  }, [orderId])

  return { isConnected, emit, reportLocation, reportStatus }
}
```

### `mobile/src/ws/types.ts`
```typescript
export interface ServerToClientEvents {
  'driver:location': (data: DriverLocationEvent) => void
  'order:status': (data: OrderStatusEvent) => void
  'error': (data: { message: string }) => void
}
export interface ClientToServerEvents {
  'driver:gps': (data: DriverGpsPayload) => void
  'client:subscribe': (data: SubscribePayload) => void
  'driver:status': (data: DriverStatusPayload) => void
}
export interface DriverLocationEvent { driverId: string; latitude: number; longitude: number; orderId: string | null; timestamp: string }
export interface OrderStatusEvent { orderId: string; status: string; timestamp: string }
export interface DriverGpsPayload { latitude: number; longitude: number; orderId?: string }
export interface SubscribePayload { orderId: string }
export interface DriverStatusPayload { orderId: string; status: string }
```

### `mobile/src/store/authStore.ts`
JWT token stored in Zustand store, persisted to AsyncStorage. Retrieved via `useAuthStore.getState().token`.

### `mobile/src/hooks/useClientTracking.ts`
Consumer of `useTrackingSocket` with orderId + onDriverLocation callback.

### `mobile/src/screens/driver/ActiveDeliveryScreen.tsx`
Consumer: `useTrackingSocket({ orderId: order?.id, enabled: gpsActive })`

### `mobile/package.json`
```json
{
  "dependencies": {
    "expo": "~56.0.11",
    "react": "19.2.3",
    "react-native": "0.85.3",
    "socket.io-client": "^4.8.3",
    "zustand": "^5.0.14"
  }
}
```

---

## Android Config

### `mobile/android/app/src/main/AndroidManifest.xml`
```xml
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">
  <uses-permission android:name="android.permission.INTERNET"/>
  <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" tools:replace="android:maxSdkVersion"/>
  <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW"/>
  <uses-permission android:name="android.permission.VIBRATE"/>
  <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="32" tools:replace="android:maxSdkVersion"/>
  <queries>
    <intent><action android:name="android.intent.action.VIEW"/><category android:name="android.intent.category.BROWSABLE"/><data android:scheme="https"/></intent>
  </queries>
  <application
      android:name=".MainApplication"
      android:label="@string/app_name"
      android:icon="@mipmap/ic_launcher"
      android:roundIcon="@mipmap/ic_launcher_round"
      android:allowBackup="true"
      android:theme="@style/AppTheme"
      android:supportsRtl="true"
      android:enableOnBackInvokedCallback="false"
      android:usesCleartextTraffic="true">
    <!-- ... Firebase, Expo, Activity entries ... -->
    <activity android:name=".MainActivity" android:launchMode="singleTask" android:exported="true" android:screenOrientation="portrait">
      <intent-filter>
        <action android:name="android.intent.action.MAIN"/>
        <category android:name="android.intent.category.LAUNCHER"/>
      </intent-filter>
      <intent-filter>
        <action android:name="android.intent.action.VIEW"/>
        <category android:name="android.intent.category.DEFAULT"/>
        <category android:name="android.intent.category.BROWSABLE"/>
        <data android:scheme="exp+mandaditos"/>
      </intent-filter>
    </activity>
  </application>
</manifest>
```

### `mobile/android/app/src/debug/AndroidManifest.xml`
```xml
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">
  <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW"/>
  <application android:usesCleartextTraffic="true" tools:targetApi="28" tools:ignore="GoogleAppIndexingWarning" tools:replace="android:usesCleartextTraffic" />
</manifest>
```

---

## Intentos realizados
1. ❌ `path: '/tracking'` custom → eliminado, usa default `/socket.io`
2. ❌ `transports: ['websocket', 'polling']` → cambiado a `['polling', 'websocket']`
3. ❌ Timeout 10s → 20s
4. ❌ UFW `allow 3000/tcp` confirmado
5. ❌ `usesCleartextTraffic="true"` en main + debug manifests
6. ❌ REST API funciona perfecto en el mismo IP:port
7. ❌ Server Socket.IO probado con curl → funciona correctamente
8. ❌ Server restart confirmado — logs OK, pero nunca recibe conexiones del phone

## Observaciones clave
- REST funciona → conectividad TCP/IP confirmada
- Socket.IO no funciona → los requests HTTP (polling o WebSocket) nunca llegan al handler de Socket.IO
- El error siempre es `"websocket error"` — error genérico de transport de socket.io-client
- **Server loggea CERO intentos de conexión** — ni auth errors, ni nada → los requests se pierden en algún lado
- React Native 0.85 es **muy reciente** — posibles breaking changes en networking interno
- socket.io-client usa `XMLHttpRequest` o `fetch` internamente para polling — ¿RN 0.85 rompió algo?

## Preguntas para diagnóstico
1. ¿Hay incompatibilidad conocida entre React Native 0.85+ y socket.io-client 4.x?
2. ¿Podría el `tools:replace="android:usesCleartextTraffic"` en el debug manifest causar conflicto con el main?
3. ¿Hay algún issue conocido con Expo SDK 56 + socket.io-client donde las requests HTTP normales (fetch) funcionan pero XMLHttpRequest (usado por engine.io-client) no?
4. ¿Deberíamos agregar un `network_security_config.xml` para Android?
5. ¿Deberíamos agregar logging verbose (engine.io debug) para ver si la request polling sale del device?
6. ¿Podría ser un problema de `autoConnect: true` en el singleton — race condition con la capa de red de React Native?
7. ¿Deberíamos probar con `fetch` transport en vez de `XMLHttpRequest`?
8. ¿Podría `react-native@0.85.3` tener un bug con networking de WebSocket/polling?
