# Mandaditos — Contexto del Proyecto

## Stack Tecnológico (Actual)

| Componente | Tecnología | Estado |
|---|---|---|
| Frontend móvil | React Native + Expo SDK 56 + TypeScript 6 + React 19 | ✅ Implementado |
| Navegación | @react-navigation/native-stack + bottom-tabs | ✅ Implementado |
| Estado | Zustand v5 | ✅ Implementado |
| **Backend** | **Express 5 + TypeScript (NO NestJS)** | ✅ Implementado |
| **DB principal** | **PostgreSQL 18.4 local** | ✅ Creada con tablas + seed |
| **Pagos** | Stripe (mock, client_secret generado localmente) | ⚠️ Mock |
| Mapas | react-native-maps | ⚠️ Web mock |
| Offline | AsyncStorage (persistencia JWT) + cola en memoria | ✅ Parcial |
| Despliegue | Local (pendiente producción) | ❌ Pendiente |

---

## Estructura del Proyecto

```
proyecto/
├── Mandaditos-SAC/         # Documentación y plan
│   ├── AGENTS.md
│   ├── plan/               # Plan de implementación detallado
│   ├── informe.tex/pdf     # Documento académico
│   ├── casos_de_uso.mmd    # Diagramas Mermaid
│   ├── modelo_er.mmd
│   ├── diagrama_despliegue.mmd
│   └── flujo_financiamiento.mmd
├── backend/                 # Backend Express + TypeScript
│   ├── src/
│   │   ├── index.ts        # Entry point (puerto 3000)
│   │   ├── db.ts           # Conexión PostgreSQL (Pool)
│   │   ├── middleware/
│   │   │   └── auth.ts     # JWT + role-based auth
│   │   └── routes/
│   │       ├── auth.ts     # login, register, me
│   │       ├── orders.ts   # CRUD + delivery-status + accept
│   │       ├── payments.ts # create-intent, capture
│   │       ├── gps.ts      # online status, track location
│   │       └── offline.ts  # sync offline events
│   ├── package.json
│   └── tsconfig.json
├── mobile/                  # Frontend React Native (Expo)
│   ├── src/
│   │   ├── screens/
│   │   │   ├── auth/LoginScreen.tsx
│   │   │   ├── auth/RegisterScreen.tsx
│   │   │   ├── client/     # Pendiente
│   │   │   ├── driver/     # Pendiente
│   │   │   └── SplashScreen.tsx
│   │   ├── store/
│   │   │   ├── authStore.ts    # JWT persistido en AsyncStorage
│   │   │   └── orderStore.ts   # CRUD de órdenes via API
│   │   ├── services/
│   │   │   ├── api.ts         # ApiService (HTTP wrapper con timeout 15s)
│   │   │   ├── index.ts       # exporta apiService, authService, orderService
│   │   │   ├── authService.ts # login, register, me
│   │   │   └── orderService.ts# create, getAll, accept, updateStatus...
│   │   ├── hooks/
│   │   │   ├── useOfflineSync.ts
│   │   │   ├── useNetworkStatus.ts
│   │   │   └── useNotifications.ts
│   │   ├── theme/colors.ts
│   │   ├── lib/offlineStorage.ts
│   │   └── navigation/
│   │       ├── RootNavigator.tsx  # AuthStack / ClientTabs / DriverTabs
│   │       ├── AuthStack.tsx
│   │       ├── ClientTabs.tsx
│   │       └── DriverTabs.tsx
│   ├── App.tsx
│   └── app.json
└── img/                     # Wireframes (8 PNGs)
```

---

## Base de Datos

### Conexión
- **Motor:** PostgreSQL 18.4 local
- **Database:** `mandaditos`
- **Usuario:** `postgres` (sin contraseña)
- **Pool config:** `{ host: 'localhost', port: 5432, database: 'mandaditos', user: 'postgres' }`

### Tablas (6)

```sql
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS postgis;  -- Instalado pero sin uso actual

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
    delivery_address TEXT,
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

### Seed Data (3 usuarios demo + 1 orden)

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
| POST | /orders | JWT | Crear orden (cliente) |
| POST | /orders/:id/accept | JWT (DRIVER) | Aceptar orden |
| PUT | /orders/:id/delivery-status | JWT (DRIVER) | ARRIVED_TO_STORE / IN_TRANSIT / DELIVERED |
| PUT | /orders/:id/status | JWT | COMPLETED_CONFIRMED / CANCELLED |
| POST | /orders/:id/driver-location | JWT (DRIVER) | Reportar ubicación GPS |

### Payments
| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | /payments/create-intent | JWT | Crear PaymentIntent (mock) |
| POST | /payments/capture | JWT | Capturar pago (mock) |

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

## Frontend — Stores

### authStore
- `user: User | null`, `token: string | null`, `isLoading: boolean`
- `login(email, password)` → llama API, persiste token en AsyncStorage
- `register(data)` → llama API, persiste token
- `logout()` → limpia token de AsyncStorage y memoria
- `restoreSession()` → lee token de AsyncStorage, verifica con /auth/me

### orderStore
- `orders: Order[]`, `isLoading: boolean`
- `fetchOrders()` → GET /orders
- `createOrder(data)` → POST /orders (cliente)
- `acceptOrder(orderId)` → POST /orders/:id/accept (driver)
- `updateDeliveryStatus(orderId, status)` → PUT /orders/:id/delivery-status (driver)
- `updateOrderStatus(orderId, status)` → PUT /orders/:id/status (confirmar/cancelar)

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
# Escucha en http://localhost:3000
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
Nota: react-native-maps no funciona en web (usa mock placeholder).

---

## Pendientes para producción

| Tarea | Prioridad |
|---|---|
| Pantallas de cliente (crear orden, historial, tracking) | Alta |
| Pantallas de driver (ver disponibles, flujo delivery) | Alta |
| Endpoint subir foto del ticket (receipt_image_url) + actualizar actual_product_cost | Alta |
| WebSockets para tracking en tiempo real | Media |
| Stripe real (conectar cuenta, webhooks) | Media |
| Dockerizar backend + DB para despliegue | Baja |
| Redis para caché/colas | Baja |
| Push notifications (FCM) | Baja |
| Panel admin web | Baja |
| Modo offline completo (Hive + batch sync) | Baja |

---

## Archivos de Arquitectura (diagramas)

| Archivo | Contenido |
|---|---|
| `informe.tex/pdf` | Documento completo (requisitos, ER, arquitectura, resiliencia, pagos, pruebas) |
| `casos_de_uso.mmd` | Diagrama de casos de uso |
| `modelo_er.mmd` | Diagrama entidad-relación |
| `diagrama_despliegue.mmd` | Diagrama de despliegue |
| `flujo_financiamiento.mmd` | Diagrama de secuencia de pagos |
