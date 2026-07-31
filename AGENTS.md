# Mandaditos — Contexto del Proyecto

## Stack Tecnológico (Actual)

| Componente | Tecnología | Estado |
|---|---|---|
| Frontend móvil | React Native + Expo SDK 56 + TypeScript 6 + React 19 | ✅ Implementado |
| Navegación | @react-navigation/native-stack + bottom-tabs | ✅ Implementado |
| Estado | Zustand v5 | ✅ Implementado |
| UI/Design | Claymorphism (NunitoSans, warm cream palette) | ✅ Implementado |
| Hoja inferior | @gorhom/bottom-sheet v5 + gesture-handler + Reanimated 4 | ✅ Implementado (requiere dev-client) |
| **Backend** | **Express 5 + TypeScript (NO NestJS)** | ✅ Implementado |
| **DB principal** | **PostgreSQL 18.4 local** | ✅ Creada con tablas + seed + DW |
| **Real-time** | **Socket.IO** (rooms, auth, backoff reconnect) | ✅ Implementado |
| **Offline queue** | **QueueManager** (FIFO, AsyncStorage, retry backoff) | ✅ Implementado |
| **Pagos** | Stripe Checkout via Supabase Edge Functions + WebView | ✅ Implementado |
| **Upload fotos** | Multer (multipart, max 5MB) | ✅ Implementado |
| Mapas | MapLibre GL Native + OpenFreeMap (tiles), Nominatim (geocoding), OSRM (rutas) | ✅ Implementado (requiere dev-client) |
| Fuentes | @expo-google-fonts/nunito-sans | ✅ Cargadas |
| Conectividad | @react-native-community/netinfo | ✅ Implementado |
| Despliegue | Local (pendiente producción) | ❌ Pendiente |

---

## Estructura del Proyecto

```
Mandaditos-SAC/
├── AGENTS.md                    # Este archivo
├── plan/                        # Plan de implementación
│   └── _index.md
├── informe.tex/pdf              # Documento académico
├── casos_de_uso.mmd             # Diagramas Mermaid
├── modelo_er.mmd
├── diagrama_despliegue.mmd
├── flujo_financiamiento.mmd
├── backend/                     # Backend Express + TypeScript
│   ├── src/
│   │   ├── index.ts             # Entry point (puerto 3000 + Socket.IO)
│   │   ├── db.ts                # Conexión PostgreSQL (Pool)
│   │   ├── middleware/
│   │   │   └── auth.ts          # JWT + role-based auth
│   │   ├── routes/
│   │   │   ├── auth.ts          # login, register, me
│   │   │   ├── orders.ts        # CRUD + delivery-status + accept + receipt upload
│   │   │   ├── gps.ts           # online status, track location
│   │   │   ├── offline.ts       # sync offline events
│   │   │   ├── push.ts          # Push notifications (FCM)
│   │   │   └── admin.ts         # Admin routes
│   │   ├── ws/
│   │   │   ├── events.ts        # Tipos compartidos Socket.IO
│   │   │   └── tracking.ts      # Socket.IO server (rooms, auth middleware)
│   │   ├── schema/              # SQL scripts (OLTP + DW)
│   │   └── types/
│   │       └── db.ts            # Tipos TypeScript para DB
│   ├── uploads/                 # Receipt photos (multer)
│   ├── .env / .env.example
│   ├── package.json
│   └── tsconfig.json
├── mobile/                      # Frontend React Native (Expo)
│   ├── App.tsx                  # Entry: ErrorBoundary + PaymentProvider + Font loading
│   ├── src/
│   │   ├── screens/
│   │   │   ├── auth/            # LoginScreen, RegisterScreen
│   │   │   ├── client/          # HomeScreen (mapa/pedir), MyErrandsScreen, TrackingScreen, ProfileScreen
│   │   │   ├── driver/          # HomeScreen, ActiveDeliveryScreen, EarningsScreen, ProfileScreen
│   │   │   ├── PaymentScreen.tsx # WebView Stripe Checkout
│   │   │   └── SplashScreen.tsx
│   │   ├── components/
│   │   │   ├── MapViewSafe.tsx        # Primitivas MapLibre + MAPS_ENABLED + PIURA_CENTER
│   │   │   ├── CenterPinMap.tsx       # Mapa full-screen con pin fijo al centro (elegir punto)
│   │   │   ├── DeliveryMap.tsx        # Mapa de seguimiento (cliente + repartidor)
│   │   │   ├── AutocompleteInput.tsx  # Búsqueda de direcciones (Nominatim, debounce)
│   │   │   ├── ErrandDetailsSheet.tsx # Descripción + presupuesto + crear pedido + pago
│   │   │   ├── ErrorBoundary.tsx
│   │   │   ├── OrderStatusBadge.tsx
│   │   │   ├── OrderCard.tsx
│   │   │   ├── OnlineToggle.tsx
│   │   │   ├── OfflineBanner.tsx
│   │   │   ├── OfflineQueueBanner.tsx
│   │   │   ├── EmptyState.tsx
│   │   │   ├── DeliveryStepIndicator.tsx
│   │   │   ├── DriverInfoCard.tsx
│   │   │   ├── EarningsSummary.tsx
│   │   │   └── ReceiptCapture.tsx
│   │   ├── store/
│   │   │   ├── authStore.ts        # JWT persistido en AsyncStorage
│   │   │   ├── orderStore.ts       # CRUD de órdenes + uploadReceipt
│   │   │   └── errandDraftStore.ts # Borrador del mandado (paso + direcciones + coords)
│   │   ├── services/
│   │   │   ├── api.ts           # ApiService + QueueManager integration
│   │   │   ├── index.ts         # exports
│   │   │   ├── authService.ts   # login, register, me
│   │   │   ├── orderService.ts  # CRUD + uploadReceipt (FormData)
│   │   │   └── gpsService.ts    # GPS API service
│   │   ├── hooks/
│   │   │   ├── useTrackingSocket.ts   # Socket.IO hook (reemplaza useTrackingWs)
│   │   │   ├── useOfflineQueue.ts     # Hook conectividad + sync FIFO
│   │   │   ├── useDriverGps.ts
│   │   │   ├── useDeviceLocation.ts   # Ubicación del cliente (one-shot + refresh)
│   │   │   ├── useReverseGeocode.ts   # Punto del mapa → dirección (debounce + filtro 15 m)
│   │   │   ├── useRoutePreview.ts     # Trazado OSRM compra → entrega
│   │   │   ├── useOfflineSync.ts
│   │   │   ├── useNetworkStatus.ts
│   │   │   └── useNotifications.ts
│   │   ├── ws/
│   │   │   ├── types.ts         # Tipos Socket.IO + Queue
│   │   │   └── trackingSocket.ts # Singleton Socket.IO client
│   │   ├── queue/
│   │   │   ├── types.ts         # Config de cola
│   │   │   ├── QueueManager.ts  # Core FIFO queue (REST + Socket)
│   │   │   └── syncProcessor.ts # Processor on reconnect
│   │   ├── context/
│   │   │   └── PaymentContext.tsx # Estado de pago + Edge Function invoke
│   │   ├── theme/
│   │   │   ├── colors.ts        # Claymorphism palette
│   │   │   └── claymorphism.ts  # Shared styles (shadows, typography, radius)
│   │   ├── config/
│   │   │   └── supabase.ts      # Cliente Supabase (Edge Functions + DB)
│   │   ├── utils/
│   │   │   └── index.ts
│   │   └── navigation/
│   │       ├── RootNavigator.tsx
│   │       ├── AuthStack.tsx
│   │       ├── ClientTabs.tsx
│   │       └── DriverTabs.tsx
│   └── app.json
├── supabase/                    # Supabase Edge Functions (pagos)
│   └── functions/
│       ├── stripe-checkout/     # Crea Checkout Session con monto real desde DB
│       │   └── index.ts
│       └── stripe-webhook/      # Webhook handler: checkout.session.completed → payment_status
│           └── index.ts
└── img/                         # Wireframes
```

---

## Base de Datos

### Conexión
- **Motor:** PostgreSQL 18.4 local
- **Database:** `mandaditos`
- **Usuario:** `postgres` (sin contraseña)
- **Pool config:** `{ host: 'localhost', port: 5432, database: 'mandaditos', user: 'postgres' }`

### Tablas OLTP (6)

```sql
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    first_name VARCHAR(100) NOT NULL,
    last_name VARCHAR(100) NOT NULL,
    phone VARCHAR(20),
    role VARCHAR(20) NOT NULL CHECK (role IN ('CLIENT','DRIVER','PLATFORM_ADMIN')),
    created_at TIMESTAMP DEFAULT now()
);

CREATE TABLE orders (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    client_id UUID NOT NULL REFERENCES users(id),
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING_ASSIGNMENT',
    item_description TEXT,
    pickup_address TEXT,
    pickup_lat DECIMAL(10,7),
    pickup_lng DECIMAL(10,7),
    delivery_address TEXT,
    delivery_lat DECIMAL(10,7),
    delivery_lng DECIMAL(10,7),
    estimated_budget DECIMAL(10,2),
    actual_product_cost DECIMAL(10,2),
    receipt_image_url TEXT,
    delivery_fee DECIMAL(10,2),
    created_at TIMESTAMP DEFAULT now()
);

CREATE TABLE payments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES orders(id),
    stripe_payment_intent_id VARCHAR(255),
    status VARCHAR(20) NOT NULL DEFAULT 'AUTHORIZED',
    total_amount DECIMAL(10,2),
    platform_commission DECIMAL(10,2),
    driver_earnings DECIMAL(10,2),
    created_at TIMESTAMP DEFAULT now(),
    captured_at TIMESTAMP
);

CREATE TABLE deliveries (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES orders(id),
    driver_id UUID NOT NULL REFERENCES users(id),
    status VARCHAR(20) NOT NULL DEFAULT 'ASSIGNED',
    assigned_at TIMESTAMP DEFAULT now(),
    picked_up_at TIMESTAMP,
    delivered_at TIMESTAMP
);

CREATE TABLE driver_gps_track (
    driver_id UUID PRIMARY KEY REFERENCES users(id),
    is_online BOOLEAN DEFAULT false,
    last_lat DECIMAL(10,7),
    last_lng DECIMAL(10,7),
    updated_at TIMESTAMP DEFAULT now()
);

CREATE TABLE driver_gps_history (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    driver_id UUID NOT NULL REFERENCES users(id),
    latitude DECIMAL(10,7),
    longitude DECIMAL(10,7),
    recorded_at TIMESTAMP DEFAULT now()
);
```

### Seed Data (3 usuarios demo)

| Email | Rol | Password |
|---|---|---|
| cliente@mandaditos.pe | CLIENT | password123 |
| driver@mandaditos.pe | DRIVER | password123 |
| admin@mandaditos.pe | PLATFORM_ADMIN | password123 |

La orden demo: cliente=María García, pickup="Mercado Central, Av. Principal 123", delivery="Calle Los Olivos 456, Piura", presupuesto=45, delivery_fee=5, estado=ASSIGNED, driver=Carlos López.

---

## API REST (Backend Express — puerto 3000)

### Auth
| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | /auth/login | No | Login, retorna JWT + user |
| POST | /auth/register | No | Registro, retorna JWT + user |
| GET | /auth/me | JWT | Perfil del usuario autenticado |

### Orders
| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | /orders | JWT | Órdenes del cliente autenticado |
| GET | /orders/available | JWT (opcional) | Órdenes PENDING_ASSIGNMENT |
| GET | /orders/:id | JWT | Detalle de orden |
| POST | /orders | JWT | Crear orden (cliente) |
| POST | /orders/:id/accept | JWT (DRIVER) | Aceptar orden |
| PUT | /orders/:id/delivery-status | JWT (DRIVER) | ARRIVED_TO_STORE / IN_TRANSIT / DELIVERED |
| PUT | /orders/:id/status | JWT | COMPLETED_CONFIRMED / CANCELLED |
| POST | /orders/:id/driver-location | JWT (DRIVER) | Reportar ubicación GPS |
| POST | /orders/:id/receipt | JWT (DRIVER) | Subir foto del ticket (multipart/form-data) |

### Payments (Supabase Edge Functions — fuera del backend)
| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | /functions/v1/stripe-checkout | Anon Key | Crea Checkout Session (monto real desde DB) |
| POST | /functions/v1/stripe-webhook | Webhook signature | Webhook handler: checkout.session.completed → payment_status |

### GPS
| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | /gps/online | JWT (DRIVER) | Marcar online + ubicación |
| GET | /gps/drivers | No | Listar conductores online |

### Offline
| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | /offline/sync | JWT | Sincronizar eventos offline |

---

## Socket.IO — Tracking en Tiempo Real

### Conexión
- **Endpoint:** `ws://localhost:3000/tracking` (dev)
- **Auth:** `socket.handshake.auth.token` (JWT)
- **Rooms:** `order:{orderId}` (clientes se unen al suscribirse)

### Eventos Server → Client
| Evento | Payload | Para |
|---|---|---|
| `driver:location` | `{ driverId, latitude, longitude, orderId, timestamp }` | Room `order:{id}` |
| `order:status` | `{ orderId, status, timestamp }` | Room `order:{id}` |
| `error` | `{ message }` | Emisor |

### Eventos Client → Server
| Evento | Payload | Desde |
|---|---|---|
| `driver:gps` | `{ latitude, longitude, orderId? }` | Driver |
| `client:subscribe` | `{ orderId }` | Cliente |
| `driver:status` | `{ orderId, status }` | Driver |

### Configuración
- `pingInterval: 25000`, `pingTimeout: 10000`
- Reconnection: backoff exponencial 1s → 10s, intentos infinitos
- Transports: `['websocket', 'polling']`

---

## Cola Offline (QueueManager)

### Arquitectura
```
Mobile App
  ├─→ Socket.IO ──→ Tracking (GPS, status)
  │     └── Desconectado? → Cola en memoria
  ├─→ API REST ──→ CRUD (create, accept, status)
  │     └── Sin conexión? → Cola en AsyncStorage
  └─→ QueueManager
        ├── Detecta conectividad (NetInfo + Socket.IO state)
        ├── Al reconectar → procesa FIFO
        └── Retry con backoff exponencial
```

### Operaciones encolables
| Operación | Encolar | Razón |
|---|---|---|
| `POST /orders` | ✅ | Crear orden crítico |
| `POST /orders/:id/accept` | ✅ | Aceptar orden crítico |
| `PUT /orders/:id/delivery-status` | ✅ | Status update crítico |
| `PUT /orders/:id/status` | ✅ | Confirmar/cancelar crítico |
| `POST /gps/online` | ✅ | Toggle online importante |
| `GET /orders` | ❌ | Lecturas se refrescan al reconectar |
| `POST /payments/*` | ❌ | Pagos se manejan via Supabase Edge Functions, no encolables |
| `POST /orders/:id/driver-location` | ❌ | GPS alta frecuencia, solo último importa |

### Configuración
- **Max retries:** 3
- **TTL:** 5 minutos (requests viejos se descartan)
- **Backoff:** 1s → 2s → 4s → 8s (exponencial)
- **Storage:** AsyncStorage para REST, memoria para Socket.IO
- **Deduplicación GPS:** Solo último evento de ubicación se envía

---

## Flujo de Estados de Orden

```
PENDING_ASSIGNMENT → ASSIGNED → ARRIVED_TO_STORE → IN_TRANSIT → DELIVERED → COMPLETED_CONFIRMED
                                                                       ↘ CANCELLED
```

- **PENDING_ASSIGNMENT:** Cliente creó, esperando driver
- **ASSIGNED:** Driver aceptó
- **ARRIVED_TO_STORE:** Driver llegó a la tienda (marca picked_up_at)
- **PURCHASING:** Orden pasa a este estado automáticamente (no se envía directo)
- **IN_TRANSIT:** Driver va hacia el cliente
- **DELIVERED:** Driver entregó (marca delivered_at)
- **COMPLETED_CONFIRMED:** Cliente confirma → payment se CAPTURA
- **CANCELLED:** Cualquier parte cancela → payment se REFUNDE

---

## Base de Datos — Modelo Estrella (Data Warehouse)

### Arquitectura

```
                    ┌─────────────┐
                    │ dim_tiempo  │
                    └──────┬──────┘
                           │
┌─────────────┐    ┌───────┴───────┐    ┌─────────────────┐
│dim_usuarios ├────┤ fact_pedidos  ├────┤dim_estados_pedido│
└─────────────┘    └───────┬───────┘    └─────────────────┘
                           │
                    ┌──────┴──────┐
                    │dim_ubicaciones│
                    └─────────────┘
```

### Dimensiones
| Dimensión | Descripción |
|---|---|
| `dim_usuarios` | Usuarios del sistema |
| `dim_tiempo` | Calendario para análisis |
| `dim_ubicaciones` | Ubicaciones normalizadas |
| `dim_estados_pedido` | Estados de órdenes |
| `dim_estados_pago` | Estados de pagos |

### Tabla de Hechos
| Tabla | Métricas |
|---|---|
| `fact_pedidos` | presupuesto_estimado, costo_real_producto, tarifa_delivery, monto_total, comision_plataforma, ganancia_conductor |

### Scripts SQL (`backend/src/schema/`)
| Archivo | Contenido |
|---|---|
| `00_oltp_base.sql` | Tablas OLTP + seed |
| `01_dimensiones.sql` | Dimensiones |
| `02_tabla_hechos.sql` | Tabla de hechos |
| `03_triggers.sql` | Triggers sync OLTP → DW |
| `04_vistas_reportes.sql` | Vistas de reportes |
| `05_migracion_datos.sql` | Migración datos existentes |

---

## Frontend — UI (Claymorphism)

### Paleta de colores
| Token | Valor | Uso |
|---|---|---|
| `background` | `#FFF5F0` | Fondo warm cream |
| `surface` | `#FFFFFF` | Tarjetas, cards |
| `textPrimary` | `#2D1B4E` | Texto principal (deep purple) |
| `textSecondary` | `#6B5B7B` | Texto secundario |
| `primary` | `#FF6B40` | CTA coral |
| `primaryDark` | `#E85A30` | CTA pressed |
| `success` | `#00BFA6` | Teal positivo |
| `warning` | `#FFB020` | Ámbar |
| `error` | `#FF4757` | Error |
| `border` | `#F0E6F6` | Borde suave lavanda |

### Tipografía (NunitoSans)
| Nivel | Font | Size | Weight |
|---|---|---|---|
| display | NunitoSans_800ExtraBold | 32px | 800 |
| headline | NunitoSans_700Bold | 24px | 700 |
| title | NunitoSans_700Bold | 20px | 700 |
| body | NunitoSans_400Regular | 16px | 400 |
| bodyBold | NunitoSans_700Bold | 16px | 700 |
| caption | NunitoSans_400Regular | 14px | 400 |
| small | NunitoSans_500Medium | 12px | 500 |
| metric | NunitoSans_800ExtraBold | 28px | 800 |

### Componentes
- **Cards:** White bg, borderRadius 20, soft shadow (`rgba(45,27,78,0.08)`), NO borderWidth
- **Buttons:** Coral bg, borderRadius 20, tinted shadow (`rgba(255,107,64,0.20)`)
- **Inputs:** White bg, borderRadius 16, borderWidth 1, borderColor `#F0E6F6`
- **Headers:** Rounded bottom corners (24px), soft shadow
- **Tab Bar:** Shadow-based, no border

---

## Frontend — Stores

### authStore
- `user: User | null`, `token: string | null`, `isLoading: boolean`
- `login(email, password)` → llama API, persiste token en AsyncStorage
- `register(data)` → llama API, persiste token
- `logout()` → limpia token de AsyncStorage y memoria
- `restoreSession()` → lee token de AsyncStorage, verifica con /auth/me

### orderStore
- `orders: Order[]`, `activeOrder: Order | null`, `isLoading: boolean`
- `fetchOrders()` → GET /orders
- `createOrder(data)` → POST /orders (cliente)
- `acceptOrder(orderId)` → POST /orders/:id/accept (driver)
- `updateDeliveryStatus(orderId, status)` → PUT /orders/:id/delivery-status (driver)
- `updateOrderStatus(orderId, status)` → PUT /orders/:id/status (confirmar/cancelar)
- `uploadReceipt(orderId, imageUri, cost?)` → POST /orders/:id/receipt (driver, multipart)
- `confirmDelivery(orderId)` → PUT /orders/:id/status COMPLETED_CONFIRMED
---

## Cómo correr el proyecto

### Requisitos
- Node.js 20+
- PostgreSQL 18 corriendo en localhost
- npm o yarn

### Backend
```bash
cd backend
npm install
npx tsx src/index.ts
# Escucha en http://localhost:3000 + Socket.IO en /tracking
```

### Frontend
```bash
cd mobile
npm install
npx expo start
# Escanea QR con Expo Go o conecta dispositivo
```

### Web (solo testing)
```bash
cd mobile
npx expo start --web
# Abre http://localhost:8081
```
Nota: MapLibre GL Native no tiene renderer web (`MAPS_ENABLED === false`). Las pantallas con mapa caen a
`MapFallback` y el alta de pedido se completa solo con el autocompletado de direcciones.

---

## Pendientes para producción

| Tarea | Prioridad |
|---|---|
| Stripe real (conectar cuenta, webhooks) | ✅ Hecho |
| Dockerizar backend + DB para despliegue | Baja |
| Redis para caché/colas | Baja |
| Push notifications (FCM) | Baja |
| Panel admin web | Baja |

---

## Archivos de Arquitectura (diagramas)

| Archivo | Contenido |
|---|---|
| `informe.tex/pdf` | Documento completo (requisitos, ER, arquitectura, resiliencia, pagos, pruebas) |
| `casos_de_uso.mmd` | Diagrama de casos de uso |
| `modelo_er.mmd` | Diagrama entidad-relación |
| `diagrama_despliegue.mmd` | Diagrama de despliegue |
| `flujo_financiamiento.mmd` | Diagrama de secuencia de pagos |
