# Mandaditos — Contexto del Proyecto

## Regla: ramas `desarrollo` y `main` (2026-11-15)

**Todo cambio va a `desarrollo`; `main` es producción.**

- Cada trabajo sale de `desarrollo` en su propia rama (`feat/…`, `fix/…`, `docs/…`) y vuelve por PR
  **contra `desarrollo`**. Nunca un PR de trabajo contra `main`.
- El CI corre en los PR y en los push a `desarrollo` y a `main`.
- `desarrollo` no se despliega en ningún lado: se prueba en local (backend y base local, Metro).
- **Publicar** es un PR `desarrollo` → `main`, y solo cuando el dueño lo pide. Al mergearlo, Railway
  despliega el backend (con sus migraciones) y el panel; recién después se publica la actualización
  por aire de producción desde `main` (regla siguiente).
- El panel de comercios (repo `Restaurante-mandaditos`) sigue el mismo esquema.

## Regla: cómo se publica un cambio de la app (2026-11-13)

**Si el cambio es solo de JavaScript** (pantallas, lógica, textos, estilos): **no** se hace build. Se
publica por aire, desde `mobile/`:

```bash
npm run update:production -- "qué cambia"
```

(`npm run update:preview -- "…"` para las builds de prueba.) Llega a los teléfonos en minutos, sin
pasar por Play.

**Build nueva (EAS) solo si el cambio es nativo**: un módulo nativo nuevo, permisos, plugins de
`app.json`, ícono o splash nativo, subir el SDK de Expo. En ese caso **antes** se sube `expo.version`
en `app.json` (es la `runtimeVersion`: si no se sube, la actualización por aire llegaría a builds sin
ese código nativo y la app se rompería). Una vez publicada, el backend detecta el versionCode en
Play si está configurada la consulta automática; sin ella se actualiza `APP_ANDROID_LATEST_BUILD`
en Railway para que las versiones viejas vean el aviso.

Detalle en "Actualizaciones por aire (expo-updates)" más abajo.

## Modelo de negocio (ciclo 19)

**El repartidor recoge y traslada; no compra nada.** Encargos, recados o compras
que el cliente ya pagó por su cuenta. El cliente paga **una sola cosa: la tarifa
del repartidor** (`orders.delivery_fee`), mínimo S/3 y sin tope. Mientras espera
repartidor y nadie ofertó puede subirla o bajarla, nunca por debajo del mínimo (2026-11-04: antes la
app solo dejaba subir). Desde el 2026-11-09 la hoja de espera (`SearchingSheet`) arma un **borrador**
—− / + de a S/0.50, atajos +S/1 +S/2 +S/3 +S/5 y la sugerida— y lo manda recién con "Subir a…" /
"Bajar a…": antes cada toque era un `PUT /orders/:id/fee` y un aviso a la flota.

Lo que **ya no existe**: presupuesto de producto, dinero adelantado por el
repartidor, ticket de compra que rendir. `estimated_budget` y
`actual_product_cost` quedan obsoletas (NULL en pedidos nuevos) y el flujo de
foto de recibo salió de la app — vuelve más adelante como prueba de recojo
dentro del chat. El fix de `/uploads` ya está hecho (ciclo 28): las fotos se
sirven por `GET /orders/:id/receipt`, con sesión y comprobando quién pregunta.

Desde el **ciclo 23** el mandado lleva además cómo se entrega (al inmueble o a la
puerta), qué es (una categoría), a quién se le entrega (teléfonos de quien
entrega y quien recibe) y una nota para el repartidor. Nada de eso es
obligatorio y nada toca el precio: existe para que el repartidor decida con
información antes de aceptar, en vez de descubrirlo por chat después.

La comisión de plataforma se acuerda y se cobra **fuera de la app**
(`PLATFORM_COMMISSION_RATE = 0`). La fórmula está parametrizada en
`backend/src/config/pricing.ts` para el día que se cobre por dentro; ese archivo
es la fuente única del rango de tarifa y del reparto del monto.

## Stack Tecnológico (Actual)

| Componente | Tecnología | Estado |
|---|---|---|
| Frontend móvil | React Native + Expo SDK 56 + TypeScript 6 + React 19 | ✅ Implementado |
| Navegación | @react-navigation/native-stack + bottom-tabs | ✅ Implementado |
| Estado | Zustand v5 | ✅ Implementado |
| UI/Design | Claymorphism (NunitoSans, warm cream palette) | ✅ Implementado |
| Hoja inferior | @gorhom/bottom-sheet v5 + gesture-handler + Reanimated 4 | ✅ Implementado (requiere dev-client) |
| **Backend** | **Express 5 + TypeScript (NO NestJS)** | ✅ Implementado |
| **DB principal** | **Postgres 17 + pg_cron** — local en Docker para pruebas, Railway en producción (ver "Base de Datos") | ✅ Migrada desde Supabase (ciclo 78) |
| **Real-time** | **Socket.IO** (rooms, auth, backoff reconnect) | ✅ Implementado |
| **Offline queue** | **QueueManager** (FIFO, AsyncStorage, retry backoff) | ✅ Implementado |
| **Pagos** | **Mercado Pago Split de Pagos 1:1** (ciclo 81). Se cobra EN LA APP solo en Courier y solo **la comida** (`merchant_charges`), con tarjeta (Checkout Pro) o Yape — sin efectivo ni Plin. Cada comercio conecta SU cuenta por OAuth y el dinero entra directo a ella; Mandaditos nunca lo recibe. La tarifa de reparto se paga en la puerta. **Culqi quedó descartado**: no tiene split y cobrar ventas ajenas con una sola cuenta incumple su contrato y las normas de SUNAT | ✅ Implementado, falta la cuenta de Mercado Pago |
| **Upload fotos** | Multer (multipart, max 5MB) | ✅ Implementado |
| Mapas | MapLibre GL Native + OpenFreeMap (tiles), Nominatim (geocoding), OSRM (rutas) | ✅ Implementado (requiere dev-client) |
| Fuentes | @expo-google-fonts/nunito-sans | ✅ Cargadas |
| Conectividad | @react-native-community/netinfo | ✅ Implementado |
| Despliegue | Railway: backend + Postgres (`api.mandaditos.codigma.pe`); app publicada en producción en Google Play (Android 1.0.1, versionCode 7) | ✅ Ciclo 78 |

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
│   │   │   ├── auth.ts          # JWT (secreto obligatorio, HS256 explícito) + roles
│   │   │   └── rateLimit.ts     # Límites: login, ofertas, escrituras
│   │   ├── routes/
│   │   │   ├── auth.ts          # login, register, me
│   │   │   ├── orders.ts        # CRUD + delivery-status + receipt upload
│   │   │   ├── bids.ts          # Ofertas: ofertar, retirar, listar, aceptar (ciclo 27)
│   │   │   ├── drivers.ts       # Perfil público + stats del repartidor (ciclo 34)
│   │   │   ├── gps.ts           # online status, track location
│   │   │   ├── offline.ts       # sync offline events
│   │   │   ├── push.ts          # Push notifications (FCM)
│   │   │   └── admin.ts         # Admin routes
│   │   ├── services/
│   │   │   ├── nearby.ts        # Repartidores cerca (Haversine en SQL, sin PostGIS)
│   │   │   ├── bids.ts          # Ofertas: colocar, listar, aceptar (transacción + advisory lock)
│   │   │   ├── bidSweep.ts      # Barrido: vence ofertas y retira las de quien sale de línea
│   │   │   ├── presence.ts      # Barrido: offline automático a los 5 min sin reportar
│   │   │   ├── chat.ts
│   │   │   └── notifications.ts
│   │   ├── config/              # pricing, orderStatus, deliveryStatus, nearby, errandDetails, bids, uploads
│   │   ├── ws/
│   │   │   ├── events.ts        # Tipos compartidos Socket.IO (⚠ espejo de mobile/src/ws/types.ts)
│   │   │   ├── io.ts            # Instancia + rooms (DRIVERS_ROOM) + presencia de chat
│   │   │   └── tracking.ts      # Socket.IO server (rooms, auth middleware)
│   │   ├── schema/              # SQL scripts (OLTP + DW)
│   │   └── types/
│   │       └── db.ts            # Tipos TypeScript para DB
│   ├── uploads/                 # Fotos de encargos — SIN url pública (ciclo 28)
│   ├── .env / .env.example
│   ├── package.json
│   └── tsconfig.json
├── mobile/                      # Frontend React Native (Expo)
│   ├── App.tsx                  # Entry: ErrorBoundary + PaymentProvider + Font loading
│   ├── src/
│   │   ├── screens/
│   │   │   ├── auth/            # LoginScreen, RegisterScreen
│   │   │   ├── client/          # HomeScreen (mapa/pedir), MyErrandsScreen, TrackingScreen, ProfileScreen, DriverProfileScreen (ciclo 34)
│   │   │   ├── driver/          # HomeScreen, ActiveDeliveryScreen, EarningsScreen, ProfileScreen
│   │   │   ├── courier/         # CourierHome, Category, Merchant, Product, Cart, Checkout, OrderSuccess (ciclos 44-45)
│   │   │   ├── loading/         # Pantalla de carga tras autenticar + motor de movimiento (2026-11-04)
│   │   │   ├── ModuleSelectorScreen.tsx # Elegir módulo: Mandados o Courier
│   │   │   └── SplashScreen.tsx
│   │   ├── components/
│   │   │   ├── MapViewSafe.tsx        # Primitivas MapLibre + MAPS_ENABLED + PIURA_CENTER
│   │   │   ├── CenterPinMap.tsx       # Mapa full-screen con pin fijo al centro (elegir punto)
│   │   │   ├── DeliveryMap.tsx        # Mapa de seguimiento (cliente + repartidor)
│   │   │   ├── AutocompleteInput.tsx  # Búsqueda de direcciones (Nominatim, debounce)
│   │   │   ├── ErrandSummarySheet.tsx  # Paso `details`: descripción del encargo + accesos a extras y precio + crear
│   │   │   ├── PriceOfferSheet.tsx     # Paso `price`: cuánto ofrece el cliente
│   │   │   ├── ErrandExtrasSheet.tsx  # Detalles de la entrega: modalidad, teléfonos, categoría, nota
│   │   │   ├── OrderActionsSheet.tsx  # Long press en la lista: eliminar u ocultar (hoja propia, no Alert)
│   │   │   ├── BidSheet.tsx           # El repartidor propone su precio (stepper, hoja propia)
│   │   │   ├── SearchingSheet.tsx     # Espera del cliente: ondas o lista de ofertas para elegir
│   │   │   ├── FeedbackOverlay.tsx    # Franja de avisos arriba — ÚNICO canal (ciclo 29)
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
│   │   │   ├── errandDraftStore.ts # Borrador del mandado (paso + direcciones + coords + detalles)
│   │   │   ├── bidStore.ts         # Mis ofertas vivas (sin persistir: viven 2 min)
│   │   │   ├── feedbackStore.ts    # Cola de avisos; se llama con `notify.error/warning/...`
│   │   │   └── hiddenOrdersStore.ts # Completados ocultos — solo en este teléfono, no en la cuenta
│   │   ├── services/
│   │   │   ├── api.ts           # ApiService + QueueManager integration
│   │   │   ├── index.ts         # exports
│   │   │   ├── authService.ts   # login, register, me
│   │   │   ├── orderService.ts  # CRUD + uploadReceipt (FormData)
│   │   │   ├── bidService.ts    # Ofertar, retirar, listar, elegir
│   │   │   ├── driverService.ts # Perfil público y stats del repartidor (ciclo 34)
│   │   │   └── gpsService.ts    # GPS API service
│   │   ├── hooks/
│   │   │   ├── useTrackingSocket.ts   # Socket.IO hook (reemplaza useTrackingWs)
│   │   │   ├── useOfflineQueue.ts     # Hook conectividad + sync FIFO
│   │   │   ├── useDriverGps.ts
│   │   │   ├── useDeviceLocation.ts   # Ubicación del cliente (one-shot + refresh)
│   │   │   ├── useReverseGeocode.ts   # Punto del mapa → dirección (debounce + filtro 15 m)
│   │   │   ├── useRoutePreview.ts     # Trazado OSRM recojo → entrega
│   │   │   ├── useOfflineSync.ts
│   │   │   ├── useNetworkStatus.ts
│   │   │   ├── useNotifications.ts
│   │   │   ├── useChatSocket.ts        # Chat E2EE: mensajes, leídos, presencia + toast de mensaje nuevo (ciclo 32)
│   │   │   └── useAppNotifications.ts  # Avisos in-app: hitos de socket → notify.* (ciclo 32)
│   │   ├── ws/
│   │   │   ├── types.ts         # Tipos Socket.IO + Queue
│   │   │   └── trackingSocket.ts # Singleton Socket.IO client
│   │   ├── queue/
│   │   │   ├── types.ts         # Config de cola
│   │   │   ├── QueueManager.ts  # Core FIFO queue (REST + Socket)
│   │   │   └── syncProcessor.ts # Processor on reconnect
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
└── img/                         # Wireframes
```

---

## Base de Datos

### Conexión (ciclo 78)

Hay **dos bases** y cada una tiene un solo uso:

| | Desarrollo y pruebas | Producción |
|---|---|---|
| Dónde | Docker local `mandaditos-pg-local` (`127.0.0.1:55432`, volumen `mandaditos-pg-local-data`) | Railway, proyecto **Mandaditos** (`36506fe8-1cbb-4807-8d7a-1debd03e62fb`), servicio **Postgres** |
| Imagen | `mandaditos-postgres-cron:17` (la misma que producción: Postgres 17 + pg_cron, sirve SSL) | `infra/postgres` desde `main` |
| Credenciales | `backend/.env.docker` (fuera de git) | Variables del servicio en Railway; no hay copia local |
| Acceso | Directo | Solo por la red privada de Railway. Sin proxy TCP público |
| Quién la usa | El backend local (`npm run dev` / `dev:tunnel`) y todo lo que corra un agente | El backend de Railway (`api.mandaditos.codigma.pe`) |

**Toda prueba va contra la base local.** Consultas, `psql -f` de schemas nuevos, `replay_schema.sh`,
smoke tests del backend, datos de prueba: siempre `mandaditos-pg-local`. Para eso `DATABASE_URL`
de `backend/.env` tiene que ser la de `backend/.env.docker`; si apunta a otra base, no correr nada
y avisar.

**Producción se toca solo al hacer una build.** Las builds `preview` y `production` de EAS apuntan a
`https://api.mandaditos.codigma.pe` (`mobile/eas.json`), que es el backend de Railway con su base.
Ningún agente escribe en la base de producción. Un schema nuevo que tenga que llegar a producción se
aplica a propósito, con el dueño de acuerdo: proxy TCP temporal en el servicio Postgres, `psql -f`,
y se borra el proxy apenas termina. El procedimiento completo está en `infra/postgres/README.md`.

> **Ojo con la copia local: tiene datos reales.** Se restauró de producción el 2026-09-26, incluidos
> los `push_tokens`. Los barridos del backend (`orderSweep`, `documentSweep`, `sanctionSweep`)
> mandan notificaciones push por Expo sin clave, así que un backend local contra esa copia **puede
> notificar a teléfonos reales**. Antes de levantarlo, vaciar `push_tokens` en la base local.
>
> **Refrescar la copia local desde producción** es el mismo procedimiento del README (dump con el
> cliente 17 de la imagen, esquema `extensions` con `uuid-ossp` antes del restore, jobs de pg_cron),
> con un proxy temporal que se borra al terminar.
>
> **Supabase quedó sin uso** desde el corte del 2026-09-26 (proyecto `wdxfknrrsguhlbavdjai`). Se
> deja que se pause solo por inactividad; no se escribe ni se lee de ahí. `SUPABASE_*` en los `.env`
> y `mobile/src/config/supabase.ts` son restos a limpiar.

> **La historia de migraciones se deriva de los archivos (ciclo 44).** Los archivos de
> `src/schema/` son la fuente de verdad. Dos scripts lo comprueban, contra la base local:
>
> - `backend/scripts/replay_schema.sh` — corre toda la secuencia sobre una base vacía y compara la
>   estructura, columna por columna.
> - `backend/scripts/sincronizar_migraciones.sh` — reconstruye la tabla de migraciones desde los
>   archivos. No ejecuta SQL: solo registra lo que ya está aplicado.
>
> Respaldo de la historia anterior: `backend/scripts/migraciones_backup_20260818.tsv`.

> **Las migraciones se aplican solas al desplegar (2026-10-30).** Railway corre `npm run migrate`
> (`backend/src/migrate.ts`) como *pre-deploy*: aplica en orden los archivos de `src/schema/` que no
> estén en la tabla `schema_migrations`, y si uno falla el despliegue se aborta y sigue la versión
> anterior. Nació porque la 82 y la 85 se desplegaron sin su migración y la 85 tumbó todo login.
>
> - **Un archivo nuevo = el siguiente número.** No hace falta proxy ni `psql -f` en producción.
> - Todo lo que había hasta `85_cambio_de_rol.sql` quedó registrado como `baseline` **sin
>   ejecutarse** (la `00` siembra datos, la `14` está neutralizada).
> - Lo destructivo o lo que hay que coordinar empieza con `-- migrate:manual`: el runner avisa y no
>   lo corre.
> - No editar un archivo ya aplicado: no se vuelve a correr (solo avisa). Va otro archivo.
> - `npm run migrate -- --estado` lista lo pendiente sin tocar nada.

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
    vehicle_plate VARCHAR(20),              -- Ciclo 34: matrícula del repartidor, editable por él
    token_version INTEGER NOT NULL DEFAULT 0,  -- Ciclo 31: cada reset de contraseña la sube y mata los JWT viejos
    -- Ciclo 39. ACTIVE opera normal; PENDING_REVIEW entra pero no puede ponerse
    -- en línea (le falta un papel o se le venció); SUSPENDED no entra siquiera.
    account_status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
        CHECK (account_status IN ('ACTIVE','PENDING_REVIEW','SUSPENDED')),
    suspended_reason TEXT,
    suspended_at TIMESTAMPTZ,
    suspended_by UUID REFERENCES users(id),
    -- Ciclo 64. Archivo de la foto en uploads/. NULL = la app pinta la inicial.
    photo_file_name VARCHAR(255),
    -- Ciclo 66. Cuenta borrada por su dueño: la fila sigue por los registros
    -- contables que la referencian, pero sin datos personales y sin acceso.
    deleted_at TIMESTAMPTZ,
    created_at TIMESTAMP DEFAULT now()
);

-- Ciclo 39: los papeles que el DS 006-2025-MTC exige para repartir.
-- El archivo se sirve con autenticación, nunca por URL pública: son documentos
-- de identidad. Mismo mecanismo que los recibos del ciclo 28.
CREATE TABLE driver_documents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    driver_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind VARCHAR(20) NOT NULL CHECK (kind IN ('DNI','LICENCIA','SOAT','TARJETA_PROPIEDAD','REGISTRO_MTC')),  -- REGISTRO_MTC: ciclo 77
    file_name VARCHAR(255) NOT NULL,
    expires_at DATE,                     -- licencia y SOAT vencen; el DNI no, para esto
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING','APPROVED','REJECTED')),
    reviewed_by UUID REFERENCES users(id),
    reviewed_at TIMESTAMPTZ,
    reject_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Uno vigente por tipo; los rechazados quedan fuera para poder volver a subir.
CREATE UNIQUE INDEX driver_documents_uno_vigente
    ON driver_documents (driver_id, kind) WHERE status <> 'REJECTED';

-- Ciclo 39: todo lo que el admin escribe, con motivo obligatorio.
-- RLS enabled sin políticas (patrón order_audit): solo el backend.
CREATE TABLE admin_audit (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    admin_id UUID NOT NULL REFERENCES users(id),
    action VARCHAR(40) NOT NULL,
    -- 'MERCHANT' desde 84_auditoria_comercios.sql: sin él, toda acción del panel sobre un comercio
    -- se hacía y respondía 500 (se audita después de escribir).
    target_type VARCHAR(20) NOT NULL CHECK (target_type IN ('ORDER','USER','DOCUMENT','MERCHANT')),
    target_id UUID NOT NULL,
    reason TEXT,
    snapshot JSONB,                      -- lo único que queda si el objetivo se borra
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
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
    estimated_budget DECIMAL(10,2),      -- OBSOLETA (ciclo 19): NULL en pedidos nuevos
    actual_product_cost DECIMAL(10,2),   -- OBSOLETA (ciclo 19): NULL en pedidos nuevos
    receipt_image_url TEXT,              -- dormida (ciclo 19)
    delivery_fee DECIMAL(10,2) NOT NULL DEFAULT 5.00 CHECK (delivery_fee >= 3.00),
    payment_status TEXT DEFAULT 'pending',
    payment_method VARCHAR(20),          -- YAPE | PLIN | TARJETA | EFECTIVO (ciclo 17)
    -- Detalles de la solicitud (ciclo 23)
    delivery_mode VARCHAR(20) NOT NULL DEFAULT 'A_LA_PUERTA'
        CHECK (delivery_mode IN ('AL_INMUEBLE','A_LA_PUERTA')),
    item_category VARCHAR(20)            -- NULL en pedidos anteriores al ciclo 23
        CHECK (item_category IN ('ALIMENTOS','ROPA','DOCUMENTOS','ELECTRONICOS','FARMACIA','OTROS')),
    sender_phone VARCHAR(20),            -- PII: solo repartidor asignado y cliente dueño
    recipient_phone VARCHAR(20),         -- PII de un TERCERO que no usa la app
    driver_notes TEXT,                   -- máx. 300 caracteres
    -- Para quién es el mandado (ciclo 26)
    recipient_type VARCHAR(10) NOT NULL DEFAULT 'SELF'
        CHECK (recipient_type IN ('SELF','OTHER')),
    recipient_name VARCHAR(100),         -- obligatorio con OTHER. PII de un TERCERO
    -- Ciclo de vida del mandado (ciclo 38)
    published_at TIMESTAMPTZ NOT NULL DEFAULT now(),  -- desde cuándo es visible para la flota
    announced_at TIMESTAMPTZ,            -- cuándo se emitió el order:new y su push
    released_count SMALLINT NOT NULL DEFAULT 0,       -- veces que volvió a la bolsa
    cancel_reason_code VARCHAR(40),      -- POR QUÉ murió. Se escribe en el MISMO UPDATE que CANCELLED
    cancel_notes TEXT,                   -- texto libre del repartidor; NULL si canceló el sistema
    -- Relevo: dónde está el encargo cuando el repartidor lo soltó con él encima.
    -- NO pisa pickup_lat/lng: el origen real es un dato del negocio y el DW lo necesita intacto.
    handoff_from_driver_id UUID REFERENCES users(id) ON DELETE SET NULL,
    handoff_lat NUMERIC(10,8),
    handoff_lng NUMERIC(11,8),
    handoff_address TEXT,
    handoff_updated_at TIMESTAMPTZ,
    created_at TIMESTAMP DEFAULT now()
);
-- El barrido busca pendientes vencidos y pendientes sin anunciar por esta vía.
CREATE INDEX orders_pendientes_por_publicacion_idx
    ON orders (status, published_at) WHERE status = 'PENDING_ASSIGNMENT';

CREATE TABLE payments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES orders(id),
    -- Ciclo 45: era `stripe_payment_intent_id`. `NULL` significa "todavía no se
    -- emitió ningún cargo", y es el predicado con el que se puede corregir el
    -- importe o adoptar la fila para un cobro.
    provider_payment_id VARCHAR(255),
    provider VARCHAR(20) DEFAULT 'CULQI',
    status VARCHAR(20) NOT NULL DEFAULT 'AUTHORIZED',
    total_amount DECIMAL(10,2),
    platform_commission DECIMAL(10,2),
    driver_earnings DECIMAL(10,2),
    created_at TIMESTAMP DEFAULT now(),
    captured_at TIMESTAMP
);

CREATE TABLE deliveries (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    -- El UNIQUE del ciclo 22 se cambió en el 38 por un índice PARCIAL: la
    -- garantía que hacía falta no era "una entrega por pedido" sino "una
    -- entrega VIVA por pedido". El histórico de quién lo tuvo y por qué lo
    -- soltó es justo lo que hay que auditar, así que las filas no se borran.
    order_id UUID NOT NULL REFERENCES orders(id),
    driver_id UUID NOT NULL REFERENCES users(id),
    status VARCHAR(20) NOT NULL DEFAULT 'ASSIGNED',
    assigned_at TIMESTAMP DEFAULT now(),
    picked_up_at TIMESTAMP,
    delivered_at TIMESTAMP,
    arrived_at TIMESTAMP,
    -- Ciclo 38
    released_at TIMESTAMPTZ,             -- cuándo dejó de ser la entrega activa
    release_reason VARCHAR(40),
    release_notes TEXT,
    -- OTRA cosa que released_at, y por eso otra columna: al soltar con el
    -- paquete encima hay que liberar la entrega —para que otro pueda tomar el
    -- mandado— sin olvidar que el paquete no se movió de esa moto.
    custody_state VARCHAR(20) NOT NULL DEFAULT 'NONE'
        CHECK (custody_state IN ('NONE','PENDING_HANDOFF','HANDED_OFF')),
    handoff_code_hash VARCHAR(64),       -- SHA-256 de `order_id:código`, nunca el código
    handoff_code_expires_at TIMESTAMPTZ,
    handoff_confirmed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX deliveries_una_activa_por_pedido
    ON deliveries (order_id) WHERE released_at IS NULL;
CREATE INDEX deliveries_custodia_pendiente_idx
    ON deliveries (driver_id, released_at) WHERE custody_state = 'PENDING_HANDOFF';

-- Ciclo 27. CASCADE obligatorio: el ciclo 18 BORRA el pedido al cancelarlo, y
-- sin él cancelar un mandado con ofertas falla por clave foránea.
CREATE TABLE order_bids (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    driver_id UUID NOT NULL REFERENCES users(id),
    amount DECIMAL(10,2) NOT NULL,
    -- Tarifa publicada al ofertar: el cliente puede subirla mientras espera, y
    -- comparar después contra `orders.delivery_fee` diría que hubo contraoferta
    -- donde no la hubo.
    published_fee DECIMAL(10,2) NOT NULL,
    -- ABANDONED (ciclo 38): la oferta ganadora cuya entrega se liberó. No es lo
    -- mismo que WITHDRAWN, y distinguirlas permite contar abandonos sin
    -- mezclarlos con las retiradas del barrido de presencia.
    status VARCHAR(12) NOT NULL DEFAULT 'PENDING',  -- PENDING|ACCEPTED|REJECTED|WITHDRAWN|EXPIRED|ABANDONED
    created_at TIMESTAMP NOT NULL DEFAULT now(),
    expires_at TIMESTAMP NOT NULL                   -- BID_TTL_SECONDS = 120
);
-- Una oferta viva por repartidor y pedido; re-ofertar retira la anterior e
-- inserta otra fila, que es lo que hace medible el regateo.
CREATE UNIQUE INDEX order_bids_una_viva
    ON order_bids (order_id, driver_id) WHERE status = 'PENDING';

-- Ciclo 34. RLS enabled sin políticas (patrón order_messages): solo el backend
-- expresa. UNIQUE sobre order_id: una review por pedido, doble voto → 409.
CREATE TABLE driver_reviews (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
    driver_id UUID NOT NULL REFERENCES users(id),
    client_id UUID NOT NULL REFERENCES users(id),
    rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment TEXT,
    created_at TIMESTAMP DEFAULT now()
);
CREATE INDEX driver_reviews_driver_id_idx ON driver_reviews (driver_id);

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

Los tres comparten la misma contraseña (`password123`) y quedan sembrados por
`00_oltp_base.sql`. No hay que preguntar por ellas nunca más:

| Email | Rol | Password | Nombre | Teléfono |
|---|---|---|---|---|
| cliente@mandaditos.pe | CLIENT | password123 | Ana García | 999111222 |
| driver@mandaditos.pe | DRIVER | password123 | Carlos López | 999333444 |
| admin@mandaditos.pe | PLATFORM_ADMIN | password123 | María Torres | 999555666 |

La orden demo: cliente=Ana García, pickup="Mercado Central, Av. Principal 123, Piura", delivery="Calle Los Olivos 456, Piura", delivery_fee=5, estado=ASSIGNED, driver=Carlos López.

---

## API REST (Backend Express — puerto 3000)

### Auth
| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | /auth/login | No | Login, retorna JWT + user. Ciclo 76: con la contraseña correcta y el correo sin verificar, `403 { code: 'email_not_verified', email, retryAfter }` y manda un código si el reenvío lo permite |
| POST | /auth/register | No | Ciclo 85: **solo clientes** (`role: 'CLIENT'`; `DRIVER` → 400). Ciclo 76: **ya no abre sesión**. `201 { requiresVerification, email, retryAfter }` y manda un código de 6 dígitos. Misma respuesta y mismo tiempo (piso de 1,5 s) si el correo ya tenía cuenta: al dueño le llega un aviso, no un código. Un correo sin verificar se reusa con los datos nuevos. **2026-11-09:** exige `dni` (8 dígitos) y `birthDate` (`AAAA-MM-DD`, 18 o más con la fecha de Lima, `config/identidad.ts`). DNI de una cuenta verificada → `409 dni_en_uso` (el único choque que el registro cuenta; el de correo sigue mudo). Si lo tiene otra cuenta **sin verificar**, se la borra como haría el barrido. Nombres y apellidos pasan por `motivoNombre` (letras latinas con tildes/ñ, apóstrofo y guion; cada palabra ≥ 2 letras; alguna vocal; sin tres letras iguales seguidas: corta "G G" y "asd123"); lo mismo en `PUT /auth/me`. La app copia la regla en `utils/identidad.ts` **sin `\p{L}`** (Hermes). **2026-11-14:** el celular pasa por `motivoCelular` (9 dígitos que empiezan con 9, sin relleno: 999999999, 900000000, 912345678) y se guarda normalizado; lo mismo en `/auth/google` y `PUT /auth/me` |
| POST | /auth/verify-email | No | Ciclo 76. `{ email, code }`: el código correcto devuelve **el mismo payload que el login**. Cualquier fallo, el mismo `400 invalid_code`. HMAC en `email_verifications`, 10 min, 5 intentos, 20/15 min por IP |
| POST | /auth/resend-verification | No | Ciclo 76. Siempre `200 { retryAfter }`; un código nuevo como mucho cada 2 minutos (reemplaza al anterior) |
| GET | /auth/me | JWT | Perfil del usuario autenticado |
| PUT | /auth/me | JWT | Actualizar firstName/lastName/phone/vehiclePlate (todo opcional, placa ≤20). Desde 2026-11-09 los nombres cumplen las mismas reglas que el registro. **2026-11-14:** el celular también, y la respuesta trae `datosPorCorregir` |
| POST | /auth/accept-terms | JWT | Ciclo 72: deja constancia de que aceptó `termsVersion`. Las cuentas de repartidor y comercio las crea el panel y nunca pasan por el registro |
| POST | /auth/forgot-password | No | Pide reset de contraseña. Responde `{ ok: true }` siempre, exista o no el correo (no enumera). Manda un enlace `mandaditos://reset?token=…` (abre la app y autocompleta) con el código en texto como respaldo web; sin `RESEND_API_KEY` lo imprime en consola. 5/15 min por IP |
| POST | /auth/reset-password | No | Cambia contraseña con token de un solo uso (32 bytes, solo su SHA-256 en `password_resets`, TTL 30 min). Sube `users.token_version`: los JWT viejos mueren. Ciclo 76: una cuenta sin verificar queda verificada (el enlace llegó a su buzón). 10/15 min por IP |
| GET | /activar-cuenta?token= | No | Ciclo 85: página puente del correo a la app (Gmail no deja tocar `mandaditos://`). En Android intenta abrir la app sola con un `intent://` (`…&bienvenida=1` si es invitación); si no está, `sinapp=1` ofrece descargarla. **No gasta** el token (vistas previas de WhatsApp); la contraseña se crea en la app con `/auth/reset-password`. Invitación: 72 h |
| POST | /auth/switch-role | JWT | **Ciclo 89:** `{ to: CLIENT \| DRIVER \| MERCHANT }` (sin `to` alterna repartidor ↔ cliente, como la app vieja). A repartidor exige `is_driver` (403 `not_driver`); a comercio, pertenecer a `merchant_users` o `group_users` (403 `not_merchant`). Devuelve una sesión nueva —payload del login—. **Solo si entra o sale de modo repartidor** sube `token_version` y corta los sockets; entre cliente y comercio no, para no cerrarle al dueño el panel web. 409 con `entrega_en_curso` / `custodia_pendiente` / `oferta_viva` (desde repartidor) o `pedido_abierto` (desde cliente). Al dejar de repartir lo saca de línea |
| POST | /auth/google | No | **Plan 90:** `{ idToken, termsVersion? }` del selector de Google. Busca por `google_sub`; si no, enlaza solo un cliente con el correo verificado que no sea repartidor ni de comercio; si no hay cuenta, crea un CLIENT sin contraseña. Responde el payload del login + `isNewUser`. `409 usa_password` (con `vinculable` y `email` salvo admin), `401 invalid_google_token`, `503 google_no_configurado` sin `GOOGLE_CLIENT_IDS`. 30/15 min por IP |
| POST | /auth/google/link | No | **Plan 90:** `{ idToken, password }`. La salida del 409: con la contraseña de la cuenta existente le vincula Google y deja el correo verificado. Cualquier rol menos admin. `authLimiter` |
| POST | /auth/refresh | No | Renueva la sesión (ciclo 42). El refresh (30 días, rotativo, solo-hash en `refresh_tokens`) se cambia por un JWT nuevo + otro refresh. 10/15 min por IP |

**Datos por corregir (2026-11-14).** El login, `/auth/me` y `PUT /auth/me` devuelven
`datosPorCorregir` (`firstName` / `lastName` / `phone`): lo que una cuenta anterior a las reglas tiene
mal ("C C", "999999999", un celular guardado con espacios). `CompuertaDatos` lo pide sobre cualquier
pantalla, solo eso, y no se cierra sin guardar (la salida es cerrar sesión). El admin queda fuera. Con
Google, el nombre ya no se guarda tal cual: el 409 `google_profile_required` trae `firstName` /
`lastName` para precargar el formulario y el servidor los valida con `motivoNombre`.

Verificación de correo (ciclo 76, `73_verificacion_de_correo.sql`): solo las cuentas del registro
público nacen con `email_verification_required = true`. Las anteriores al ciclo 76 y las altas de
comercios del admin quedan exentas. Las que no verifican en 7 días las borra el barrido
(`startUnverifiedSweep`).

### Orders
| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | /orders | JWT | Órdenes del cliente autenticado (con sus teléfonos: es el dueño) |
| GET | /orders/available | JWT (DRIVER) | Órdenes PENDING_ASSIGNMENT — **sin teléfonos ni nombre del cliente** |
| GET | /orders/:id | JWT | Detalle de orden |
| POST | /orders | JWT | Crear orden (cliente) |
| PUT | /orders/:id/delivery-status | JWT (DRIVER) | ARRIVED_TO_PICKUP / IN_TRANSIT / ARRIVED_TO_DROPOFF / DELIVERED. **2026-11-09:** `ARRIVED_TO_DROPOFF` ("llegué a la entrega") no cambia el estado del pedido —sigue `IN_TRANSIT`—: escribe `deliveries.status`, solo vale desde `IN_TRANSIT`, pasa por la geocerca del destino y sale como `driverAtDropoff` en el pedido |
| PUT | /orders/:id/status | JWT | COMPLETED_CONFIRMED / CANCELLED (audita en `order_audit` y borra). Ciclo 77: cancelar en `PICKED_UP`/`IN_TRANSIT` exige `lateCancelAck: true` (si no, 409 `late_cancel_ack_required`) y deja `late_cancel_ack_at` + `late_cancel_terms_version` en la auditoría |
| PUT | /orders/:id/fee | JWT | Cambiar la tarifa (subir o bajar, ≥ S/3) mientras espera repartidor |
| GET | /orders/:id/nearby-drivers | JWT (dueño) | Puntos anónimos y difuminados para la espera |
| GET | /orders/:id/fee-suggestion | JWT (dueño) | Recomendación de tarifa con fundamento |
| GET | /orders/:id/contact | JWT | Teléfono de la contraparte, solo en estados activos (2026-11-09: y su `photoFileName`) |
| GET | /orders/driver/history | JWT (DRIVER) | **2026-11-09:** lo que entregó, de 30 en 30 (`?before=` ISO) |
| GET | /orders/driver/history/:id | JWT (DRIVER) | **2026-11-12:** uno de su historial: coordenadas de A y B, horarios (asignado, llegó, salió, entregó), cliente como "Nombre I." y la calificación que le dejó. Solo de la entrega que fue suya y terminó |
| GET | /sos/contactos?lat&lng | JWT | **2026-11-09:** números de emergencia de la región (sin coordenadas, los nacionales) |
| POST | /orders/:id/sos | JWT (participante) | `{ servicio, lat?, lng? }`: registra en `sos_alertas` y avisa a los admins |
| POST | /orders/:id/driver-location | JWT (DRIVER asignado) | Posición por HTTP: historial + `driver_gps_track` + `driver:location` a la room. Para cuando el socket no está (navegando en Maps) |
| POST | /orders/:id/receipt | JWT (DRIVER asignado) | Subir foto del encargo (multipart, máx 5 MB, solo jpeg/png/webp) |
| GET | /orders/:id/receipt | JWT (dueño o repartidor asignado) | **Sirve la foto.** Sustituye a `/uploads`, que era público |
| POST | /orders/:id/review | JWT (CLIENT dueño) | Ciclo 34: calificar `{ rating 1..5, comment? ≤500 }`. 409 `review_exists` = doble voto |
| POST | /orders/:id/release | JWT (DRIVER asignado) | **Ciclo 38:** soltar el mandado. `{ reason, notes 10-500, handoffAddress? }`. Con el encargo recogido abre el relevo |
| GET | /orders/custody | JWT (DRIVER) | El encargo que sigue en su moto tras soltar un mandado. `{ custody: null }` si no tiene |
| PUT | /orders/:id/handoff-point | JWT (DRIVER en custodia) | Corregir dónde está el encargo si se movió |
| POST | /orders/:id/handoff-code | JWT (DRIVER en custodia) | Genera el código de traspaso. Se devuelve **una vez** |
| POST | /orders/:id/handoff-verify | JWT (DRIVER asignado) | El relevo ingresa el código y se queda con el encargo |

> **`POST /orders` puede responder 429 con `code`** (ciclo 38): `too_many_active` —ya tiene un
> mandado vivo— o `cooldown` —canceló demasiado, con `retryAfterMinutes`—. No son errores: son
> reglas, y la app los muestra en ámbar, no en rojo.
>
> **Solo Paita y alrededores (2026-10-31):** un recojo o una entrega fuera de `ZONA_SERVICIO`
> (`backend/src/config/zonaServicio.ts`, espejo de `mobile/src/config/geo.ts` y `lib/zona.ts` del
> panel) responde 422 `fuera_de_zona`. La app no deja confirmar el pin fuera y el buscador no lo
> sugiere. Al abrir otra ciudad se amplían las tres copias.
>
> Además, el mandado creado **no es visible de inmediato**: nace con `published_at` unos segundos en
> el futuro y lo publica el barrido. `GET /orders/available` filtra por eso.

> `POST /orders/:id/accept` **ya no existe** (ciclo 27): aceptar es ofertar, y quien asigna es el
> cliente eligiendo una oferta.

### Ofertas (ciclo 27)
| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | /orders/:id/bids | JWT (DRIVER) | Ofertar. "Aceptar" en la app es una oferta al precio publicado |
| DELETE | /orders/:id/bids/mine | JWT (DRIVER) | Retirar la oferta viva |
| GET | /bids/mine | JWT (DRIVER) | Mis ofertas vivas (no se persisten en el móvil: viven 2 min) |
| GET | /orders/:id/bids | JWT (dueño) | Ofertas recibidas — **sin teléfono ni apellido completo** |
| POST | /orders/:id/bids/:bidId/reject | JWT (dueño) | **2026-11-09:** rechazar una oferta. Al repartidor, `bid:rejected` (`client_rejected`); a la room, `bid:gone` |
| POST | /orders/:id/bids/:bidId/accept | JWT (dueño) | **Único punto de asignación.** 409 con `bid_gone` / `driver_busy` / `order_taken` |

Ofertar exige estar **en línea y con GPS fresco** (`driver_offline`) y **sin entrega en curso**
(`driver_busy`); el monto va entre `MIN_FEE` y el triple de la tarifa publicada. Aceptar corre en
transacción (`withTransaction`) con `pg_advisory_xact_lock` **por repartidor**: la carrera que
introduce este ciclo es que dos clientes elijan al mismo a la vez, y ninguna cerradura sobre el
pedido la ve. La del mismo pedido la sigue cerrando el `UPDATE ... WHERE status =
'PENDING_ASSIGNMENT'`, con `deliveries_order_id_unico` debajo.

`order_bids` tiene `ON DELETE CASCADE` sobre `orders` **por obligación**: el ciclo 18 borra el
pedido al cancelarlo, y sin la cascada cancelar falla por clave foránea. El índice único parcial
`order_bids_una_viva (order_id, driver_id) WHERE status = 'PENDING'` deja una sola oferta viva por
repartidor y pedido; re-ofertar retira la anterior e inserta otra fila, que es lo que hace medible
el regateo.

**Regla de PII (ciclos 23 y 26):** `mapOrder(row, viewer?)` decide qué sale. Sin `viewer` —que es lo
que alimenta `/orders/available` y el `order:new` de la room `drivers`— no van `senderPhone`,
`recipientPhone`, `recipientName` ni `clientName`. Modalidad, categoría, nota y `recipientType` sí:
son lo que el repartidor necesita para decidir si acepta. El nombre y el teléfono de quien recibe son
de un tercero que ni siquiera usa la app.

### Payments (ciclo 81 — Mercado Pago Split 1:1, solo pedidos de comercio)
> Todo cobro se crea con el **access token del comercio** (OAuth): el dinero entra a su cuenta
> de Mercado Pago. Los tokens viven cifrados (AES-256-GCM, `PAYMENT_TOKEN_KEY`) en
> `merchant_payment_accounts` y se renuevan solos (`startMpTokenSweep`, 30 días antes de los 180).
> Un comercio sin cuenta conectada **no aparece en el catálogo** (motivo `sin_cobro`).
> Las Edge Functions `culqi-*` de Supabase quedaron muertas. Detalle en
> [`plan/81-mercadopago-split.md`](plan/81-mercadopago-split.md).

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | /payments/config?orderId= | JWT (dueño del pedido) | `{ publicKey }` **del comercio** del pedido: con ella la app pide el token de Yape a Mercado Pago |
| POST | /payments/checkout | JWT | **Solo `order_kind = 'MERCHANT'`** (un mandado → 409 `pago_externo`). `YAPE` + `yapeToken` → aprobado o rechazado en el acto (402 `pago_rechazado` con el motivo). `TARJETA` → `{ checkoutUrl }` de Checkout Pro. Sin cuenta del comercio → 409 `comercio_sin_cobro` |
| GET | /payments/:orderId/status | JWT | `{ orderId, paymentStatus, payment }`. Si sigue pendiente **concilia** con Mercado Pago (búsqueda por `external_reference`, 1 vez cada 5 s): en sandbox no llegan webhooks |

> **Plan 92 — promo con plazo de pago.** Un pedido que usó una promo **con cupo** (`max_redemptions`)
> nace con `promo_pay_deadline` (10 min, `PROMO_PAY_MINUTES`). Empezar a pagar antes del plazo —pedir el
> link o el cobro de Yape en `POST /payments/checkout`, o abrir el QR en `GET /payments/config`— da 5 min de
> gracia una sola vez (`PROMO_PAY_GRACE_MINUTES`), y el link de Checkout Pro **vence ahí**. Pasado eso sin
> pagar ni subir captura, `barrerPromosVencidas` (en `orderSweep`, tras preguntar a Mercado Pago) quita
> solo las promos con cupo: precio de carta, cupo devuelto, push `promo_expired` y socket
> `order:promo-expired`. `config` y `status` devuelven `promoPayUntil`. El checkout acepta
> `expectedAmount` y responde **409 `monto_cambio`** con el monto nuevo en vez de cobrar otro distinto. Un
> pago aprobado por el monto viejo que llega tarde **restaura** la promo (`promo_before_expiry`): nunca
> queda `ignored`. Código en `services/promoPlazo.ts`; pruebas en `test/promoPlazo.test.ts`.
| POST | /webhooks/mercadopago?m=<merchantId> | Firma `x-signature` (si viene) | Pagos y `mp-connect`. El aviso no se cree: el pago se LEE de la API con el token del comercio y se comprueba pedido, `collector_id` e importe |
| GET | /pagos/retorno?orderId= | No | Vuelta del Checkout Pro → `mandaditos://pago` |
| GET | /merchant/:merchantId/payment-account | JWT (miembro) | Estado de la cuenta conectada. Nunca un token |
| POST | /merchant/:merchantId/payment-account/connect | JWT (dueño) | `{ authorizeUrl }` con `state` de un solo uso (10 min) y PKCE |
| DELETE | /merchant/:merchantId/payment-account | JWT (dueño) | Borra la conexión y los tokens |
| GET | /mercadopago/oauth/callback | No (lo protege el `state`) | Canjea el `code` y vuelve al panel con `?mp=ok\|error` |

**Reglas del cobro de Courier (ciclo 81):**

- **La flota solo ve comida pagada.** `sqlVisibleParaFlota` filtra la bolsa, el anuncio por push y las
  ofertas: un comercio con despacho inmediato publica el pedido al crearlo, antes del pago.
- **Lo que no se paga vence.** `barrerComerciosSinPagar` (en `orderSweep`) cancela con motivo
  `SIN_PAGO` lo que lleva más de 35 min sin pagar, tras preguntar a Mercado Pago una última vez. Un pago
  que llega después se reembolsa solo (`PAGO_TARDIO`).
- **El cliente cancela lo que no pagó** (`PUT /orders/:id/status` → `CLIENTE_DESISTIO`); lo pagado
  sigue cancelándolo solo el local (incidente) o el admin, y en los dos casos **se reembolsa** desde
  la cuenta del comercio (`services/reembolsos.ts`, tabla `refunds`). Un reembolso que falla queda
  `FAILED`, avisa a los admins por push y se reintenta desde la pestaña Reembolsos del panel.
- **`mp-connect` no se cree:** su forma no está documentada, así que cada aviso dispara una
  verificación real del token (`GET /users/me`) de las cuentas implicadas.
- Pruebas: `cd backend && npm test` (base local + Mercado Pago simulado; se salta si `DATABASE_URL`
  no es local).

**Modo QR de Yape (`merchants.payment_mode = 'QR_MANUAL'`).** Para el comercio que no se afilia a
Mercado Pago. Es **uno u otro**: con QR no hay tarjeta.

1. El dueño sube su QR, titular y celular desde el panel (`POST /merchant/:id/payment-qr`). Sin QR
   el local no es pedible (`sin_cobro`).
2. El cliente ve el QR (`GET /payments/config` → `provider: 'QR_MANUAL'`), paga desde Yape/Plin
   con el código del pedido en el mensaje y **sube la captura, obligatoria**
   (`POST /payments/:orderId/manual-proof`). El pedido pasa a `payment_status = 'awaiting_confirmation'`.
3. El comercio tiene **20 minutos** para confirmar mirando su app de Yape
   (`POST /merchant/:id/manual-payments/:orderId/confirm`) o rechazar con motivo (`…/reject`,
   `PAGO_NO_RECIBIDO`). Sin respuesta, `barrerPagosSinConfirmar` cancela con `PAGO_SIN_CONFIRMAR` y
   avisa al cliente, al comercio y a los admins.
4. Confirmado, el pedido sigue el camino de siempre (cocina, flota). Cancelado ya pagado, la
   devolución la hace **el comercio por Yape** y sube el comprobante
   (`POST /merchant/:id/refunds/:refundId/proof`).

Las capturas (`payproof_*`, `refundproof_*`) se sirven **con sesión** y solo a cliente, comercio y
admin; el QR es imagen pública (`merchant-images`). Socket: `merchant:payment:pending` /
`merchant:payment:resolved`.

**Diálogos propios (ciclo 81).** Cero `Alert.alert`: `confirmar()` / `avisar()`
(`store/dialogoStore.ts`, `DialogoHost`) y `elegirImagen()` (`store/elegirImagenStore.ts`,
`ElegirImagenHost`), montados una vez en `App.tsx`. La galería no pide permiso (el selector del
sistema no lo necesita); el de cámara lo dibuja el sistema y, si se niega, la hoja propia ofrece
"Abrir Ajustes".

### Precios con comisión y límites de promociones (2026-11-15)

- **Precio con comisión (A2).** Con Mercado Pago, la app muestra cada precio como `precio / (1 − 0.0413)` y el
  desglose suma la parte fija (S/ 1.18 / 0.9587 ≈ S/ 1.23 por pedido) como "Comisión por pasarela ⓘ". La base
  guarda el precio del local y el cobro sigue siendo `cargoConPasarela` sobre lo que se cobra. QR manual: sin
  comisión. La comisión se calcula **después** de las promociones: una unidad regalada no paga pasarela.
- **Vista previa en el servidor.** `POST /merchants/:id/checkout-preview` corre el mismo cálculo que el checkout
  (`procesarCheckout(..., preview)`) sin crear pedido ni reservar cupos. Devuelve `comida`, `descuento`,
  `comision`, `total`, `lineTotals` y `promotionApplications`. El checkout acepta `expectedFoodTotal` y responde
  409 `total_changed` si el total cambió (por ejemplo, otro cliente tomó el último cupo).
- **Límites (migración 98).** `menu_promotions.redemption_mode` (`LEGACY` | `APPLICATIONS`), `max_per_order`,
  `max_per_customer`; `promo_redemptions.uses`, `released_at`. Las promos nuevas nacen `APPLICATIONS` con 1 por
  pedido y 1 por cliente (`null` = sin límite); las anteriores quedan `LEGACY` y siguen contando pedidos. Un uso
  = un grupo N×M del mismo producto, una unidad descontada (producto/categoría) o un pedido (PEDIDO). El consumo
  sale de la vista `promo_usage`; lo pagado sigue contando aunque se reembolse. El checkout toma
  `pg_advisory_xact_lock` por cada promo del comercio, en orden de id, antes de leer saldos. Detalle en
  [`plan/98-limites-promociones.md`](plan/98-limites-promociones.md); cálculo en `services/promoLimits.ts`.
- **App.** Tocar una promo abre el producto (ITEM) o la carta filtrada; un N×M abre la ficha con la cantidad de
  la oferta si al cliente le queda cupo. La carta de Courier no se cachea: las promos son personales.

### Imagen de la promoción (2026-11-15)

`POST /merchant/:merchantId/promotions/banner` (miembro del comercio, multipart `file`, jpg/png/webp
hasta 3 MB) guarda la imagen en `merchant-images` y devuelve `{ bannerUrl }`; el panel la manda luego
en el POST/PUT de la promo (`bannerUrl: null` la quita). Reemplazarla o borrar la promo borra el
archivo anterior. La app la muestra en el carrusel "Promociones" del inicio (`promotions` de
`/courier/discovery`, todas las vigentes de cualquier alcance), en la ficha del comercio (`promotions`
de `/merchants/:id/menu`) y como foto de la tarjeta en la pantalla Promociones (`promoBannerUrl` de
`/merchants`). `orderPromos` se mantiene por las builds anteriores.

> Los filtros de Comercios y Promociones mandaban `kind=restaurantes` y el backend respondía 400. El
> `kind` va siempre con los valores de `merchants.kind` (`RESTAURANTE`, `BODEGA`, `FARMACIA`,
> `LICORERIA`, `OTRO`).

### Drivers (ciclo 34)
| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | /drivers/:id/profile | JWT | Perfil público: nombre, matrícula, rating, entregas, comentarios — **sin email/teléfono** (PII, ciclo 28); el autor de cada comentario sale como primer nombre + inicial. **2026-11-12:** además `photoFileName`, `memberSince` y `ratingBreakdown` (reseñas de 5 a 1 estrella) para el rediseño de `DriverProfileScreen` |
| GET | /drivers/me/stats | JWT (DRIVER) | Stats del perfil propio (entregas, rating, días activos) + `vehiclePlate` |

### GPS
| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | /gps/online | JWT (DRIVER) | Marcar online + ubicación (real, nunca el centro de Piura) |
| GET | /gps/me | JWT (DRIVER) | Mi disponibilidad — el interruptor la consulta al abrir |
| GET | /gps/drivers | JWT (PLATFORM_ADMIN) | Conductores online con nombre y coordenada exacta |
| GET | /gps/track/:driverId | JWT | Última posición — solo el propio repartidor o su cliente |

**En línea = en turno y con el interruptor encendido (2026-12-01).** Dejar de reportar posición (app
cerrada, pantalla apagada) **ya no** saca de línea: la push de mandado nuevo le llega igual y al abrir
la app reporta. El barrido de `services/presence.ts` (cada minuto) lo saca solo cuando su turno deja de
cubrir la hora actual —salvo con entrega en curso o custodia—, con `driver:offline` (`shift_ended`) y
push. `DRIVER_STALE_MINUTES` (10, variable de entorno) es ahora solo cuán reciente tiene que ser la
posición para **usarla**: puntos cercanos, sugerencias de traspaso, candidatos del admin y ofertar (la
app manda la posición actual y reintenta si estaba vieja). En segundo plano la app reporta cada 60 s
libre y cada 30 s con entrega, aunque esté quieta.

### Offline
| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | /offline/sync | JWT | Sincronizar eventos offline |

### Admin (ciclo 39) — todas exigen `PLATFORM_ADMIN`

La protección va en un solo `router.use('/admin', requireAuth, requireRole('PLATFORM_ADMIN'))` por
archivo, no ruta por ruta: una ruta nueva nace protegida en vez de nacer abierta.

| Método | Ruta | Descripción |
|---|---|---|
| GET | /admin/reports/resumen-diario | `v_resumen_diario`, 90 días |
| GET | /admin/reports/conductores | `v_rendimiento_conductores`. Ciclo 86: devolvía cero filas (filtraba por el cliente); `83_vista_rendimiento_conductores.sql` la arregla |
| GET | /admin/reports/ubicaciones | `v_analisis_ubicaciones` |
| GET | /admin/reports/financiero | `v_flujo_financiero`, 90 días |
| GET | /admin/reports/hora-pico | `v_hora_pico` |
| GET | /admin/reports/demanda-perdida | **`v_demanda_perdida`** — cuándo ampliar la flota (ciclo 38) |
| GET | /admin/reports/cancelados?fecha=AAAA-MM-DD | **2026-12-02:** los cancelados de un día del Resumen, uno por uno (`services/cancelados.ts`): qué pidió, cuánto esperó, ofertas, si eligió repartidor, la nota, la cuenta del cliente (nueva, completados, cancelados) y una `lectura` (`ANTES_DE_PUBLICAR`, `CON_OFERTAS`, `TRAS_ASIGNAR`, `SIN_RESPUESTA`, `SISTEMA`). Mismo día que la tarjeta (`dim_tiempo`, en UTC: empieza a las 19:00 de Lima). En la app, tocar "cancelados" en Resumen abre `CanceladosDelDia` |
| GET | /admin/reports/ofertas | `v_ofertas_resumen` |
| GET | /admin/reports/categorias | `v_categorias_populares` |
| GET | /admin/reports/destinatarios | `v_destinatario_resumen` |
| GET | /admin/reports/auditoria/:orderId | `v_auditoria_pedidos` de un pedido |
| GET | /admin/finance/summary | **Ciclo 86:** los tres bolsillos (repartidores, comercios, plataforma), por método, por día, cancelaciones por motivo y alertas de hoy. `?from&to` (AAAA-MM-DD, Lima; 30 días sin fechas, tope 366) |
| GET | /admin/finance/drivers | Una fila por repartidor: ganado, turno pagado, neto, entregas, km, abandonos, alertas (`paga_y_no_gana`…). `?sort=ganado\|neto\|entregas\|abandonos` |
| GET | /admin/finance/drivers/:id | Lo de la fila + sus entregas, turnos y ganancia por día |
| GET | /admin/finance/merchants | Una fila por comercio: cobrado, neto, reembolsos por bolsillo, cocina real vs prometida, alertas. `?groupBy=group` consolida por grupo |
| GET | /admin/finance/merchants/:id | Lo de la fila + productos más vendidos, por día, por método y reembolsos |
| GET | /admin/orders | Mandados vivos, con `minutos_de_vida` y estado de custodia |
| POST | /admin/orders/:id/cancel | Cancelar uno atascado. Motivo `ADMIN` en el DW. Ciclo 81: `{ reason, fault? }`; si era comida pagada la **reembolsa entera** (`fault` decide quién la absorbe, por defecto `PLATFORM`) |
| GET | /admin/refunds?status= | Ciclo 81: reembolsos de comida (`FAILED` para la bandeja de pendientes) |
| POST | /admin/refunds/:id/retry | Reintentar uno `FAILED` |
| POST | /admin/orders/:id/refunds | Reembolso `TOTAL` o `PARCIAL` (`amount`, `motive` FALTANTE/PRODUCTO_EQUIVOCADO/CALIDAD/OTRO, `fault`) |
| POST | /admin/orders/:id/release | Quitárselo al repartidor sin cancelarlo (reusa `releaseDelivery`) |
| GET | /admin/users | Personas, con entregas, abandonos y calificación |
| POST | /admin/users/:id/suspend | Suspender. Sube `token_version` y suelta su mandado en curso |
| POST | /admin/users/:id/restore | Devolver a `ACTIVE`. NO baja `token_version` |
| GET | /admin/drivers/:id/incidents | Sus abandonos, con el texto que escribió (ciclo 38) |
| POST | /admin/drivers | **Ciclo 85:** alta de repartidor `{ firstName, lastName, email, phone, vehiclePlate?, reason }`. Nace sin contraseña conocida y con `invited_at`; devuelve `invitation: { link, expiresAt, emailSent }` para compartirla. 409 `email_taken` |
| POST | /admin/drivers/:id/invitation | Enlace nuevo (mata el anterior). **Solo con la invitación pendiente**: 409 `already_active` / `not_invited` |
| POST | /admin/users/:id/enable-driver | **Ciclo 89:** habilita como repartidor a un cliente que ya tiene cuenta `{ reason, vehiclePlate?, phone? }`. Conserva contraseña e historial, sin invitación; con la revisión encendida queda en `PENDING_REVIEW`. Audita `DRIVER_ENABLED`. `POST /admin/drivers` con el correo de un cliente responde 409 `cuenta_cliente` con `{ userId, nombre }` para ofrecer esto |
| GET | /admin/documents/pending | Bandeja de revisión |
| POST | /admin/documents/:id/approve | Aprobar. El último **activa la cuenta sola** |
| POST | /admin/documents/:id/reject | Rechazar con motivo → el repartidor pasa a `PENDING_REVIEW` |

> **Alta desde la terminal:** `cd backend && npm run crear-repartidor` (o `-- --api=http://localhost:3000`
> para la base local) pide los datos —obligatorios: correo, nombre, celular y placa— y llama a
> `POST /admin/drivers`; opcionalmente asigna el turno y deja puesta la contraseña. Sin dependencias;
> la sesión de admin sale de `ADMIN_TOKEN` o se pide sin mostrar la contraseña. Ojo con el límite de
> login (10 cada 15 min): varias altas seguidas van en una sola sesión, contestando "sí" a "¿Crear otro?".

> **Toda ruta que escribe exige `reason` de 10-500 caracteres** y deja fila en `admin_audit`. Sin
> excepción: un panel que suspende cuentas y cancela pedidos sin dejar rastro concentra poder sin
> contrapeso.

### Adjuntos del chat (ciclo 41)
| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | /orders/:id/attachments | JWT (participante) | Sube el blob **ya cifrado**. Mismas reglas que escribir un mensaje |
| GET | /attachments/:id | JWT (participante) | Lo sirve como `octet-stream`. A diferencia de subir, funciona con el pedido ya cerrado |

### Reportar y bloquear (ciclo 79)
Lo exige la política de contenido generado por usuarios de Google Play. Reportar y bloquear cuelgan
del pedido: el servidor decide quién es la otra persona. Un bloqueo corta **en los dos sentidos**:
chat (`ChatError 'BLOCKED'`), `GET /orders/available`, `POST /orders/:id/bids` y el anuncio de
mandados nuevos (socket y push). Tablas en `72_reportes_y_bloqueos_chat.sql`.

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | /orders/:id/report | JWT (participante) | `{ reason, details?, messageExcerpt?, alsoBlock? }`. El chat es E2EE: `messageExcerpt` es texto que el teléfono descifró y el usuario decidió mandar. Máx. 10 reportes en 24 h |
| POST | /orders/:id/block | JWT (participante) | Bloquea a la contraparte del pedido |
| DELETE | /users/:id/block | JWT | Deshace un bloqueo **propio** |
| GET | /me/blocks | JWT | A quién bloqueé. Quién me bloqueó no se expone |
| GET | /admin/chat-reports | PLATFORM_ADMIN | Abiertos; `?status=ALL` para todos |
| POST | /admin/chat-reports/:id/resolve | PLATFORM_ADMIN | `{ outcome: RESOLVED\|DISMISSED, note }`. Queda en `admin_audit`. No sanciona: suspender va por `/admin/users/:id/suspend` |

`GET /orders/:id/contact` devuelve además `blocked` y `blockedByMe`.

### Documentos del repartidor (ciclo 39)
| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | /documents/mine | JWT (DRIVER) | Lo suyo, su estado y **qué le falta** |
| POST | /documents | JWT (DRIVER) | Subir (multipart). Licencia y SOAT exigen `expiresAt` |
| GET | /documents/:id/file | JWT (dueño o admin) | Sirve el archivo. Nunca URL pública |

### Turnos del repartidor (ciclo 60)
| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | /driver/shifts/config | JWT | Turnos que se venden y sus precios |
| GET | /driver/shifts/active | JWT (DRIVER) | Mi turno vigente, o el `PENDING` que espera a que venza el actual |
| GET | /driver/shifts/history | JWT (DRIVER) | Lo que compré antes |
| GET | /admin/driver-shifts | JWT (ADMIN) | Suscripciones, con filtros |
| POST | /admin/driver-shifts | JWT (ADMIN) | Asignar turno a un repartidor |
| DELETE | /admin/driver-shifts/:id | JWT (ADMIN) | Cancelarlo |

> Sin turno vigente el repartidor **no puede ponerse en línea** — lo corta `POST /gps/online`.

### Precio sugerido (ciclo 70)
| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | /pricing/quote | JWT | `{pickup, delivery}` → `{ km, piso, sugerido, alto, banda, factor, minutos }` |
| GET | /merchants/:id/fee-suggestion?lat&lng | JWT | Con coordenadas usa la banda; sin ellas, el promedio de la zona |

> **La distancia la decide el servidor.** El piso depende de los kilómetros: si el km lo mandara
> la app sin más, cualquiera bajaría el piso enviando una distancia menor. Se devuelve el `km`
> usado para que el badge muestre ese mismo.
>
> Ciclo 73: la app **sí** manda `routeKm`, la distancia real que OSRM midió para dibujar la ruta
> —la línea recta por un factor se queda corta en Paita—, y el servidor la acota contra la recta
> antes de usarla: piso en la recta, techo en `max(recta × 2.5, recta + 1 km)`.

### Foto de perfil (ciclo 64)
| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | /users/me/photo | JWT | Subir o reemplazar (multipart, ≤2 MB, jpg/png/webp). Borra la anterior **después** del UPDATE |
| DELETE | /users/me/photo | JWT | Quitarla. Vuelven las iniciales |
| GET | /users/:id/photo | JWT | La foto de alguien. Pide sesión: el cliente ve la cara del repartidor que le toca la puerta |

> El nombre lo inventa el servidor (`avatar_<32 hex>.<ext>`) y cambia en cada subida: eso es lo
> que hace que el caché del teléfono no siga mostrando la vieja. **La app no pinta esa URL
> directamente** — `<Image>` no manda cabeceras en Android y volvía 401; se baja con
> `File.downloadFileAsync` a `Paths.cache` y se pinta el archivo local.

### Borrado de cuenta (ciclo 66)
| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | /users/me/deletion | JWT | ¿Puedo borrarla ahora? Devuelve el motivo si no |
| DELETE | /users/me | JWT | Borra los datos personales y deja la fila como lápida |
| GET | /borrar-cuenta | **No** | Página pública con el formulario (requisito de Play) |
| POST | /borrar-cuenta | **No** | Deja la solicitud. No borra nada. 5/15 min por IP |
| GET | /privacidad | **No** | Política de privacidad (ciclo 67) |
| GET | /admin/account-deletions | JWT (ADMIN) | Bandeja de solicitudes de la web |
| POST | /admin/account-deletions/:id/resolve | JWT (ADMIN) | Resolverla. Con `execute: true` borra, y queda en `admin_audit` como `USER_DELETED` |

> **No es un DELETE de la fila.** A `users` la referencian 29 claves foráneas y casi todas son
> NO ACTION a propósito: pedidos, cobros, reembolsos, reclamos y auditoría son registros
> contables y legales. Se anonimiza —correo a `borrado_<id>@cuenta.invalid`, `token_version + 1`
> para matar los JWT— y se conserva la fila. Detalle en [`plan/66-borrado-cuenta.md`](plan/66-borrado-cuenta.md).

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
| `order:fee` | `{ orderId, deliveryFee, timestamp }` | Room `order:{id}` + room `drivers` |
| `order:deleted` | `{ orderId }` | Room `order:{id}` + room `drivers` (cancelada y borrada) |
| `order:new` | Pedido completo, **sin teléfonos** | Room `drivers` (mandado nuevo disponible) |
| `order:taken` | `{ orderId }` | Room `drivers` (ya lo eligieron) |
| `bid:new` | `{ bid }` — oferta completa, **sin teléfono** | Room `order:{id}` (solo el cliente está ahí mientras el pedido no tiene dueño) |
| `bid:gone` | `{ orderId, bidId, reason }` | Room `order:{id}` (sale de la lista del cliente) |
| `bid:accepted` | `{ orderId, bidId, amount, deliveryId }` | `user:{driverId}` (ganó) |
| `bid:rejected` | `{ orderId, bidId, reason }` | `user:{driverId}` (perdió, venció o quedó ocupado) |
| `driver:offline` | `{ reason: 'stale', timestamp }` | `user:{driverId}` (el barrido lo sacó de línea) |
| `order:stale-warning` / `delivery:stale-warning` | `{ orderId, releaseAt, reason: 'sin_avanzar' \| 'offline' }` | Room `order:{id}` / `user:{driverId}` — **2026-11-09:** está por perder el mandado |
| `delivery:released` | `{ orderId, reason }` | `user:{driverId}` — el barrido se lo quitó |
| `order:released` | `{ orderId, reason, isHandoff, releasedCount }` | Room `order:{id}` — **ciclo 38:** volvió a la bolsa; `isHandoff` cambia el mensaje por completo |
| `order:cancelled` | `{ orderId, reason, motivo? }` | Room `order:{id}` — se acabó, **con el motivo**. Va justo antes de `order:deleted`. **2026-12-01:** también a `user:{driverId}` de quien tenía una oferta viva; `motivo` es el que eligió el cliente (nunca 'Problema con el repartidor', 'Otro' ni su texto libre). El repartidor ve 'El cliente canceló el mandado' en vez de que desaparezca |
| `order:handoff-moved` | `{ orderId, latitude, longitude, address }` | `user:{driverId}` que aceptó el relevo (el punto se corrigió) |
| `error` | `{ message }` | Emisor |

**Rooms:** `user:{userId}` (todos), `order:{orderId}` (previa autorización), `drivers` (todo
repartidor conectado). Nada se emite con `io.emit` global: eso llegaba también a los clientes.

Los eventos de oferta van por dos caminos a propósito: el repartidor que ofertó **no entra** en la
room del pedido —`authorizeOrder` no lo deja hasta que se lo asignan—, así que se entera de que ganó
por su room de usuario, sin ver lo que ofertan los demás.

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
  ├─→ API REST ──→ CRUD (create, bids, status)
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
| `POST /orders/:id/bids` | ❌ | Una oferta vive 2 min: encolarla la reenviaría vencida |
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
PENDING_ASSIGNMENT → ASSIGNED → ARRIVED_TO_PICKUP → IN_TRANSIT → DELIVERED → COMPLETED_CONFIRMED
        ↑                ↓            ↓                 ↓
        └────────────────┴────────────┴─────────────────┘   vuelta a la bolsa (ciclo 38)
                                 ↘ CANCELLED
```

**Quién puede qué (ciclo 38).** `canTransition` responde "¿es alcanzable?" y ya no alcanza: los
mismos dos destinos se abren desde estados distintos según quién empuje.

| Desde | El cliente puede | El repartidor puede |
|---|---|---|
| `PENDING_ASSIGNMENT` | cancelar | — |
| `ASSIGNED` | cancelar | **soltar** → vuelve a la bolsa |
| `PICKED_UP` / `IN_TRANSIT` | cancelar **perdiendo el encargo** (D12) | **soltar** → vuelve a la bolsa como RELEVO |
| `DELIVERED` | confirmar | — |

Un repartidor **no** puede cancelar: lo suyo es soltar, que devuelve el mandado a la bolsa con el
paquete todavía en su moto. Por eso son `canClientCancel` y `canDriverRelease`, dos funciones.

- **PENDING_ASSIGNMENT:** Cliente creó, recibiendo ofertas de los repartidores (ciclo 27)
- **ASSIGNED:** El cliente eligió una oferta. `delivery_fee` pasa a ser el monto ofertado, y
  `payments` se ajusta con `priceOrder()`
- **ARRIVED_TO_PICKUP:** Driver llegó al punto de recojo (marca picked_up_at)
- **PICKED_UP:** Orden pasa a este estado automáticamente (no se envía directo)
- **IN_TRANSIT:** Driver va hacia el cliente
- **DELIVERED:** Driver entregó (marca delivered_at)
- **COMPLETED_CONFIRMED:** Cliente confirma → payment se CAPTURA; se archiva snapshot en `order_audit`
- **CANCELLED:** Cualquier parte cancela → se archiva snapshot en `order_audit` (`ORDER_CANCELLED`, con `cancelled_by` y, desde el ciclo 38, `reason_code`), se emite `order:cancelled` y luego `order:deleted`, y la orden **se borra** de la BD (payments, deliveries y order_bids caen por `ON DELETE CASCADE`). Sin gateway no hay reembolso real. Historial (Mis Mandados + Perfil) solo muestra `COMPLETED_CONFIRMED`.

### Ciclo de vida: nada se queda en el aire (ciclo 38)

Antes de este ciclo, un `PENDING_ASSIGNMENT` vivía **para siempre** —había pedidos de 18 días
circulando en la lista de repartidores— y quien aceptaba sin moverse bloqueaba el mandado y su propia
cuenta sin ninguna forma de soltarlo.

**`services/orderSweep.ts`** revisa la publicación cada 5 s y el mantenimiento cada 15 s (en Node y
no en `pg_cron`, porque tiene que hablar por socket) y hace cuatro cosas:

1. **Publica** los mandados cuya ventana de gracia venció (`published_at <= now()`), emitiendo el
   `order:new` y su push. Eso ya no sale de `POST /orders`.
2. **Expira** los pendientes vencidos: `SIN_OFERTAS` si no recibió ninguna, `SIN_ELECCION` si las
   recibió y el cliente no eligió. La diferencia importa: la primera es demanda perdida.
3. **Libera** los asignados muertos, con dos umbrales — al desconectado se le detecta rápido, al que
   sigue en línea se le da margen porque puede estar yendo.
4. **Cierra** las custodias que llevan demasiado esperando relevo (`RELEVO_FALLIDO`).

**El relevo.** Si el repartidor suelta el mandado con el encargo ya recogido, el mandado vuelve a la
bolsa pero **el paquete no**: se congela su última posición en `handoff_lat/lng`, la entrega queda en
`custody_state = 'PENDING_HANDOFF'` y él no puede aceptar otros mandados hasta entregarlo. El
siguiente repartidor ve el punto **difuminado** (`blurCoordinate`, ~275 m) hasta que acepta, y el
encargo cambia de manos con un código de 6 dígitos, igual que la entrega al cliente.

**Frenos de abuso.** `POST /orders` no comprobaba nada: ni cuántos mandados vivos tenía el cliente,
ni con qué frecuencia los cancelaba, ni un rate limit. Ahora hay un tope de mandados activos por cliente (desde el 2026-11-12, **5**, sin contar Courier: `MAX_ACTIVE_ORDERS_PER_CLIENT`), una
ventana de gracia antes de publicar —cancelar dentro no le cuesta nada a nadie—, un freno por
cancelaciones leído de `order_audit` y `orderCreateLimiter`. El freno equivalente para el repartidor
que abandona llegó dos ciclos después (ciclo 43).

> **Desde 2026-11-04** (contra bots, sin castigar al que cambia de idea; todo por variable de entorno):
> gracia de **10 s** (`PUBLISH_DELAY_SECONDS`, desde 2026-11-10; publicación normalmente entre 10 y 15 s), **10 mandados creados por hora** (`ORDER_CREATE_PER_HOUR`)
> y, en vez de la escalera de 24 h (2.ª cancelación del día → 10 min … 4.ª → 24 h), una **ráfaga**: 3
> cancelaciones en 10 min → 15 min desde la última (`CANCEL_BURST_*`), más un **techo diario** de 10 en
> 24 h → 1 h (`CANCEL_DAILY_*`, `0` lo apaga). Solo cuentan los **mandados que llegaron a la flota**
> (`snapshot->>'announced_at'`): antes contaban por error las cancelaciones de la gracia y las de comida
> de Courier sin pagar. La regla es `esperaPorCancelaciones` (pura, `test/frenoCancelaciones.test.ts`).

> **Cuidado con `deliveries`:** desde este ciclo un pedido puede tener VARIAS filas. Toda consulta que
> busque la entrega actual necesita `AND d.released_at IS NULL`. Sin eso devuelve la del repartidor
> que abandonó — o las dos. Se revisaron las 24 que había; las dos excepciones deliberadas son el chat
> (quien tiene el encargo debe poder hablar con el cliente para devolverlo) y el barrido de custodias.

### Fotos por el chat, cifradas (ciclo 41)

El chat es E2EE, así que una foto no puede subirse tal cual sin romper la promesa. Sigue el patrón de
Signal:

1. El teléfono genera una **clave de un solo uso** para ese archivo y lo cifra con ella.
2. Sube el resultado a `POST /orders/:id/attachments`. El servidor guarda **bytes que no puede
   distinguir de ruido** y los sirve como `application/octet-stream`.
3. Manda por el chat un mensaje **normal, cifrado**, cuyo texto es un JSON con `{id, clave, nonce,
   mime}`. Para el servidor es un mensaje más.
4. El receptor descifra el mensaje, baja el blob y lo descifra con esa clave.

**`order_attachments` no tiene `mime_type`, ni dimensiones, ni miniatura**, y es deliberado: todo eso
describe el contenido. Si la tabla lo supiera, el servidor sabría qué hay dentro de algo que se supone
que no puede leer.

**La validación por firmas se hace en los extremos**, nunca en el servidor: antes de cifrar (que lo
elegido sea una imagen) y **después de descifrar** (porque el emisor podría haber metido cualquier
cosa dentro del sobre, y el servidor no pudo mirar). Es la consecuencia lógica del E2EE: si no puede
leer el contenido, tampoco puede protegerte de él.

**Se redimensiona antes de cifrar**, a 1600 px y calidad 0.7 con
`expo-image-manipulator` (nativo: **exige rebuild del dev-client**). Una foto de móvil son 4 MB y
4000 px de ancho, y nada de eso hace falta para leer una dirección escrita a mano. Tiene que ocurrir
antes del cifrado: después son bytes opacos y ya no hay imagen que tocar.

**La foto del encargo** (`usePickupProof`) cierra la fase 7 del ciclo 19, que esperaba desde entonces
a que el chat supiera mandar imágenes. Es **opcional** —la versión vieja bloqueaba el flujo con
`needsPhoto`—, se toma con la **cámara y no la galería** (es prueba de que el encargo está delante
ahora, no de que existe una foto suya en alguna parte) y solo aparece con el encargo ya recogido.
Llega al chat etiquetada, y esa marca viaja dentro del sobre: el servidor no distingue una prueba de
recojo de una foto cualquiera.

> ⚠ **base64 se convierte a mano, y ahí vivió un fallo silencioso.** `expo-file-system` lee y escribe
> en base64; el cifrado trabaja con bytes. `base64ToBytes` calculaba el tamaño con `(largo * 3) / 4`,
> que solo da un entero cuando el largo es múltiplo de 4 — con padding truncaba el array y envenenaba
> los últimos bytes a `0xFF`. Como `detectarImagen` solo mira la cabecera, la foto seguía validando
> como JPEG y se mostraba rota sin que nada avisara.
>
> Lo cubre `mobile/scripts/probar-base64.mjs`, que **lee del fuente real**: romper esas dos funciones
> otra vez hace fallar la prueba. El otro script (`ciclo-completo-adjunto.mjs`) usa `@noble` directo y
> nunca las toca — probaba el viaje por el servidor, no el pipeline del teléfono.

**El tope de 20 adjuntos por pedido se cuenta bajo `pg_advisory_xact_lock`** sobre el id del PEDIDO.
Contar y luego insertar en dos consultas sueltas es una carrera: dos subidas a la vez leen 19 y pasan
las dos. El lock es del pedido y no del usuario porque lo que se protege es el tope de ese chat, y
los dos participantes compiten por él.

**Purga a los 7 días del cierre** del mandado, con `purge-chat` en pg_cron — que de paso cierra la
purga de `order_messages` que el ciclo 15 dejó sin programar. El SQL borra filas y devuelve los
nombres; los archivos los quita `attachmentSweep` en Node, que compara disco contra tabla en vez de
fiarse de esa lista: así recoge también los huérfanos de una subida que falló a medias.

### La entrega en cuatro pasos (2026-11-09)

El repartidor avanza **deslizando** (`components/SlideToConfirm.tsx`), no tocando: un toque en falso
con el teléfono en el soporte marcaba "llegué" sin haber llegado. `ActiveDeliveryScreen` muestra solo
lo del tramo en curso:

| Paso | Fase (`faseDeEntrega`) | Mapa | Contactos | Desliza para |
|---|---|---|---|---|
| 1 | `AL_RECOJO` (`ASSIGNED`) | solo el paquete y la ruta hasta él | ninguno: se habilitan al llegar | `ARRIVED_TO_PICKUP` |
| 2 | `EN_RECOJO` (`PICKED_UP`) | igual | quien entrega (`senderPhone`) + chat con el cliente | `IN_TRANSIT` |
| 3 | `A_LA_ENTREGA` (`IN_TRANSIT`) | solo la bandera y la ruta a la entrega | quien recibe (si es otra persona) + cliente | `ARRIVED_TO_DROPOFF` |
| 4 | `EN_ENTREGA` (`driverAtDropoff`) | igual | igual | `DELIVERED`, bloqueado hasta validar el código |

- **El mapa es uno solo**: `hooks/useRutaDelMandado.ts` lo arma igual para el repartidor y para el
  seguimiento del cliente. Google Maps / Waze reciben solo el destino del tramo y salen de donde está
  el teléfono.
- **El código de entrega se genera recién con `driverAtDropoff`** (`DeliveryCodeCard`). Validarlo ya
  no entrega solo: después hay que deslizar "Terminar mandado". La restricción es de la app, no del
  servidor, para no romper repartidores con una build anterior (que nunca mandan `ARRIVED_TO_DROPOFF`):
  **repartidor y cliente necesitan la build nueva a la vez**.
- **El código validado es la confirmación del cliente (2026-11-12).** Terminar la entrega ya no la deja
  en `DELIVERED` esperando el botón "Confirmar": pasa directo a `COMPLETED_CONFIRMED` (pago, auditoría
  y avisos en `services/cierreEntrega.ts`, que usan la ruta online, la cola offline y el barrido). Si el
  repartidor no desliza, `orderSweep` la cierra sola a los `DELIVERY_AUTO_CLOSE_MINUTES` (5) de
  validado el código; sin código, nunca. Al validar sale `order:delivery-code-verified` y el cliente ve
  "Código correcto"; al cerrarse le llegan el choque de manos y la calificación sin tocar nada. Los
  `DELIVERED` anteriores se autoconfirman a las `MERCHANT_AUTO_CONFIRM_HOURS` (2), ahora también los
  mandados. Prueba: `test/cierreEntrega.test.ts`.
- Si el barrido le quita el mandado (`order:taken` a su room), la pantalla se vacía y avisa. Antes
  quedaba una "Entrega activa" que en el servidor ya era de nadie.
- Courier usa la misma pantalla del repartidor. Su seguimiento (`CourierTrackingScreen`) también reutiliza `useRutaDelMandado`: ruta al recojo primero y ruta a la entrega después.

**Solo se quita el mandado a quien no avanza (2026-11-12, migración 92).** El plazo de llegada
(`deliveries.arrive_by`, sale como `arriveBy`) se calcula con la distancia del repartidor al recojo al
asignarse (`ASSIGNED_ETA_*`: línea recta × `ROAD_FACTOR` a 20 km/h + 3 min, entre 5 y 30); sin GPS
queda `ASSIGNED_STALE_MINUTES` (12). **Pasar el plazo no quita el mandado**: `registrarAvance` (en
`orderSweep`) anota cada acercamiento de ≥ `ASSIGNED_PROGRESS_METERS` (100) en `progress_at`, y solo se
libera si, pasado el plazo, lleva `ASSIGNED_NO_PROGRESS_MINUTES` (4) sin acercarse (5 en la puerta).
Alejarse sube la marca sin tocar el reloj. En Courier, dentro del radio del local no se libera nunca:
espera a que el comercio ingrese el código. Sin GPS, la regla de siempre. `releaseAt` / `releaseWarnAt`
ahora solo existen con aviso (`stale_release_at`); volver a acercarse lo retira (`order:stale-cleared`
/ `delivery:stale-cleared`). En la app: "Vas con demora" en ámbar, rojo solo con aviso.

**Aviso antes de quitar el mandado.** Antes el barrido le quitaba el mandado a quien no llegaba al recojo
en `ASSIGNED_STALE_MINUTES` (12) o dejaba de reportar GPS, sin avisar a nadie. Ahora:

- El pedido trae `arriveBy` mientras está `ASSIGNED`, y `releaseAt` / `releaseWarnAt` solo si se le
  avisó que no avanza.
- `avisarAsignadosLentos` (en `orderSweep`) avisa **una vez por racha** (`deliveries.stale_warned_at`,
  migración 89), `ASSIGNED_NO_PROGRESS_WARN_MINUTES` (2) antes de liberarlo, o a los
  `ASSIGNED_OFFLINE_WARN_MINUTES` (2) sin GPS: socket `delivery:stale-warning` al repartidor y `order:stale-warning` al cliente, y push a
  los dos.
- **Sin GPS, 5 min de cuenta regresiva (2026-12-05, migración 103).** Tras el aviso corren
  `ASSIGNED_OFFLINE_COUNTDOWN_MINUTES` (5): se libera a los 7 min del último GPS, y el plazo de llegada
  ya no lo acorta (antes, con el plazo vencido, se lo quitaban en el mismo momento del aviso).
  `recordarAsignadosLentos` le manda al repartidor "te quedan 3 min" y "te queda 1 min" (push y socket,
  uno por umbral, `deliveries.stale_reminded_min`), también en el caso "no avanzas". Si el GPS vuelve,
  `retirarAvisosDeGps` borra el aviso de ubicación (`stale_reason = 'offline'`) y emite `stale-cleared`.
  `ASSIGNED_OFFLINE_GRACE_MINUTES` ya no se lee del entorno.
- Al quitárselo: push al repartidor y socket `delivery:released` a su room. **No usar `order:taken`
  para eso**: también le llega al repartidor que acaba de ganar el mandado.
- En pantalla: `AvisoPlazoRepartidor` (cuenta regresiva; roja si no hay GPS, se acaba el tiempo o lleva
  2 min quieto lejos del recojo) y `AvisoReemplazoCliente` en el seguimiento (`components/AvisoPlazo.tsx`).
  El aviso de "cambiamos de repartidor" (`order:released`) lo da `useAppNotifications`, esté donde esté
  el cliente.

### Pulido del mandado (2026-11-09, segunda tanda)

- **Hojas con salida suave (`components/HojaModal.tsx`).** `<Modal transparent animationType="slide">`
  deslizaba el fondo oscuro pegado a la hoja, y las hojas montadas con `visible` fijo desaparecían de
  golpe. `HojaModal` anima por separado: el fondo hace fundido y la hoja se desliza, y sigue montado
  hasta terminar la salida. **Toda hoja inferior nueva va con `HojaModal`**, y su hijo NO pinta
  `Colors.overlay` (el fondo lo pone el componente). Las que reciben el pedido por prop
  (`BidSheet`, `OrderActionsSheet`, `SolicitudSheet`) guardan el último para que no se vacíen al salir.
- **Choque de manos al terminar (`ChoqueDeManos`).** El repartidor lo ve al entregar y vuelve a su
  inicio; el cliente al confirmar, después califica y vuelve al mapa.
- **Historial del repartidor**: `GET /orders/driver/history` (lo que entregó él, de 30 en 30 con
  `?before=`) y `screens/driver/HistoryScreen.tsx` en su menú. Usa `RowListSkeleton`.
- **Contacto desde el paso 1**: llamar, WhatsApp y chat con el cliente desde que acepta. El teléfono de
  quien entrega sigue saliendo al llegar al recojo.
- **Foto del repartidor para el cliente**: las ofertas traen `driverPhotoFileName`, `driverRating` y
  `driverRatingCount`; el pedido, `driverPhotoFileName`; `GET /orders/:id/contact`, `photoFileName`
  de la contraparte. Se pinta con `UserAvatar`.
- **Ofertas arriba (`OfertasArriba`)**: entran por arriba sobre el mapa, la más nueva primero, con
  Rechazar / Aceptar y un scroll discreto en el alto que deja la hoja. La hoja de espera se queda con
  ruta, tarifa y "aceptar automáticamente". Al llegar la primera oferta la hoja **baja** a su
  posición mínima (24 %, se ve el título) para no taparlas, y se sube con el dedo. Rechazar llama a
  `POST /orders/:id/bids/:bidId/reject`: al repartidor le llega `bid:rejected` con `client_rejected`
  en el acto. `OfertaEntranteSheet` y Courier siguen con `BidRow`.
- **"Sin conexión" ya no es solo NetInfo** (`useNetworkStatus`): cuenta como conectado si NetInfo lo
  dice o si el socket está conectado, y el corte se da por bueno tras 3 s. NetInfo se quedaba en "sin
  red" en el simulador mientras llegaban mandados.
- **SOS (`components/Sos.tsx`)** en el mapa de la entrega (repartidor) y del seguimiento (cliente):
  números por región según dónde está la persona (`backend/src/config/sos.ts`: Paita, Sullana y
  Piura; variables `SOS_<REGION>_<SERVICIO>`, `SOS_NACIONAL_<SERVICIO>`, `SOS_SOPORTE`; ver
  `.env.example`). Al llamar se registra en `sos_alertas` (migración 90) y se avisa a los admins.
- **Cancelar con freno (`CancelarMandadoSheet`)**: motivo obligatorio (detalle si es "otro" o un
  problema con el repartidor) y escribir CANCELAR. Va en el seguimiento, en la espera del mapa y en
  "Mis mandados". El motivo viaja como `cancelMotivo` / `cancelNotas` y queda en `orders.cancel_notes`
  (y en el snapshot de `order_audit`); `cancel_reason_code` no cambia porque es FK del DW. Con el
  repartidor en el recojo o con el encargo, la hoja recuerda la cláusula 5 y al repartidor le sale un
  diálogo: puede quedarse con el encargo o desecharlo (`order:cancelled`, también a `user:{driverId}`).

### Splash animado y escenas de iOS 27 (2026-11-03)

**Splash.** Desde la 1.0.2 (2026-11-30) es un **video**: `mobile/assets/splash/splash.mp4`
(720×1560, 60 fps, 5,2 s, ~470 KB), grabado cuadro por cuadro desde `docs/splash/splash_mandaditos.html`
(la referencia exacta: moto por la avenida, zoom en la recta final y logo) con
`docs/splash/render-video.mjs`. Si cambia el diseño se edita el HTML y se vuelve a grabar. Antes era
la escena en react-native-svg + Reanimated, que en Android redibujaba todo en cada cuadro del zoom.
`AnimatedSplash.tsx` lo reproduce con `expo-video` (sin audio, `mixWithOthers`, `textureView` en
Android para que el fundido se vea), **encima** de la app, que arranca debajo en paralelo; se va con
un fundido cuando terminaron el video y `restoreSession`. El splash nativo es blanco y se suelta con
el primer cuadro (también blanco). Sin primer cuadro en 2,5 s, con error o con "reducir movimiento":
logo y frase quietos. Al terminar, el video se cambia por su último cuadro (`splash_final.png`) y se funde esa imagen: el `textureView` se fundía a negro.

**Escenas.** iOS 27 aborta al arrancar a toda app sin ciclo de vida por escenas
(`_UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption`), y la plantilla de Expo SDK 56 no
lo trae. Lo pone `mobile/plugins/ios-scene-lifecycle` en cada prebuild: escena en `Info.plist`,
`SceneDelegate.swift` (crea la ventana, arranca React Native y le reenvía enlaces y ciclo de vida al
AppDelegate) y quita la ventana del AppDelegate. **Al subir a SDK 58**, que lo trae de fábrica
(`ExpoAppSceneDelegate`), el plugin sobra: quitarlo de `app.json`.

### Pantalla de carga tras autenticar (2026-11-04)

**Pantalla de carga o skeleton: lo decide [`docs/loading_states_policy.md`](docs/loading_states_policy.md).**
La regla corta: si el destino tiene skeleton, no va la pantalla de carga. Diseño en
`docs/carga_handoff/` (SPEC + referencias HTML).

- **Cuándo sale:** solo entre `abrirSesion()` (login con correo, Google, vincular Google y la verificación
  del código del registro) y el **mapa del cliente**. `abrirSesion` enciende `usePostAuthStore.pending` antes
  de poner el usuario, y el `RootNavigator` monta `PostAuthLoading` en lugar de `ClientTabs`. Repartidor,
  comercio y admin no la ven: sus portadas tienen skeleton. Restaurar la sesión tampoco: eso es del splash.
- **Qué carga** (`screens/loading/PostAuthLoadingScreen.tsx`, en paralelo): los pedidos
  (`orderStore.preloadOrders`, deja `ordersFetchedAt` y el drawer no los vuelve a pedir) y la ubicación
  **solo si el permiso ya estaba dado** (`precalentarUbicacion`, tope de 2 s). El orquestador
  (`services/postAuthBootstrap.ts`) reintenta solo; a los 8 s o agotados los reintentos muestra "tarda más
  de lo normal" con Reintentar; un 401/403 cierra la sesión.
- **Movimiento:** un solo reloj (`useFrameCallback`) en el hilo de UI y funciones puras en
  `loadingMotion.ts`. Respeta "reducir movimiento" y se pausa en segundo plano. Tiempos y medidas en
  `loadingConfig.ts`.
- **Pruebas:** `cd mobile && npx tsx scripts/probar-carga.ts` (motor y orquestador con reloj falso).

### Navegación externa: Google Maps y Waze (ciclo 40)

`utils/externalNavigation.ts` abre la navegación paso a paso en la app que el repartidor prefiera. Se
pregunta **una vez** y se recuerda en AsyncStorage; se cambia desde su perfil.

| App | Enlace |
|---|---|
| Waze | `https://waze.com/ul?ll=LAT,LNG&navigate=yes` |
| Google Maps | `https://www.google.com/maps/dir/?api=1&destination=LAT,LNG&travelmode=driving` |
| Google Maps (Android, directo) | `google.navigation:q=LAT,LNG&mode=d` — salta la previsualización |

**Por qué enlaces universales y no `waze://`.** Un `https` lo resuelve el sistema: abre la app si está
instalada y la web si no. Un esquema propio obliga a saber de antemano si la app existe, y en
**Android 11+ `canOpenURL` devuelve `false` para apps no declaradas** en `<queries>` del manifest —
que en Expo exige un config plugin con `withAndroidManifest` y **un rebuild del dev-client**.

Por eso el selector muestra las dos opciones sin comprobar nada: si Waze no está, el enlace abre su
web, que es un rodeo y no un callejón. Si algún día se quiere ocultar la que no esté instalada, hace
falta el config plugin (Android) más `ios.infoPlist.LSApplicationQueriesSchemes` (iOS).

`google.navigation:` se intenta con `try/catch` y no con `canOpenURL`, por lo mismo: en Android 11+
la comprobación fallaría aunque Maps esté instalado, y se perdería el modo directo.

### El panel de administración (ciclo 39)

Un `PLATFORM_ADMIN` entra a **`AdminTabs`**, su propio navegador. Antes caía en el `else` de
`RootNavigator` y veía la app de CLIENTE: un mapa vacío pidiéndole crear un mandado, porque
`/orders` filtra por `client_id` y un admin no tiene ninguno.

**Cuatro pestañas:** Resumen (KPIs del día y demanda perdida por hora), Mandados (los vivos, con los
de más de 45 min marcados), Personas (entregas contra abandonos, y el texto de cada percance) y
Documentos (bandeja de revisión).

**Los tres estados de cuenta** y qué significan de verdad:

| Estado | Entra a la app | Se pone en línea | Cómo se sale |
|---|---|---|---|
| `ACTIVE` | sí | sí | — |
| `PENDING_REVIEW` | **sí** | no | Aprobando sus cuatro documentos (se activa sola) |
| `SUSPENDED` | **no** | no | Solo un admin, con motivo |

`PENDING_REVIEW` entra a propósito: le falta un papel, no está castigado, y necesita poder subirlo.
Lo corta `POST /gps/online`, y solo al ENTRAR en línea — dejar a alguien atrapado en línea porque se
le venció el SOAT sería absurdo.

**Suspender corta de verdad**, en tres capas: `requireAuth` responde 403 (no 401 — la sesión vale, lo
que no vale es la cuenta, y con 401 la app entraría en bucle renovando), el socket rechaza la
conexión, y el login ni siquiera emite token. Además sube `token_version`, el mecanismo del ciclo 31.
Restaurar **no** lo baja: eso reviviría sesiones viejas, incluida la que motivó la suspensión.

**`DRIVER_REQUIRES_REVIEW`** decide si un repartidor nuevo nace en revisión. Apagada en desarrollo,
**en producción va encendida**: con ella apagada, cualquiera que se registre puede repartir sin haber
presentado un solo papel. Los clientes nacen `ACTIVE` siempre.

**`documentSweep`** corre cada hora y al arrancar: manda a `PENDING_REVIEW` a quien se le venció algo
y lo saca de línea en el momento, y avisa siete días antes de cada vencimiento.

### Sanciones con plazo (ciclo 43)

Tres frenos que eran **esperas sin final**, y ahora tienen fecha de fin. Ver `plan/43`.

**El repartidor que abandona paga cooldown.** El ciclo 38 frenó al cliente que crea y cancela en
cadena y se olvidó del otro lado: `abandonos` se contaba, se guardaba, se pintaba en el panel y **no
disparaba nada**. Ahora `puedeOfertar()` lo frena antes de `placeBid`, con escalones de
`[0, 15, 60, 240]` minutos y ventana de 24 h, de la misma forma que el del cliente. Más altos que los
suyos porque el daño es mayor: cancelar antes de publicar no le cuesta nada a nadie; abandonar a
medias deja a un cliente esperando con su encargo en la moto de otro.

**Desaparecer pesa el doble que avisar.** `DRIVER_PERCANCE` (lo soltó él, con motivo y texto) pesa 1;
`DRIVER_INACTIVO` (se lo quitó el barrido tras hasta 12 min de mandado muerto) pesa 2. Si pesaran
igual, **avisar sería la opción tonta** — saldría más barato desaparecer. `ADMIN` no cuenta: esa
decisión fue de una persona y su sanción va aparte.

**La suspensión ya no es solo perpetua.** `users.suspended_until` y tres tramos: 24 h (falta leve),
7 días (reincidencia o incidente con el encargo) e indefinida (robo, agresión, documentos falsos). El
campo **no tiene valor por defecto** en ninguno de los dos lados: la pena más dura no puede ser lo que
sale de omitir un campo. Antes, siendo la perpetua la única disponible, lo que pasaba es que las
faltas leves no se sancionaban.

> El vencimiento se comprueba en `checkSession` **además** del barrido de cada minuto. Si el proceso
> estuvo caído, seguir bloqueado tras cumplir el plazo convertiría un fallo nuestro en una sanción
> suya. El login además limpia la fila en el momento; el refresh no escribe.

> ⚠ Restaurar tiene que limpiar `suspended_until`. El CHECK `users_suspension_coherente` impide que
> una cuenta activa conserve fecha de fin, así que olvidarlo hace fallar la restauración entera.

**El admin recibe push.** `notifyAdmins()` busca por rol —quién es admin cambia sin que el código se
entere— y excluye a los suspendidos. Cuatro avisos: documento nuevo en la bandeja, bandeja atrasada
(>24 h, máximo uno cada 6 h), abandonos en cadena, y suspensión cumplida. El de abandonos no sirve
para actuar rápido —el cooldown ya frena solo—: sirve para que **alguien mire**, que es una
conversación que tiene que tener una persona.

**`sanction_log`** guarda cada rechazo de un freno automático; las que decide una persona siguen en
`admin_audit`. Se escribe cuando el freno **rebota**, no cuando se calcula: lo reconstruible tiene que
ser el efecto, y recalcularlo después daría otro número porque la ventana de 24 h se mueve sola.

> ⚠ `order_audit.created_at` es `timestamp` **sin zona**: toda comparación lleva `AT TIME ZONE 'UTC'`.
> Sin eso, en Perú (UTC-5) la ventana se corre cinco horas. Mismo fallo que costó arreglar en el
> ciclo 38.

**Dos arreglos de rate limit que salieron de la misma revisión:**

- **`writeLimiter` nunca estuvo montado.** Exportado desde que se creó y usado por ningún router: los
  120/min de su documentación no existían. Ahora va en `index.ts` sobre los métodos que escriben.
  Cuenta **por IP** —corre antes de `requireAuth`, así que `req.user` no existe todavía—, y por eso
  subió a 240: en Paita se comparte salida móvil y un tope para una persona se agota entre siete.
- **El registro compartía contador con el login.** Ahora `registerLimiter` va a 5/hora (crear cuentas
  es raro y caro de deshacer) y el login se queda con 10/15 min (equivocarse es común y no deja nada).

---

### Flota chica: el cooldown por abandonos se puede apagar (ciclo 92)

Con pocos repartidores (hoy 4) la escalera de arriba le quita capacidad a quien más hace falta, y a
esa escala se controla hablando con ellos y mirando los tiempos. **`DRIVER_ABANDON_COOLDOWN_ENABLED`**
(`true` para encender; **apagada por defecto**). Apagada, `puedeOfertar` responde `ok` sin consultar
nada. No cambia lo demás: los abandonos se siguen guardando en `order_audit` con su peso, el panel
los sigue mostrando y el barrido sigue liberando los mandados muertos (la regla de pesos y de los
12 minutos no se tocó). Se enciende cuando la flota sea lo bastante grande como para que el abuso de
varios se note. Un repartidor sigue sin poder llevar más de un mandado a la vez.

### Traspasos, urgencia, asignación del admin y pedido rápido (plan 93)

Ver [`plan/93-traspaso-sugerido-y-pedido-rapido.md`](plan/93-traspaso-sugerido-y-pedido-rapido.md).

- **Soltar anula el código de recojo** sin verificar (`releaseDelivery`): era del pedido, no de quien
  lo pidió, y el que se iba podía usarlo en el local. El de entrega vive en `orders` y no se toca.
- **Pedido rápido** (`QUICK_ORDER_AUTO_READY`, activo por defecto): un comercio `immediate_dispatch`
  pasa a `READY` solo al confirmarse el pago (`anunciarPedidoPagado`) y el cliente pone la dirección
  sin esperar al local. `merchant_orders.ready_auto` (migración 93) lo marca para que Finanzas no lo
  cuente como cocina. El catálogo muestra 0 min ("Sin espera") y la app no dice "En preparación"
  (`quickOrder`). Restaurantes sin cambios.
- **Urgente** (`orders.urgent_at`, migración 94): un traspaso que ningún repartidor cercano tomó (o
  sin nadie libre a quién sugerirlo) va primero en la bolsa con la etiqueta URGENTE y avisa a los admins
  (`order_urgent`). Se limpia al asignarse. **No vence a los 10 min** como un pendiente normal: tiene su
  propio plazo, `ORDER_URGENT_TTL_MINUTES` (30) desde que quedó urgente, para que el admin alcance a
  coordinar. Mientras un mandado está sugerido a alguien tampoco vence.
- **Tres formas de asignar, una sola función.** `asignarEnTransaccion` (en `services/bids.ts`) es el
  núcleo que antes era `acceptBid`; la usan el cliente (oferta), el admin y la sugerencia. Los avisos
  comunes viven en `avisarAsignacion` (`services/asignacion.ts`). Al repartidor le llega
  `bid:accepted` si vino de una oferta y `delivery:assigned` si no.
- **Admin asigna** (`POST /admin/orders/:id/assign { driverId, reason }`, audita `ORDER_ASSIGNED`)
  tras coordinar con el repartidor fuera de la app. `GET /admin/orders/:id/candidates` lista solo a
  quienes la asignación aceptaría, del más cercano al más lejano (`services/candidatos.ts`). En la
  app: chip "Urgentes" y botón "Asignar" en `MandadosScreen`.
- **Sugerencia al más cercano**, siempre activa (sin interruptor: es cómo funciona el traspaso). Se
  ajusta con `SUGGEST_MAX_CANDIDATES` 3, `SUGGEST_WINDOW_SECONDS` 60 y `SUGGEST_RADIUS_KM` 5. Al soltar se reserva la primera **en la misma
  transacción** (`order_suggestions`, migración 95, una `PENDING` por pedido). Mientras está
  `PENDING` el pedido no se anuncia, no sale en la bolsa de otros y `placeBid` lo rechaza. Aceptar
  asigna directo a la tarifa publicada; "No puedo" o vencer pasa al siguiente
  (`escalarSugerencias`, ciclo de 5 s); sin nadie más, urgente. En la app: `SugerenciaSheet`.
- Pruebas: `traspasoCodigos`, `pedidoRapido`, `asignacionAdmin`, `sugerencias`, y `courierStages`.

### Turnos del repartidor (ciclos 60-61)

El repartidor compra acceso a un turno —`MORNING`, `NIGHT` o `BOTH`— y **sin turno vigente no
puede ponerse en línea**. El corte está en `POST /gps/online`, no en la pantalla: apagarlo solo
en la app dejaría la puerta abierta a cualquiera que hable directo con la API.

El ciclo 61 agregó el estado `PENDING`: se puede comprar el turno de noche mientras todavía corre
el de día, y se activa solo cuando el actual vence. Lo asigna el admin desde el panel; la compra
directa desde la app todavía no existe.

### Courier: cocina primero; destino y negociación después (2026-11-11)

El checkout móvil cobra solo los productos y **omite dirección de entrega**. El mismo pedido
nace `PREPARING`, con `courier_delivery_pending = true` y destino NULL; recojo y descripción salen
del negocio y del carrito. Migración: `91_courier_destino_despues_de_cocina.sql`.

La cocina conserva sus estados reales: `PREPARING`, `READY`, `PICKED_UP`, `FAILED`, `CANCELLED`.
Al marcar `READY`, se notifica al cliente por push y socket, pero no se publica a la flota mientras
falte destino. En seguimiento se muestran cocina y reparto por separado: la preparación termina
en «Listo para recoger». Una vez elegido el repartidor se reutiliza `DeliveryStepIndicator` con
los pasos Asignado → En el punto → En camino → Entregado; `config/deliveryProgress.ts` comparte
los pasos y su conversión desde el estado del pedido. `GET /orders/:id` incluye el estado real de
cocina (`merchantStatus`), también cuando aún falta confirmar el destino.

`CourierDeliveryScreen` reutiliza `CenterPinMap`, `AutocompleteInput`, `FeeNegotiator`, `BidRow`,
`useOrderBids` y los mismos endpoints de ofertas de Mandaditos. El cliente confirma el destino y
**ofrece su tarifa** (mínimo S/3; sugerencia referencial). `POST /orders/:id/courier-delivery`
valida dueño, comida pagada, cocina lista y cobertura; actualiza el mismo pedido y su pago de
reparto en una transacción y recién lo pasa a `PENDING_ASSIGNMENT`. El cargo de comida no cambia.
Los repartidores aceptan el precio o contraofertan; el cliente elige o rechaza. Sin ofertas, puede
ajustar su tarifa mediante `PUT /orders/:id/fee`. La entrega usa los estados y códigos ya existentes.

Los pedidos anteriores conservan su destino y comportamiento; el despacho inmediato descrito
abajo se mantiene para esa compatibilidad. Un checkout nuevo sin destino espera siempre `READY`,
incluso si el comercio tiene `immediate_dispatch`. No se crea otro mandado ni se vuelve a cobrar.

### Pedido rápido: el comercio sin cocina no hace esperar (ciclo 63)

En Courier el pedido nacía en `PREPARING` y solo salía a la flota cuando el comercio lo marcaba
listo. Para un restaurante es correcto —la comida se enfría en la moto—, pero una farmacia o una
licorería no preparan nada: baja el producto de la estantería y lo embolsa. Ahí el cliente
esperaba **dos tramos en serie** donde debía haber uno.

`merchants.immediate_dispatch` decide, y se siembra por rubro al crear el comercio
(`despachoInmediatoPorRubro`: todo lo que no sea `RESTAURANTE`). En pedidos anteriores que ya aportan destino, con él en `true` el pedido nace
publicado y la flota lo ve al pagarse mientras el comercio embolsa.

> La regla vive en TypeScript y viaja como un parámetro más del INSERT. Calcularla dentro del
> `VALUES` con `$2 <> 'RESTAURANTE'` hacía que Postgres dedujera dos tipos para el mismo
> parámetro y rechazara la consulta con **42P08**: crear cualquier comercio devolvía 500, y en
> SQL plano no se reproducía porque ahí los valores son literales.

Detalle en [`plan/63-pedido-rapido.md`](plan/63-pedido-rapido.md).

### Precio sugerido por distancia y hora (ciclo 70)

`DEFAULT_FEE` era un número fijo: 600 metros y 6 kilómetros arrancaban los dos en S/ 5. En
Courier era el promedio de lo aceptado cerca del comercio, que cobraba lo mismo por tres cuadras
que por medio pueblo.

`bandaDeTarifa(km, cuando)` en `config/pricing.ts` devuelve **tres números**: piso —debajo el
repartidor pone plata—, sugerido, y el umbral desde el que la app avisa que está ofreciendo más
de lo normal. Ninguno bloquea: el mínimo duro sigue siendo `MIN_FEE`.

**Factor horario** con los cortes de los turnos: 1.00 diurno, 1.15 de 18:00 a 23:00, 1.30 de
madrugada. Multiplica también al piso — si subiera solo la sugerencia, un precio nocturno
correcto quedaría marcado como "más de lo normal". La hora se evalúa con `Intl` en
`America/Lima`, no con `getHours()`: el servidor corre en UTC.

No hay multiplicador por demanda, a propósito: un *surge* es opaco y en un mercado del tamaño de
Paita se dispararía por ruido. Un factor fijo y publicado se puede anticipar.

Los parámetros (`FEE_BASE`, `FEE_PER_KM`, `FLOOR_*`, `HIGH_FACTOR`, `ROAD_FACTOR`, los factores
horarios) son variables de entorno: recalibrar no necesita publicar la app.

**Desde el 2026-11-12 el costo por km sale de sus partes**: `PRECIO_GALON` (20.30) / `KM_POR_GALON`
(110) + `MANTENIMIENTO_POR_KM` (0.15), por `FACTOR_TRAMO_MUERTO` (1.5), más `TIEMPO_POR_KM` (0.50) da el
piso por km; el sugerido es eso por `MARGEN_SUGERIDO` (1.25). Si sube la gasolina basta con cambiar
`PRECIO_GALON` en Railway. `FLOOR_PER_KM` / `FEE_PER_KM` en el entorno siguen mandando si están puestos. El razonamiento de
cada uno y las fuentes están en [`plan/70-precio-por-distancia.md`](plan/70-precio-por-distancia.md).

### Foto de perfil (ciclo 64)

`users.photo_file_name`, servida por `GET /users/:id/photo` **con sesión**. No se monta
`express.static`: el ciclo 28 lo retiró y dejó escrito que no se vuelva a montar.

Se ve en el perfil (cliente y repartidor), en el sidebar de todos los roles **menos admin** —su
cuenta es un rol operativo, no una persona a la que reconocer en la calle— y en las portadas de
cliente, repartidor, Courier y comercio.

**Dos trampas de Expo 56**, las dos documentadas en [`plan/64-foto-perfil.md`](plan/64-foto-perfil.md):

- El `fetch` global es el de Expo desde SDK 54 y arma el multipart leyendo `Blob`/`File`. El
  `{ uri, name, type }` de React Native tira `Unsupported FormDataPart implementation`. Se
  adjunta `new File(uri)` de `expo-file-system`. Ya corregido en todas las subidas:
  `profilePhotoService`, `attachmentService`, `orderService.uploadDocument` y `uploadReceipt`.
- `<Image source={{ uri, headers }}>` no manda las cabeceras en Android: 401. La foto se baja con
  `File.downloadFileAsync` a `Paths.cache` y se pinta el archivo local.

### Borrado de cuenta y política de privacidad (ciclos 66-67)

Los dos requisitos de Google Play que bloqueaban el envío. Ver
[`plan/66-borrado-cuenta.md`](plan/66-borrado-cuenta.md) y
[`plan/67-privacidad-y-retencion.md`](plan/67-privacidad-y-retencion.md).

- **En la app:** Perfil → "Eliminar mi cuenta", con dos confirmaciones. No se puede con un pedido
  o entrega en curso, un reembolso en trámite, un reclamo abierto, ni desde una cuenta de comercio
  o de administración.
- **En la web:** `/borrar-cuenta` deja una solicitud que resuelve el panel. Ejecutar el borrado
  con solo escribir un correo sería regalar la cuenta ajena.
- **`/privacidad`** está escrita contra lo que el código hace: cada dato que nombra existe en una
  tabla y cada plazo lo cumple un barrido o una ley. **No está revisada por un abogado.**
- **El rastro de ubicación caduca a los 90 días** (`gpsRetentionSweep`). Antes no caducaba nunca,
  y "para siempre" es lo que un revisor marca cuando la app declara ubicación precisa. La
  constante se importa desde la página: si cambia el número, la política cambia sola.

### Las ofertas llegan aunque no estés mirando (ciclos 68-69)

`bid:new` se emite **solo a la room `order:<id>`**, y hasta el ciclo 68 la única que se unía era
la pantalla de seguimiento. Quien pagaba y volvía a la portada no veía nada — ni la lista ni el
toast global, que escucha ese mismo evento por ese mismo socket. La oferta vencía sola.

- **Ciclo 68:** `trackingSocket` recuerda a qué pedidos sigue y los reengancha al reconectar (el
  servidor no recuerda las rooms: es otro socket). `useSeguirMisPedidos`, en el `RootNavigator`,
  entra a las de todos los pedidos abiertos al arrancar y al volver del segundo plano.
- **Ciclo 69:** `OfertaEntranteSheet` planta la oferta sobre cualquier pantalla y deja elegir ahí
  mismo, estilo inDrive. Se calla donde la pantalla ya las lista.

Dos defectos viejos que aparecieron al armarlo:

- **`order_bids.expires_at` era `timestamp` sin zona.** Postgres corre en UTC y el backend en
  `America/Lima`, así que lo que viajaba a la app iba cinco horas al futuro: una oferta de dos
  minutos mostraba `301:59` y la poda local de vencidas nunca se disparaba.
- **`CourierModule` estaba tipado con los params del stack** cuando la ruta es el drawer, cuya
  única pantalla es `Main`. Navegar con `{ screen: 'CourierTracking' }` no coincidía con nada:
  tocar la notificación de "tu pedido está listo" (ciclo 44) **nunca** llevó al seguimiento.

> **Push de oferta:** el backend la manda con `type: 'new_bid'` y el rubro del pedido. Ojo con el
> entorno de pruebas: `cliente@mandaditos.pe` no tiene fila en `push_tokens`, así que en ese
> emulador la notificación no llega aunque el servidor la envíe.

### Un repartidor puede pasar a modo cliente (ciclo 89)

Ver [`plan/89-cambio-de-rol.md`](plan/89-cambio-de-rol.md). **`users.role` es el modo en que la persona
usa la app ahora; `users.is_driver`, si es repartidora.** Solo el admin escribe `is_driver` (alta o
`enable-driver`); el modo lo cambia la persona con el botón de su perfil (`CambiarModoButton` →
`POST /auth/switch-role`).

- **Lo que pregunta "qué puede hacer este token" sigue con `role`**: `requireRole`, la room `drivers`,
  `orderMapper`, el `RootNavigator`.
- **Lo que pregunta "es repartidor" mira `is_driver`**: el filtro de repartidores de Personas, asignar
  turno, el perfil público y Finanzas. Si no, quien reparte desaparece del panel mientras pide algo.
- **La adenda de repartidor se acepta aparte** (`driver_terms_version`): en modo repartidor la
  compuerta exige esa columna. Un cliente convertido ya tenía `terms_version` y nunca la vio.
- `dim_usuarios.rol` sigue a `role`, así que el DW muestra el modo actual; los reportes por
  repartidor van por `conductor_id_original` y no dependen de eso.

**Modo comercio (2026-11-01).** Lo mismo con el comercio: **ser de un comercio es estar en
`merchant_users` / `group_users`** (`isMerchant` en la sesión), y `role = 'MERCHANT'` es solo el modo.
El panel web nunca miró el rol, así que una cuenta de cliente vinculada entra igual.

- **Alta con un correo que ya tiene cuenta:** `POST /admin/merchants/create-with-user` responde 409
  `cuenta_existente` con `{ userId, nombre, role }`; repetido con `linkExistingUser: true` liga el
  comercio a esa cuenta como `OWNER`, sin tocar su rol, contraseña ni datos, y sin invitación. Se niega
  con una cuenta de admin (`email_taken`), sin verificar (`cuenta_sin_verificar`: el barrido la
  borraría) o suspendida.
- **Al revés (comercio primero):** el registro sigue sin delatar el correo, pero el aviso que le llega
  al dueño le dice que entre con esa cuenta y toque "Pasar a modo cliente" (menú del comercio en la
  app). Desde el perfil de cliente vuelve con "Pasar a modo comercio".
- **Cliente ↔ comercio no cierra sesiones.** Ningún permiso del comercio sale del rol, y subir
  `token_version` le cerraba el panel web cada vez que pedía algo desde el teléfono. La app revoca
  su propio refresh anterior (`/auth/logout`) para que no quede uno huérfano.

### Finanzas en el panel (ciclo 86)

Pestaña **Finanzas** del admin (`FinanzasScreen`), con `routes/adminFinance.ts` y las cuentas en
`services/finanzas.ts`. Ver [`plan/86-finanzas-admin.md`](plan/86-finanzas-admin.md).

**Tres bolsillos que no se mezclan:** el repartidor (la tarifa aceptada, que se cobra **en la
puerta**: es lo declarado, no un cobro que la app vea), el comercio (`merchant_charges`, que entra
a su cuenta; neto = lo que le llegó − reembolsos `borne_by = 'MERCHANT'`) y la plataforma (turnos
+ comisiones − reembolsos `borne_by = 'PLATFORM'`).

- **Todo sale de la base operativa**, porque los completados, los cobros y los reembolsos no se
  borran. La excepción son las **cancelaciones**, que salen del hecho del DW: el mandado cancelado
  sin dinero se borra, y `order_audit` no las tiene todas (la del admin va solo a `admin_audit`,
  la del incidente del local no deja fila y las expiraciones son `ORDER_EXPIRED`).
- **Gana quien entrega** (la fila viva de `deliveries`); en un relevo, quien soltó no gana nada.
- **Los días se cortan en hora de Lima**; las columnas `timestamp` sin zona se leen con
  `AT TIME ZONE 'UTC'`.
- `83_vista_rendimiento_conductores.sql` arregla la vista, que unía por el **cliente** del pedido.

> ⚠ `fn_sincronizar_pedido` toma `FROM deliveries WHERE order_id = NEW.id LIMIT 1` **sin**
> `released_at IS NULL`: en un relevo, el DW puede atribuirle el pedido a quien lo soltó. Afecta a
> `v_rendimiento_conductores` y a todo reporte del DW por repartidor; Finanzas no, porque lee la
> base operativa. No se tocó: es la función que no se reemplaza sin leerla de la base primero.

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
| `dim_categorias_encargo` | Qué lleva el mandado (ciclo 23). Nullable en el hecho: los pedidos anteriores no tienen categoría y no se les inventa una |
| `dim_motivos_cancelacion` | **Ciclo 38:** por qué murió el mandado. Su columna clave es `es_perdida_de_demanda`, que separa "había trabajo y no había quien lo hiciera" (contratar) de "el cliente cambió de idea" (no contratar). Ocho motivos; `SIN_OFERTAS`, `DRIVER_INACTIVO` y `RELEVO_FALLIDO` son los que cuentan como pérdida |

> ⚠ **Los agregados llegan como cadena, no como número.** `count(*)` y `sum()` son `bigint` en
> Postgres, y node-postgres serializa `bigint` como `string` para no perder precisión: la API devuelve
> `"perdidos": "0"`. La app los tipa como `number`, así que `0 + "0"` **concatena** — un panel con
> nueve filas mostraba `"000000000"` donde debía poner `0`.
>
> Se arregla en la vista con `::int` (o `::float8` en los `round()`), que es donde el dato nace, y no
> con `Number(...)` en cada consumidor. **`CREATE OR REPLACE VIEW` no cambia tipos de columna**: hay
> que `DROP VIEW` y recrearla.
>
> **Las diez vistas están casteadas** (`35_cast_vistas_reportes.sql`): comprobado que ninguna columna
> de ningún `v_*` sigue siendo `bigint` ni `numeric`, y que la API devuelve números —sumar las 12
> filas de `v_resumen_diario` da 47, no una cadena de dígitos pegados—.
>
> Las nueve que faltaban se arreglaron **envolviendo la definición original** en una subconsulta y
> casteando solo en la capa de salida: cada una tiene sus `FILTER` y sus `JOIN`, y meter un `::int` a
> mano en cada agregado era mucho riesgo por ninguna ganancia. Postgres aplana esa subconsulta al
> planificar.
>
> Los importes pasan de `numeric` a `float8`. Con dos decimales no hay pérdida —float8 es exacto
> hasta 2^53— pero la regla se mantiene: **las cuentas de dinero se hacen en la base**, no en la app.
> Estas vistas son para mostrar.
>
> **Una vista nueva vuelve a nacer con el problema.** `count(*)` sin castear es `bigint` otra vez.

### Tabla de Hechos
| Tabla | Métricas |
|---|---|
| `fact_pedidos` | tarifa_delivery, monto_total, comision_plataforma, ganancia_conductor (+ presupuesto_estimado y costo_real_producto, OBSOLETAS desde el ciclo 19: NULL en pedidos nuevos) |

`modalidad_entrega`, `es_para_tercero` y las métricas de oferta del ciclo 27
(`ofertas_recibidas`, `precio_publicado`, `fue_contraoferta`,
`segundos_primera_oferta`) van como **atributos degenerados** (columnas en el
hecho, sin dimensión propia): son pocos valores fijos y una dimensión de dos
filas solo agregaría un JOIN a cada consulta.

`ofertas_recibidas` cuenta **repartidores distintos**, no filas: quien baja su
precio tres veces deja tres filas en `order_bids` y sigue siendo uno compitiendo.
La foto se toma en el siguiente UPDATE de `orders` —aceptar pone `ASSIGNED`,
cancelar pone `CANCELLED` antes de borrar—, así que un mandado que nunca se
acepta ni se cancela queda con el contador en 0 aunque haya recibido ofertas.

**Ciclo 38** añade `motivo_cancelacion_key` (FK a `dim_motivos_cancelacion`),
`veces_reasignado`, `minutos_hasta_cancelacion` y `traspasos_con_encargo`. El
motivo llega por `orders.cancel_reason_code`, que la aplicación escribe en el
**mismo UPDATE** que pone `CANCELLED`: el trigger solo ve `NEW`, y abrir una
segunda vía de escritura al hecho rompería la regla que sostiene el modelo. Se
escribe una sola vez, al morir — un UPDATE posterior no lo pisa.

`v_demanda_perdida` cruza todo eso por día, hora y zona: si un tramo concentra
pérdidas **y** el tiempo hasta la primera oferta es alto, ahí falta flota. Hoy
`distrito` sale vacío porque `dim_ubicaciones` nunca lo pobló.

⚠ La versión vigente de `fn_sincronizar_pedido()` es la de
`32_dw_motivos_cancelacion.sql`. Reemplazarla partiendo de `03_triggers.sql`
revierte el ciclo 19 en silencio; partiendo de `13_dw_modelo_recojo.sql` o
`21_dw_categorias.sql`, los ciclos 23 y 26; partiendo de `23_dw_destinatario.sql`,
el 27; y partiendo de `25_dw_ofertas.sql`, el 38.

**Antes de tocarlo, léelo de la base**, no de un archivo:
`SELECT pg_get_functiondef(oid) FROM pg_proc WHERE proname = 'fn_sincronizar_pedido'`.

Los montos financieros del hecho tienen **una sola fuente**: `fn_sincronizar_pago`
los copia desde `payments`. `fn_sincronizar_pedido` solo copia la tarifa — antes
recalculaba con una fórmula propia que ni siquiera cuadraba.

### Scripts SQL (`backend/src/schema/`)
| Archivo | Contenido |
|---|---|
| `00_oltp_base.sql` | Tablas OLTP + seed |
| `01_dimensiones.sql` | Dimensiones |
| `02_tabla_hechos.sql` | Tabla de hechos |
| `03_triggers.sql` | Triggers sync OLTP → DW |
| `04_vistas_reportes.sql` | Vistas de reportes |
| `05_migracion_datos.sql` | Migración datos existentes |
| `06_push_tokens.sql` | Tokens de notificaciones push |
| `07_order_messages.sql` | Mensajes del chat E2EE |
| `08_pagos_yape_plin.sql` | Pagos QR (TAYPI, en standby) |
| `09_metodo_pago_orden.sql` | `orders.payment_method` |
| `10_cancel_audit.sql` | Auditoría de cancelación |
| `11_payment_status.sql` | `orders.payment_status` (sincroniza el esquema con la base real) |
| `12_modelo_recojo.sql` | Ciclo 19: `delivery_fee NOT NULL`, `CHECK (>= 3.00)`, columnas de compra marcadas obsoletas |
| `13_dw_modelo_recojo.sql` | Ciclo 19 en el DW: los montos salen solo de `payments` |
| `14_drop_columnas_compra.sql` | **Diferido.** Borra `estimated_budget` / `actual_product_cost`. Leer sus requisitos antes de correrlo |
| `15_rename_estados.sql` | Ciclo 19 / D4: `PURCHASING → PICKED_UP`, `ARRIVED_TO_STORE → ARRIVED_TO_PICKUP`. **Aplicar antes de desplegar el backend nuevo** |
| `16_deliveries_unicas.sql` | UNIQUE en `deliveries.order_id`: dos repartidores que aceptaban a la vez dejaban dos filas |
| `17_estados_pago_reales.sql` | Estados de pago que la app usa de verdad |
| `18_llegada_vs_recojo.sql` | Llegar al punto de recojo deja de contar como tener el encargo |
| `19_sincronizar_banderas_pago.sql` | `orders.payment_status` y `payments.status` dejan de poder contradecirse |
| `20_detalles_solicitud.sql` | Ciclo 23: `delivery_mode`, `item_category`, teléfonos y `driver_notes` |
| `21_dw_categorias.sql` | Ciclo 23 en el DW: `dim_categorias_encargo`, `categoria_key`, `modalidad_entrega`, `v_categorias_populares` |
| `22_destinatario.sql` | Ciclo 26: `recipient_type` + `recipient_name` — el mandado dice si es para el cliente o para otro |
| `23_dw_destinatario.sql` | Ciclo 26 en el DW: `es_para_tercero` + `v_destinatario_resumen` |
| `24_ofertas.sql` | Ciclo 27: `order_bids` (CASCADE obligatorio + índice único parcial de una oferta viva) |
| `25_dw_ofertas.sql` | Ciclo 27 en el DW: métricas de negociación + `v_ofertas_resumen`. **Versión vigente de `fn_sincronizar_pedido()`** |
| `26_recuperacion_contrasena.sql` | Ciclo 31: `users.token_version` + tabla `password_resets` (token solo-hash, TTL 30 min, un solo uso) |
| `27_reviews.sql` | Ciclo 34: `users.vehicle_plate` + `driver_reviews` (UNIQUE por pedido, CASCADE, RLS) |
| `28_codigo_entrega.sql` | Ciclo 35: código de confirmación de entrega (solo el hash, TTL 15 min, un solo uso). Ciclo 81: **obligatorio en toda entrega**, mandado o comida — sin verificar no hay `DELIVERED`, aunque el cliente no lo haya generado; vencido → `code_expired`, el cliente genera otro. La app lo deja generar con el pedido ya recogido (`DeliveryCodeCard`) |
| `29_push_token_por_dispositivo.sql` | Ciclo 36: `UNIQUE (token)` — un token es un DISPOSITIVO, y su dueño es quien tiene la sesión ahí |
| `30_purga_gps_history.sql` | Ciclo 37: `fn_purgar_gps_history(30)` + `cron.schedule` diario. Corre con el backend caído |
| `31_liberacion_y_expiracion.sql` | Ciclo 38: `published_at`, `released_count`, motivo de cancelación, punto de traspaso, `custody_state` y el único parcial de `deliveries` |
| `32_dw_motivos_cancelacion.sql` | Ciclo 38 en el DW: `dim_motivos_cancelacion` + `v_demanda_perdida`. **Versión vigente de `fn_sincronizar_pedido()`** |
| `33_cuentas_y_documentos.sql` | Ciclo 39: `users.account_status`, `driver_documents` y `admin_audit` |
| `34_adjuntos_chat.sql` | Ciclo 41: `order_attachments` (sin nada que describa el contenido) + `fn_purgar_chat` y el cron que faltaba desde el ciclo 15 |
| `35_cast_vistas_reportes.sql` | Ciclo 41: las nueve vistas restantes devuelven `int`/`float8` en vez de cadenas. **Reaplicarlo es seguro**: hace DROP + CREATE |
| `36_refresh_tokens.sql` | Ciclo 42: `refresh_tokens` (solo-hash, rotación en consumo, TTL 30 días, copia de `token_version`). El acceso de 7 días ya no obliga a re-loguear |
| `37_courier_comercios.sql` | Ciclo 44: `merchants`, `merchant_users`, `merchant_hours`, `merchant_reviews`, `merchant_menu_photos`, tablas de menú (`menu_categories`, `menu_items`, `menu_option_groups`, `menu_options`, `menu_promotions`, `promo_redemptions`) |
| `38_courier_catalogo.sql` | Ciclo 44: vistas de catálogo público, horarios del comercio |
| `39_courier_pedidos.sql` | Ciclo 44: `merchant_orders`, `merchant_order_items`, `merchant_incidents` |
| `40_courier_rls.sql` | Ciclo 44: RLS para tablas de comercio |
| `41_courier_rol_merchant.sql` | Ciclo 44: rol `MERCHANT` en `users.role` |
| `42_courier_seed_demo.sql` | Ciclo 44: seed del comercio demo `Pollería El Buen Sabor` |
| `43_fix_search_path.sql` | Fix: search_path en funciones |
| `44_enable_rls_base.sql` | Fix: habilitar RLS en tablas base |
| `45_order_audit_rls.sql` | Fix: RLS en `order_audit` |
| `46_rls_deny_all_newer.sql` | Fix: denegar acceso por defecto en tablas nuevas |
| `47_courier_menu_version.sql` | Ciclo 44: `menu_version` en merchants para control de caché |
| `48_courier_seed_carta.sql` | Ciclo 44: seed del menú demo (categorías, ítems, opciones) |
| `49_courier_pickup_code.sql` | Ciclo 44: ciclo de vida del código de recojo + `INCIDENTE_LOCAL` en DW. **Desde el 2026-10-23 va al revés:** lo pide el repartidor asignado (`POST /orders/:id/pickup-code`, `PickupCodeCard`), se lo muestra al local, y el local lo ingresa en el panel (`POST /merchant/:id/orders/:orderId/pickup-code/verify`). Esa verificación ES el recojo: el pedido pasa a `PICKED_UP` y al repartidor solo le queda salir "en camino". Antes lo generaba el panel y la app del repartidor no tenía dónde teclearlo: ningún pedido de comida se podía recoger |
| `50_claims.sql` | Ciclo 44: `claim_codes` + `claims` + `claim_attachments` (Libro de Reclamaciones Virtual) |
| `51_merchant_payments.sql` | Ciclo 44: `merchant_charges` + `payment_events` (pagos split, pendiente de gateway) |
| `52_refunds.sql` | Ciclo 44: `refunds` (reembolsos con `fault` y `borne_by`) |
| `53_dw_courier.sql` | Ciclo 44: `dim_merchant` + `dim_menu_item` + columnas merchant en `fact_pedidos` |

| `57_rls_endurecimiento.sql` | Endurecimiento de RLS |
| `58_solo_culqi.sql` | Ciclo 45: `payments.stripe_payment_intent_id` → `provider_payment_id`, `provider` con DEFAULT `'CULQI'` |
| `59_split_comida.sql` | Ciclo 45: `merchant_charges.provider_ref` opcional — la fila nace en el checkout y el cargo se ata después |
| `60_driver_shifts.sql` | Ciclo 60: `driver_shift_subscriptions` (MORNING/NIGHT/BOTH). Sin turno vigente no se puede estar en línea |
| `61_shift_pending.sql` | Ciclo 61: estado `PENDING` — el turno comprado se activa solo cuando vence el actual |
| `62_merchant_documents.sql` | `merchant_documents`: los papeles del comercio, revisados desde el panel |
| `64_despacho_inmediato.sql` | Ciclo 63: `merchants.immediate_dispatch`, sembrado por rubro — lo que no tiene cocina publica a la flota al confirmarse |
| `65_foto_perfil.sql` | Ciclo 64: `users.photo_file_name` |
| `66_borrado_cuenta.sql` | Ciclo 66: `users.deleted_at` + `account_deletion_requests` |
| `67_ofertas_con_zona.sql` | Ciclo 69: `order_bids.created_at/expires_at` pasan a `TIMESTAMPTZ` — eran naive y la app leía cinco horas de más |
| `68_distancia_pedido.sql` | Ciclo 70: `orders.route_km` y `route_min` — sin ellas no hay con qué recalibrar el precio |
| `69_aceptacion_terminos.sql` | Ciclo 71: `users.terms_accepted_at` + `terms_version` |
| `70_sin_politicas_de_supabase_auth.sql` | Quita las políticas de `merchant_documents` que llamaban a `auth.uid()`: rompían restaurar en un Postgres que no sea Supabase |
| `71_plan77_cancelacion_libro_mtc.sql` | Ciclo 77: `order_audit.late_cancel_ack_at/_terms_version`, `claims` con menor y apoderado (`claims_apoderado_si_es_menor`), `REGISTRO_MTC` en `driver_documents` |
| `76_mercadopago_split.sql` | Ciclo 81: `merchant_payment_accounts` (tokens cifrados, `mp_client_id` para migrar de aplicación) y `mp_oauth_states` (state + PKCE, 10 min) |
| `78_cobro_qr_manual.sql` | Ciclo 81: `merchants.payment_mode` + QR de Yape, captura y confirmación en `merchant_charges`, motivos `PAGO_NO_RECIBIDO` y `PAGO_SIN_CONFIRMAR` |
| `77_cobro_courier_cierre.sql` | Ciclo 81: motivo `SIN_PAGO` en `dim_motivos_cancelacion`, reembolsos por pasarela sin comprobante manual (`provider_ref`), índice del barrido de pedidos sin pagar |
| `79_grupos_cartas_locales.sql` | Ciclo 83: grupos, cartas y locales. `fn_carta_del_local` es la única fuente de qué vende un local y a cuánto (carta pública, checkout y panel). Agotado, oculto, stock y precio propio pasan a ser del local; `menu_items.category_id` y `stock` ya no existen. Triggers: todo comercio nace con grupo y carta |
| `80_integracion_comandas.sql` | Ciclo 82, parte 1: `group_integrations` (token de Comandas cifrado con `secretBox`), `merchant_location_links` (local ↔ sede) y la cola `merchant_order_dispatch`, sin FK a `orders` para que la anulación llegue aunque el pedido se borre. El trigger `trg_anular_comanda` encola el ANULADO venga de donde venga la cancelación. El barrido es `services/comandas.ts` (10 s, reintentos, pausa automática del local) |
| `81_carta_sincronizada.sql` | Ciclo 82, parte 2: carta vinculada a Comandas. `menu_items.comandas_product_id/comandas_version/delivery_price/is_archived`, `menu_variant_links`, `menu_sync_snapshots` y `menu_sync_log`. `fn_carta_del_local` usa el precio delivery y descarta lo archivado. Comandas es dueño de nombre, precio base, PLU, agotado y si una sede lo vende; el panel responde 409 `se_edita_en_comandas`. Servicio: `services/cartaComandas.ts` |
| `82_alta_repartidores.sql` | Ciclo 85: `users.invited_by/invited_at/activated_at`. Con `invited_at` y sin `activated_at` la invitación está pendiente y el panel puede mandar otro enlace; `resetPassword()` escribe `activated_at` |
| `86_login_google.sql` | Plan 90: `users.google_sub` (único parcial), `password_hash` nullable con CHECK `users_con_credencial`, y único `lower(email)` entre las cuentas vivas (aborta con un mensaje claro si hubiera duplicados) |
| `85_cambio_de_rol.sql` | Ciclo 89: `users.is_driver` (backfill de los repartidores), `driver_terms_version/_accepted_at`, CHECK `users_modo_repartidor_habilitado` (`role = 'DRIVER'` exige `is_driver`) y el trigger que marca habilitada a la cuenta que nace repartidora |
| `87_promo_plazo_pago.sql` | Plan 92: `orders.promo_pay_deadline/_started_at/_expired_at/promo_before_expiry`. La promo con cupo se reserva 10 min (+5 de gracia si empezó a pagar) |
| `90_sos.sql` | 2026-11-09: `sos_alertas` — quién llamó a emergencias desde un mandado, dónde y a qué servicio. Sin FK al pedido: el registro no se va si el mandado se borra |
| `89_aviso_inactividad.sql` | 2026-11-09: `deliveries.stale_warned_at` — el aviso previo a quitar el mandado sale una sola vez |
| `92_avance_al_recojo.sql` | 2026-11-12: `deliveries.progress_dist_m/progress_at` (avance al recojo), `stale_release_at` (cuándo se le quitará, tal como se avisó) y `arrive_by` (plazo según la distancia) |
| `100_chat_comercio_y_reembolsos.sql` | Plan 100: `orders.closed_at` y `refunds.completed_at` (por trigger) y `merchant_chat_messages` |
| `99_notificaciones.sql` | Plan 99: `notification_preferences`, `notification_log`, `push_tokens.channels` y `web_push_subscriptions` |
| `102_ajustes_plataforma.sql` | 2026-11-30: `platform_settings` (clave → JSONB) con `courier_enabled = false`, y `SETTING` en el CHECK de `admin_audit.target_type` |
| `88_dni_y_fecha_nacimiento.sql` | 2026-11-09: `users.dni` (CHECK 8 dígitos, único entre cuentas vivas: `users_dni_unico`) y `users.birth_date`. Nullable: las cuentas anteriores, las del panel y las de Google no los tienen. La edad no se guarda, se calcula. El borrado de cuenta (ciclo 66) limpia los dos |

> **No hay `63_`.** El número se saltó al crear el archivo del despacho inmediato; la numeración
> de los scripts y la de los ciclos van por su cuenta desde hace rato.

> **Migraciones Supabase-only (54-56):** triggers de sync DW para merchant/menú, no tienen archivo SQL en el repo.

---

### Notificaciones push (plan 99, 2026-11-15)

Ver [`plan/99-notificaciones.md`](plan/99-notificaciones.md). Cuatro categorías: `pedidos` (no se
apaga), `chat`, `recordatorios` y `promociones`, **todas prendidas por defecto**; se apagan en el
perfil (`NotificacionesCard`, `GET/PUT /me/notification-preferences`). Las promocionales: una cada
24 h por persona, de 9 a 21 h de Lima, sin sonido. Cada categoría tiene canal de Android propio, pero
el servidor solo lo usa si el teléfono lo reportó en `/push/register` (`push_tokens.channels`).
Recordatorios en `services/recordatorios.ts`; carrito abandonado como notificación local
(`mobile/src/services/recordatorioCarrito.ts`). Calificar al local: `POST /orders/:id/merchant-review`
y `GET /orders/:id/reviews-status` (la ruta vieja bajo `/merchant/...` era inalcanzable para clientes).
Web Push del panel: `GET /push/web/public-key`, `POST /push/web/subscribe` / `unsubscribe`, apagado
hasta poner `WEB_PUSH_VAPID_PUBLIC_KEY`, `WEB_PUSH_VAPID_PRIVATE_KEY` y `WEB_PUSH_SUBJECT` en Railway.
Migración `99_notificaciones.sql`.

### Chat con el local y estado del reembolso (plan 100, 2026-11-15)

Ver [`plan/100-chat-comercio-y-reembolso.md`](plan/100-chat-comercio-y-reembolso.md). El cliente de un
pedido de comida ve en el seguimiento el estado de su reembolso (monto, medio, en proceso / devuelto,
comprobante) y puede escribirle al local (`ChatLocalScreen`); el local responde desde la sección
**Chat** del panel. **No es E2EE** (a diferencia del chat con el repartidor): lo lee el equipo del local
y soporte si hay un reclamo; la política lo dice. Abierto mientras el pedido vive y, cerrado, mientras
haya un reembolso sin terminar, más 24 h. La captura que sube el local se publica sola en el chat.
Migración `100_chat_comercio_y_reembolsos.sql` (`orders.closed_at`, `refunds.completed_at`,
`merchant_chat_messages`).

## Frontend — UI (Claymorphism)

### Paleta de colores
La fuente de verdad es `mobile/src/theme/colors.ts`; esta tabla la refleja desde el ciclo 88.

| Token | Valor | Uso |
|---|---|---|
| `background` | `#FFF5F0` | Fondo warm cream |
| `surface` | `#FFFFFF` | Tarjetas, cards |
| `textPrimary` | `#1A1853` | Texto principal (navy) |
| `textSecondary` | `#5E6B7E` | Texto secundario (5.0:1 sobre crema) |
| `textDisabled` | `#7C8AA0` | Pistas, placeholders, deshabilitado (3.3:1) |
| `primary` | `#F15A24` | CTA naranja: rellenos, iconos, bordes |
| `primaryDark` | `#D14A1A` | CTA pressed |
| `success` | `#00BFA6` | Teal positivo: rellenos, iconos |
| `warning` | `#F7941D` | Ámbar: rellenos, iconos |
| `error` | `#FF4757` | Error: rellenos, iconos |
| `border` | `#F0E6F6` | Borde suave lavanda |
| `primaryText` · `successText` · `warningText` · `errorText` · `infoText` | `#BD3F17` · `#007A6B` · `#A85200` · `#CC2B3B` · `#2563EB` | **Texto** de color (≥ 4.5:1) |

> **Ningún color se escribe a mano fuera de `theme/colors.ts`** (2026-11-04). Blanco y negro son
> `Colors.white` / `Colors.black`; los fondos de hoja y modal, `Colors.overlay`; sobre foto,
> `overlayPhoto` / `imageScrim`; sobre un relleno de color, `onPrimaryMuted` / `onPrimarySubtle`; las
> tarjetas sobre el mapa, `surfaceGlass`; bordes de estado, `primaryBorder`, `warningBorder`,
> `successBorder`, `errorBorder`. El login (`loginTheme.ts`) también sale de ahí. `mapStore` (recojo)
> es el naranja de marca: era el ámbar de `warning` y hacía ver "dos naranjas". Las únicas
> excepciones son ilustraciones: `login/mapXml.ts`, `loading/loadingArt.ts`, `assets/brandSvg.ts` y
> `components/splash/`.
>
> **Un acento nunca es color de letra** (ciclo 88): como texto el naranja da 3.1:1 sobre crema y
> el teal 2.3:1. El texto de color usa la variante `*Text`, y una insignia cuyo color sale de un
> mapa por estado usa `legible(color)` para la letra (el punto y el fondo siguen con el acento).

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

### Reglas de la pasada visual (ciclo 88)

Ver [`plan/88-pulido-visual.md`](plan/88-pulido-visual.md).

- **La barra del sistema es de cada pantalla.** Expo 56 dibuja de borde a borde en Android y no hay
  tab bar inferior que absorba el inset: con los tres botones la barra mide 48 dp y se come lo de
  abajo. Todo final de scroll y todo pie fijo usa `useBottomSpace()` (`scroll`, `scrollWithFab`,
  `footer`). **Nunca un `paddingBottom` o `bottom` de final de pantalla con un número a mano.**
- **`SafeAreaView` de `react-native`, no:** solo existe en iOS. En Android no hace nada.
- **Teclado (corregido 2026-11-12):** `KeyboardAvoidingView` con
  `behavior={Platform.OS === 'ios' ? 'padding' : undefined}` **más**
  `paddingBottom: useTecladoAndroid()` en su `style`. La app dibuja de borde a borde y Android ya **no**
  achica la ventana al abrir el teclado (el `adjustResize` del manifiesto no tiene efecto, ni en
  pantallas ni dentro de un `Modal`): sin el hook, el campo queda debajo del teclado. `HojaModal` ya lo
  trae. Si el campo vive en un `ScrollView`, sumar `useCampoVisible()` (desplaza hasta el campo
  enfocado). Las hojas de `@gorhom/bottom-sheet` usan su propio `keyboardBehavior`: no llevan el hook.
  Lo pegado al borde deja de sumar el inset con el teclado abierto (`useKeyboardVisible`).
- **`Modal` con `presentationStyle="pageSheet"`:** el margen superior es `usePageSheetTop()`. En iOS
  la hoja ya nace bajo la barra de estado; en Android ocupa toda la pantalla.
- **Todo estilo de texto lleva su `fontFamily` NunitoSans** del peso que pide. Sin ella sale la
  fuente del sistema; con un `fontWeight` distinto al de la familia, un grosor falso.
- **Carga (2026-11-03): skeleton, no spinner, en la primera lectura de una lista o ficha.** Están en
  `components/skeleton` (`OrderListSkeleton`, `MerchantListSkeleton`, `RowListSkeleton`,
  `CourierHomeSkeleton`, …) y `ScreenState` los acepta con la prop `skeleton`. Una lista vacía
  **nunca** muestra su estado vacío mientras carga ("Esperando pedidos…" antes de haber preguntado).
  Las acciones (pagar, enviar, aceptar) siguen con spinner en el botón. Un hueso nuevo usa
  `Colors.skeleton` y va dentro de un `<Skeleton>`, que pone el pulso y el "Cargando…" accesible.
  - **Solo donde hay espera real.** Muchas pantallas de carga cansan: lo que ya está en caché se
    pinta directo, y lo que llega rápido no necesita nada (el skeleton espera 150 ms antes de salir).
    Pero si una pantalla nueva lee del servidor y no tiene nada que mostrar mientras tanto, lleva su
    skeleton.
  - **Sincronizados con lo real.** Cada preset copia las medidas de una pieza de la app. Quien cambie
    esa pieza —forma, alto, foto, cantidad de líneas o badges— actualiza su preset **en el mismo
    cambio**; si no, al llegar los datos la pantalla salta, que es justo lo que el skeleton evita.

    | Preset (`components/skeleton/presets.tsx`) | Copia a |
    |---|---|
    | `OrderCardCompactBones` / `DriverOrderListSkeleton` | `components/OrderCard.tsx`, la tarjeta compacta del inicio del repartidor (2026-11-09) |
    | `OrderCardBones` / `OrderListSkeleton` | Las tarjetas de Mis mandados (cliente) |
    | `CourierOrderCardBones` / `CourierOrderListSkeleton` | Tarjeta "en curso" de `CourierOrdersScreen` (Mis pedidos de Courier, 2026-11-12) |
    | `MerchantRowBones` / `MerchantListSkeleton` | Tarjeta "Cerca de ti" de `CourierHomeScreen` (60 px) y `merchantCard` de `CategoryScreen` (72 px) |
    | `CourierHomeSkeleton` | Secciones de `CourierHomeScreen`: promo, Destacados, Cerca de ti |
    | `MerchantGridSkeleton` | `commerceCard` de `ComerciosScreen` |
    | `MerchantDetailSkeleton` | `headerCard` y `productCard` de `MerchantScreen` |
    | `ProductDetailSkeleton` | `ProductScreen` |
    | `PromoListSkeleton` | Tarjetas de `PromotionsScreen` |
    | `RowListSkeleton` / `ListRowBones` | Filas de las listas del admin (Mandados, Personas, Documentos, Reembolsos, Comercios) y el Historial del repartidor |
- **Tocables:** `accessibilityRole` siempre, `accessibilityLabel` si es solo un ícono, y 44 px de área
  (con `hitSlop` si el dibujo es más chico). Los fondos de hojas y modales van con
  `accessible={false}`: si no, agrupan la hoja entera en un solo elemento.

---

### Actualizaciones por aire (expo-updates, 2026-11-13)

Desde la build que trae `expo-updates`, los cambios **solo de JavaScript** (pantallas, lógica,
textos) llegan sin pasar por Play: `cd mobile && npm run update:production -- "qué cambia"` (o
`update:preview`). Los scripts ponen las mismas `EXPO_PUBLIC_*` que el perfil de build: `eas update`
no lee las `env` de `eas.json`, y sin ellas el paquete saldría apuntando al backend de la LAN.

- Canales: cada perfil de `eas.json` tiene el suyo (`development`, `preview`, `production`).
- `runtimeVersion` es `appVersion` (`expo.version` de `app.json`). **Todo cambio nativo** —un módulo
  nativo nuevo, permisos, plugins, ícono, splash nativo, subir el SDK— **exige subir `version`** y
  una build nueva. Si no, la actualización llega a builds que no tienen ese código nativo y la app se
  rompe. No se usa `fingerprint` porque `app.config.js` cambia `usesCleartextTraffic` según el perfil
  y la huella no coincidiría entre la build y la actualización.
- La app busca la actualización al abrir y la aplica en el siguiente arranque.

### Monitoreo con Prometheus y Grafana (2026-12-03, APF3 O-02)

`GET /metrics` (`services/metricas.ts`, `prom-client`) en formato Prometheus: duración y código de cada
petición **por patrón de ruta** (nunca la URL: con ids cada pedido sería una serie nueva), métricas del
proceso, y del negocio leídas de la base con caché de 15 s (repartidores en línea, pedidos vivos por
estado, urgentes, cancelados de la última hora por motivo, completados). `notifyAdmins` cuenta cada
alerta por tipo y la copia de archivos registra su último éxito. **Sin `METRICS_TOKEN` el endpoint
responde 404**; con un token equivocado, 401. Prometheus y Grafana viven en `infra/monitoring` (mismas
imágenes en local con `docker compose` y en Railway como servicios privados); el tablero
**Mandaditos · Operación** y 10 alertas vienen provisionados. Pasos en `infra/monitoring/README.md`.
`LISTEN_HOST=::` hace que la API escuche también por IPv6 (red privada de Railway en proyectos viejos).

### Courier se apaga desde Ajustes del admin (2026-11-30)

Por ahora solo se ofrece Mandaditos. `platform_settings` (migración `102_ajustes_plataforma.sql`)
guarda `courier_enabled`, que **nace en `false`**. El admin lo cambia en la pestaña **Ajustes** de su
panel en la app (`AjustesScreen`): el interruptor abre la hoja del motivo y recién al confirmar llama a
`PUT /admin/settings/courier { enabled, reason }`, que deja `SETTING_UPDATED` en `admin_audit`
(target `SETTING`, con el antes y el después).

- **App:** `GET /app/features` (sin sesión) → `{ courierEnabled }`, al abrir y al volver a primer plano
  (`store/funcionesStore.ts`, montado en el `RootNavigator`). Apagado, no salen el selector
  Mandados | Courier del menú ni el aviso "¿Buscas restaurantes o tiendas?" del mapa. Mientras no
  sabe, lo esconde.
- **Servidor:** `bloquearCourierApagado` (`services/ajustes.ts`) responde 409 `courier_deshabilitado`
  a lo que sirve para empezar un pedido: `GET /courier/discovery`, `GET /merchants`, `GET /catalog*`,
  `GET /merchants/:id/menu` y el checkout (y su vista previa). Lo que ya está en curso —seguimiento,
  destino, pago, ofertas, cocina del panel— sigue funcionando. Caché de 10 s por instancia.
- Es solo JavaScript: llega por aire. Las builds viejas sin este cambio siguen mostrando Courier, pero
  el servidor les rechaza el catálogo.
- **Avisos (2026-11-30):** apagado, el backend no manda promociones a clientes (`promo_new`,
  `promo_today`, `promo_last_use`; el aviso al local de que su promo termina sí sale). La app no programa
  el recordatorio de carrito y cancela el que había, y tocar una de esas notificaciones no abre Courier.
- **Si igual se llega a Courier** (notificación vieja), la portada muestra "Restaurantes y tiendas no
  están disponibles por ahora" con un botón a Mandados, en vez del error genérico del catálogo.
- **Comercio:** el tablero del modo comercio de la app avisa que los pedidos están pausados. El panel
  web (`Restaurante-mandaditos`) todavía no lo hace.

### Aviso de versión nueva (2026-11-13)

`GET /app/version` (sin sesión) devuelve, por plataforma, `latestBuild`, `minBuild` y `storeUrl`, de
`APP_ANDROID_LATEST_BUILD`, `APP_ANDROID_MIN_BUILD`, `APP_ANDROID_STORE_URL` (y las `APP_IOS_*`). La app
(`components/AvisoVersion.tsx`) compara su número de build (`expo-application`, el versionCode que EAS
sube solo) al abrir y al volver a primer plano, como mucho cada 6 h:

- por debajo de `minBuild`: pantalla que no se cierra hasta actualizar;
- por debajo de `latestBuild`: hoja con "Actualizar" / "Ahora no" (no vuelve a salir para esa build).

**Consulta automática de Play (requiere configurar `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`):** el backend
consulta como máximo una vez por hora las versiones de la pista de producción; solo anuncia una build
que Play indique como publicada y con lanzamiento completo. Si falla la consulta conserva el último
resultado; al iniciar, `APP_ANDROID_LATEST_BUILD` sirve de respaldo. Puede usar `expo-submit`;
solo abre un edit si aparece una build publicada más nueva, para reducir conflictos con EAS Submit
(Google invalida los demás edits abiertos con esa misma cuenta).
Sin la credencial sigue el manejo manual. La consulta se dispara al recibir una petición y la primera
respuesta usa el respaldo mientras se consulta. `APP_ANDROID_MIN_BUILD` se cambia siempre a mano.
En `0` (o sin variable) no se avisa nada. La app consulta como mucho cada 6 h.

## Frontend — Servicios

**Todos los servicios comparten una sola `ApiService`, creada en `services/index.ts`.** Se instancian
ahí y se importan desde el índice, nunca desde su módulo suelto.

```ts
export const apiService = new ApiService({ baseURL: API_BASE_URL })  // objeto, no cadena
export const orderService = new OrderService(apiService)
```

> ⚠ **Un servicio que se construye su propia instancia tumba la app entera.** Pasó con
> `adminService`: `new ApiService(API_BASE_URL)` con la cadena suelta, cuando el constructor hace
> `config.baseURL.replace(...)`. Con `baseURL` a `undefined` reventaba **al cargar el módulo**, así
> que se llevó por delante toda la cadena de imports y salió como `[runtime not ready]: TypeError` en
> lugar de como el fallo de una pantalla.
>
> **TypeScript no lo detecta** —`ApiService` no valida la forma del argumento— y el typecheck en 0 da
> falsa confianza. Solo se ve arrancando la app.

Las dos excepciones son `orderService.uploadDocument` y todo `attachmentService`, que usan `fetch` a
pelo: `FormData` necesita que el motor ponga el `Content-Type` con su boundary, y `ApiService` fija
`application/json`.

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
- `adoptWonOrder(orderId)` → GET /orders/:id tras `bid:accepted` (driver, ciclo 27)
- `updateDeliveryStatus(orderId, status)` → PUT /orders/:id/delivery-status (driver)
- `updateOrderStatus(orderId, status, opts?)` → PUT /orders/:id/status (confirmar/cancelar). `opts.lateCancelAck` solo desde el modal de cancelación tardía (ciclo 77)
- `uploadReceipt(orderId, imageUri, cost?)` → POST /orders/:id/receipt (driver, multipart)
- `confirmDelivery(orderId)` → PUT /orders/:id/status COMPLETED_CONFIRMED
- Ciclo 68: al crear un pedido entra ya a su room de socket (`seguirPedido`)

### ofertasStore (ciclo 69)
Las ofertas que le están llegando al cliente, y si hay que plantárselas delante.
- `porPedido: Record<orderId, Bid[]>` — vivas, precio ascendente
- `silenciados` — la pantalla de ese pedido ya las lista; taparla con una hoja estorba
- `descartados` — cerró la hoja; no vuelve a saltar hasta que llegue una oferta **nueva**
- `rubroPorPedido` — `MERCHANT` o `ERRAND`, para saber a qué seguimiento llevarlo
- `podar()` — saca las vencidas sin esperar al barrido del servidor

> `pedidoConOfertasVisible()` **no se pasa como selector** de zustand: arma un objeto nuevo en
> cada llamada y zustand v5 compara por identidad — colgaba la app con "Maximum update depth
> exceeded". Se llama dentro de un `useMemo` con los trozos estables.

### Otros stores
`bidStore` (mis ofertas, lado repartidor) · `cartStore` y `courierStore` (Courier) · `chatStore`
· `shiftStore` (turnos) · `feedbackStore` (los avisos `notify.*`) · `errandDraftStore` ·
`hiddenOrdersStore`
---

## Cómo correr el proyecto

### Requisitos
- Node.js 20+
- `DATABASE_URL` de Supabase en `backend/.env` (sesión pooler, SSL)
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

## Chat E2EE y contacto (Ciclo 15)

### Teléfono
- `GET /orders/:id/contact` (JWT, participante): `{ counterpartRole, counterpartId, name, phone, canCall }`
- `GET /orders/:id/nearby-drivers` (JWT, **solo el dueño**): `{ count, points: [{lat,lng}], radiusKm }`.
  Alimenta los puntos de la pantalla de espera. Los puntos son **anónimos y difuminados**: sin
  `driverId` ni nombre, y con un desplazamiento derivado de `hash(driver_id + order_id)` —estable
  dentro del pedido, distinto en otro—. `GET /gps/drivers`, que devuelve nombre y coordenada exacta
  de todos los repartidores online, **no debe usarse desde el cliente**: sería un rastreador de
  personas.
- `GET /orders/:id/fee-suggestion` (JWT, solo el dueño): `{ suggested, reason, acceptedAverage,
  sampleSize, nearbyCount }`. `reason` ∈ `no_drivers | below_average | waiting_too_long | ok`.
  Con `no_drivers` **no se sugiere subir**: subir el precio no hace aparecer repartidores. El
  promedio de la zona se omite (`null`) con menos de 5 muestras.
- Visible solo en `ASSIGNED`…`IN_TRANSIT`; el servidor corta, la UI esconde
- `ContactCard` en `TrackingScreen` (cliente) y `ActiveDeliveryScreen` (driver)

### Cifrado (X25519 + HKDF-SHA256 + XChaCha20-Poly1305, @noble)
- Privada en expo-secure-store (`mandaditos_e2ee_private_key`); pública en `users.public_key` vía `PUT /auth/public-key`
- AAD = `orderId:senderId` — el ciphertext no se reubica entre conversaciones
- Texto plano solo en memoria (`plaintextByMsg`); nunca se persiste en el device

### Contrato chat (Socket.IO + REST)
| Canal | Mecanismo |
|---|---|
| Envío | `chat:send` (ack 5 s) → fallback `POST /orders/:id/messages` → cola `CHAT_MESSAGE` (offlineStorage, sin TTL) |
| Recepción | `chat:message` por socket (rooms `user:<id>`); historial `GET /orders/:id/messages` (keyset `before`/`beforeId`) |
| Leídos | `chat:read` + `PUT /orders/:id/messages/read` → acuse `chat:receipt` |
| Presencia | `chat:presence` (mount/unmount/AppState) — el push solo sale si el destinatario NO tiene el chat abierto |
| Badges | `GET /messages/unread` al arrancar; `unreadByOrder` en vivo → `tabBarBadge` en tabs Tracking/Entrega |
| Push | `type: 'chat_message'` → `navigate('Chat', { orderId })` |

### Cola offline del chat
- `mobile/src/lib/offlineStorage.ts` + `POST /offline/sync` tipo `CHAT_MESSAGE`, **no** el `QueueManager` (TTL 5 min descartaría en silencio)
- Idempotente por `(sender_id, client_msg_id)` (`uq_order_messages_client_msg`)
- `useOfflineSync` montado a nivel app (`useAutoQueueSync`): sincroniza en cliente y driver

### Ciclo de vida
| Estado | Chat | Teléfono |
|---|---|---|
| `PENDING_ASSIGNMENT` | No existe | Oculto |
| `ASSIGNED`…`IN_TRANSIT` | Lectura + escritura | Visible |
| `DELIVERED` | Cerrado, solo lectura | Oculto |
| `COMPLETED_CONFIRMED`/`CANCELLED` | Solo lectura + banner | Oculto |
| +24 h cierre | Purga por `pg_cron` — **planificada, no programada todavía**: `cron.job` no tiene ese trabajo (`plan/15-chat.md` §239 trae el SQL) | — |

### Store
- `mobile/src/store/chatStore.ts` — store aparte (el `isLoading` global de orderStore rompería la UI de mensajes)
- `reset()` en `logout()` — el siguiente usuario del device no ve conversaciones del anterior
- `getTrackingSocket()` se crea con token vacío en el primer render → `authStore` llama `updateSocketToken()` tras login/register/restore

---

## Seguridad (ciclo 28)

Ver [`plan/28-endurecimiento.md`](plan/28-endurecimiento.md) para el detalle y las pruebas.

**Reglas que no se rompen:**

- **`JWT_SECRET` no tiene valor por defecto y el servidor no arranca sin él.** Había uno escrito en
  el código (y otro distinto en `ws/tracking.ts`): un despliegue sin la variable firmaba con un
  secreto público, y con él cualquiera se fabrica un token `PLATFORM_ADMIN`. **No volver a poner un
  `|| 'algo'` ahí.**
- **Una sola copia de la verificación**, en `middleware/auth.ts`. El socket usa `verifyToken()`; no
  duplicar `jwt.verify` en ningún otro sitio.
- **`algorithms: ['HS256']` explícito**, más `issuer` y `audience`.
- **SQL siempre con parámetros posicionales.** Ninguna consulta se arma con plantillas; lo único
  interpolado son constantes del código (`ORDER_COLUMNS`, `BID_SELECT`).
- **El login tarda lo mismo exista o no el correo**: compare contra hash de relleno, rehasheo
  progresivo al coste actual y piso de 600 ms en los fallos. Cualquiera de las tres que se quite
  vuelve a abrir la enumeración por tiempo.
- **`requireRole` registra los 403.** Una escalada de privilegios tiene que dejar rastro.

**Límites** (`middleware/rateLimit.ts`): login y registro 10/15 min por IP; ofertas 30/min por
repartidor; escrituras 120/min. `userOrIp` usa `ipKeyGenerator` de express-rate-limit — hace falta
para normalizar IPv6, no quitarlo.

**Cabeceras**: `helmet()` con los valores por defecto — ya no hay estáticos que servir a otro origen.
Cuerpo máximo 64 KB.

**Sesión del panel web (2026-10-23)**: el panel de comercios ya no guarda nada en `localStorage`. Con
la cabecera `X-Mandaditos-Client: web`, `/auth/login`, `/auth/verify-email` y `/auth/refresh` ponen el
refresh en la cookie `mdt_refresh` (`HttpOnly; Secure; SameSite=Strict; Path=/auth`) y lo sacan del
JSON; `/auth/refresh` y `/auth/logout` lo leen de ahí (`services/webSession.ts`). El access token vive
solo en memoria y al recargar se recupera con la cookie. La app móvil no cambia (SecureStore). **Exige
`CORS_ORIGINS` con el dominio del panel**: con `*` el navegador rechaza las peticiones con credenciales
y el panel no puede iniciar sesión.

**Variables nuevas**: `TRUST_PROXY` (solo `true` si hay proxy delante — si no, cualquiera se inventa
su IP con `X-Forwarded-For` y esquiva los límites) y `CORS_ORIGINS`.

**Archivos subidos**: no hay URL pública. `express.static('/uploads')` se retiró — servía las fotos a
cualquiera con el enlace, y los nombres (`receipt_<timestamp>_<6 chars>`) eran adivinables. Ahora el
nombre son 16 bytes aleatorios, la extensión sale del mimetype contra una lista cerrada (sin SVG: es
XML y admite `<script>`), en la base va solo el nombre, y `GET /orders/:id/receipt` comprueba quién
pregunta. **No volver a montar un estático ahí.**

**Copia cifrada de los archivos subidos (APF3)**: el volumen `backend-uploads` no tiene backups de
Railway (plan Hobby), así que `services/uploadsBackup.ts` cifra con `age` cada archivo nuevo de `/app/uploads`
y lo sube a R2 (`uploads/<nombre>.age`) cada 6 h, con las mismas variables que el servicio `backup-db`
(`R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `AGE_PUBLIC_KEY`; sin ellas la copia
queda desactivada). Lo que desaparece del volumen **no se borra de la copia: se mueve a
`uploads-eliminados/`**, y una regla de ciclo de vida del bucket lo borra a los 30 días
(`DIAS_COPIA_ARCHIVOS_ELIMINADOS`, que la política de privacidad cita). **Si esa regla no existe, la promesa
de la política es falsa.** Freno: con menos de la mitad de lo respaldado en el volumen no se mueve nada.
Restaurar: bajar el objeto, `age -d -i clave.txt`, y copiarlo al volumen sin el sufijo `.age`.

`RECEIPT_UPLOAD` de la cola offline **no escribe nada**: escribía esa columna con la cadena que
mandara el repartidor, y validar la forma del nombre no alcanza —uno bien formado de otro pedido pasa
igual y convierte la columna en un puntero libre al directorio—. La foto solo la registra el endpoint
que recibe el archivo.

**Sigue abierto**: nada en autenticación. El refresco de tokens se cerró (ciclo 42): los JWT duran
7 días y un refresh token rotativo de 30 días los renueva sin volver a loguear; un reset de contraseña
o una suspensión los siguen matando a todos de golpe (`token_version`).

**Cerrado (auditoría de seguridad, 2026-08)**: el registro ya no delata correos existentes —el UNIQUE
se resuelve con un 400 genérico y el hasheo iguala el tiempo de los dos caminos— y las contraseñas
nuevas exigen 8 caracteres y no estar en una lista corta de fáciles. También, en el mismo barrido: el
socket solo acepta el token por `handshake.auth` (la vía por query string, que dejaba el token en los
logs de cualquier proxy, se retiró), `/push/register` solo admite `ExponentPushToken` reales, y la URL
del backend vive en un solo `mobile/src/config/api.ts` que exige `EXPO_PUBLIC_API_URL` en builds de
producción (el fallback LAN queda solo para desarrollo).

---

## Avisos de error (ciclo 29)

Ver [`plan/29-errores-visibles.md`](plan/29-errores-visibles.md).

**Un solo canal.** `notify.error/warning/success/info` desde cualquier sitio —incluidos stores y
servicios— y `notifyError(err, fallback)` en los `catch`. **Cero `Alert.alert` en la app**: eso se ve
como una caja del sistema en medio de una interfaz claymorphism, y ya se pidió quitarlo en el ciclo
24. No reintroducirlo.

**Quién escribe el texto**: en los 4xx manda el mensaje del servidor (llega intacto desde el ciclo 28
y sabe cosas que la app no); en los 5xx **nunca** se muestra, porque puede traer detalles del motor
de base de datos o rutas internas.

**No todo fallo es rojo**: encolado por falta de red va como info (la cola lo reenviará), un 401 como
aviso (el login ya aparece solo), y los sondeos automáticos no avisan. La regla: **avisa si el
usuario tocó algo y no pasó lo que esperaba; calla si la consulta la decidió la app**.

`ErrorBoundary` solo captura errores de render — para lo demás está `globalErrorHandler`, que es
también el sitio donde engancharía un Sentry el día que se quiera reporte remoto.

## Notificaciones in-app (ciclo 32)

Ver [`plan/32-notificaciones-in-app.md`](plan/32-notificaciones-in-app.md).

Los errores avisan por `notifyError`; los **hitos de socket** avisan por el mismo canal desde
`hooks/useAppNotifications.ts` (montado en `NotificationGate`):

- **Cliente**: repartidor asignado, en camino, entregado, nueva oferta (con monto), mandado cancelado.
- **Repartidor**: te eligieron, oferta no elegida (motivo), cancelación **solo** de la entrega en
  curso — la room `drivers` recibe la cancelación de todos los mandados, y avisar de cada uno sería
  ruido.
- **Chat**: `useChatSocket` avisa "Nuevo mensaje" solo si el chat no está abierto, la app está en
  primer plano y el mensaje no es un eco propio ni una reentrega. **Nunca se descifra para un aviso**
  (E2EE): el texto del mensaje no viaja en el toast.

Lo que calla a propósito: `order:new`/`order:taken`/`order:fee` para el repartidor (la lista lo
muestra), `driver:offline` (ya avisa `HomeScreen`), `bid:gone` y estados intermedios. Sin centro de
notificaciones: solo toasts, por decisión de alcance (ver el plan).

---

## Trabajo pendiente (planificado, sin implementar)

> **Cuando pregunten por pendientes, empezar por aquí.** Cada fila tiene su plan o spec listo
> para aplicar; ninguna bloquea lo que está en producción.

| Qué | Dónde está el plan | Cuándo hacerlo | Necesita build de la app |
|---|---|---|---|
| ~~La app con cartas y locales (plan 84)~~ | ✅ 2026-11-15: backend (`GET /catalog`, `resolve`, menú y checkout por carta, logo de carta), panel (spec 011: logo y Publicada) y app (tarjeta por carta, carrito con su carta, opciones del local). Es solo JS: va por aire, **después** de desplegar el backend. El cambio de dirección en el checkout (C3) ya no aplica: desde el 2026-11-11 el destino se elige después de cocinar | [`plan/84-app-cartas-y-locales.md`](plan/84-app-cartas-y-locales.md) | — | No |
| ~~Opciones del local en la app (C5)~~ | ✅ Incluido en el plan 84 | — | — | No |
| **Grupos de opciones propios en Comandas** ("elige 2 cremas", "+ queso") y que Comandas sea su dueño con la integración activa | Comandas: `.speckit/features/26-opciones-y-cartas-mandaditos/specify.md`, partes 1 y 2 | Cuando se quiera que el mozo también las tenga, o al vincular un local con opciones | No |
| **Carta ↔ carta con Comandas** (solo grupos con varias cartas): el emparejamiento producto ↔ producto ya está en producción (asistente del panel, PLU, nombre, precio y agotado desde Comandas; migración 81). Falta ligar cada carta de Mandaditos a su carta de Comandas para que Comandas decida también qué productos lleva cada una y qué sede la vende. Hoy, con varias cartas, eso se edita en el panel de Mandaditos | Misma spec 26, parte 3 | Con el primer cliente que use Comandas y tenga más de una carta | No |
| **Mandados y Courier independientes**: tener un mandado ya no impide pedir comida (backend separado), pero la app mezcla los dos en el aviso del mapa, el Seguimiento, las notificaciones y el drawer. Decidido (2026-11-12): **hasta 5 mandados vivos**, Courier sin tope. Ya hecho: separación en el aviso del mapa, el Seguimiento, `status_change` y el drawer; varios mandados en la app ("Pedir otro mandado" en la espera, aviso y hoja "Tus mandados en curso"). **Completado 2026-11-13:** `orderKind` en todas las pushes `order_cancelled` y en las de asignación del plan 93 (la de Courier abre "Mis pedidos" de Courier), y `too_many_active` devuelve el `orderId` y la app abre "Tus mandados en curso" | [`plan/91-pedidos-independientes.md`](plan/91-pedidos-independientes.md) | Antes de la próxima build | Sí (EAS + Play) |
| **Pruebas del backend en su propia base**: hoy `npm test` comparte base y cola con el backend local y falla si este está corriendo | Crear la base con `scripts/replay_schema.sh` y apuntar `npm test` a ella | Cuando moleste o al montar CI | No |

## Pendientes para producción

> **Un solo reloj manda, y es el de Postgres** (ciclo 47). Cualquier vencimiento
> —códigos de entrega y de recojo, refresh tokens— se escribe y se compara con
> `now()` de la base. Comparar contra `Date.now()` del proceso mete un segundo
> reloj en una decisión de seguridad, y con la API y la base en máquinas
> distintas el desfase existe siempre.

> Lista completa, con qué factura llega si se ignora cada una y cómo se arregla:
> **[`plan/46-antes-de-publicar.md`](plan/46-antes-de-publicar.md)**. Lo que ya
> se cerró, y qué bloquea lo que queda:
> **[`plan/47-saneamiento.md`](plan/47-saneamiento.md)**. Las tres primeras de
> abajo son **irreversibles** una vez publicada la app.

| Tarea | Prioridad |
|---|---|
| **Regenerar `google-services.json`** para `pe.mandaditos.app` (ciclo 47): el identificador ya cambió en `app.json`, pero el archivo sigue emitido para el anterior y **el build de Android está roto** hasta que se rehaga en Firebase | **Alta** — bloquea compilar |
| **Respaldar el keystore de firma** (`eas credentials`): perderlo es no poder actualizar nunca la app publicada | **Alta** — antes del primer AAB |
| **Política de privacidad publicada + formulario de Seguridad de los Datos**: la app recoge ubicación precisa, fotos, teléfono y datos de pago. Sin esto el envío se queda bloqueado en la consola | **Alta** — antes del primer AAB |
| **`eas.json` apunta a `https://REEMPLAZAR-CON-LA-URL-DEL-SERVIDOR`** en `preview` y `production`: una build de producción hoy sale sin backend, y arreglarlo es otra build y otra revisión | **Alta** |
| ~~`usesCleartextTraffic: true`~~ | ✅ Hecho (ciclo 47): `app.config.js` lo deja en `true` solo en desarrollo |
| ~~Rotar `CULQI_WEBHOOK_PASS`~~ / ~~split de Culqi~~ | Sin efecto (ciclo 81): Culqi salió del código. Culqi confirmó que no tiene split |
| **Cuenta negocio de Mercado Pago + aplicación Marketplace**: crearla, activar PKCE, registrar Redirect URL y webhook (tópicos Pagos y `mp-connect`), y poner en Railway `MP_CLIENT_ID`, `MP_CLIENT_SECRET`, `MP_REDIRECT_URI`, `MP_WEBHOOK_SECRET`, `APP_URL`, `MERCHANT_PANEL_URL` y `PAYMENT_TOKEN_KEY`. Sin esto **ningún comercio aparece en Courier** | **Alta** — bloquea Courier |
| **Aplicar `76_mercadopago_split.sql`, `77_cobro_courier_cierre.sql` y `78_cobro_qr_manual.sql` en producción** antes de desplegar el backend del ciclo 81: el catálogo consulta `merchant_payment_accounts` y el barrido usa el motivo `SIN_PAGO` | **Alta** — al desplegar |
| ~~Aplicar `84_auditoria_comercios.sql` en producción~~ | ✅ No hace falta (comprobado 2026-10-29): producción ya tenía `MERCHANT` en `admin_audit_target_type_check`, agregado a mano. La 84 existe para que una base reconstruida desde los archivos no vuelva a tener el 500; en producción no hace nada |
| **"Continuar con Google"** (plan 90 §8) — **2026-11-13:** clientes Web (`…c1ka0jk2…`) y Android con la SHA-1 de la firma de Play (`…cnvov8kt…`) creados en `mandaditos-pe`; `GOOGLE_CLIENT_IDS` puesto en Railway y `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` en `eas.json` y en los scripts de `update:*`. **Falta:** publicar a Producción la pantalla de consentimiento, y un cliente Android por cada SHA-1 extra si se quiere probar fuera de Play (EAS upload key para `preview`, debug para el emulador) | **Alta** — antes de probarlo |
| **Respaldar `PAYMENT_TOKEN_KEY`**: perderla deja ilegibles los tokens y obliga a cada comercio a reconectarse | **Alta** |
| ~~Webhook de Culqi sin idempotencia~~ | ✅ Hecho (ciclo 47): cada evento se guarda antes de procesarse y los repetidos se descartan |
| ~~Cambio de tarifa después de un cobro~~ | ✅ Hecho (ciclo 47): 409 `precio_congelado`; el precio se fija al emitir el cargo |
| **Permisos del manifiesto**: revisar el manifiesto FUSIONADO (no `app.json`) antes de cada release. ~~Divulgación destacada (Prominent Disclosure) en la app~~ ✅ Hecho (`backgroundLocation.ts`). Queda pendiente: grabar vídeo demostrativo de 30-60s y llenar formulario de declaración de ubicación en Google Play Console | **Alta** — bloquea aprobación en Play |
| **Formulario de Seguridad de los Datos (Data Safety) en Play Console**: declarar ubicación (primer y segundo plano), datos personales, destinatario, fotos/documentos, pagos con Mercado Pago y token push | **Alta** — obligatorio para publicar |
| **Probar el ciclo 81 en el sandbox de Mercado Pago**: está probado contra un Mercado Pago simulado (OAuth, Yape, Checkout Pro, conciliación, webhook firmado, renovación, revocación), no contra el real | **Alta** — antes del primer cobro real |
| ~~Pedido de comercio que se cocina sin pagar~~ | ✅ Hecho (ciclo 47): la cocina se entera con el webhook, el tablero filtra por pagado y el efectivo sale del checkout de Courier |
| Revocación de sesiones al resetear contraseña (`token_version`) | ✅ Hecho (ciclo 31); refresco de tokens ✅ (ciclo 42) |
| ~~Addenda a los T&C del repartidor~~ | ✅ Hecho (ciclo 72): custodia, traspaso con código, soltar y cobro, aceptadas con una compuerta al entrar. Falta revisión legal y decidir si el piloto firma aparte |
| ~~T&C del cliente — no existen~~ | ✅ Hecho: Modal de Términos y Condiciones y Política de Privacidad con casilla de aceptación obligatoria en el registro ([`RegisterScreen.tsx`](mobile/src/screens/auth/RegisterScreen.tsx) + [`TermsModal.tsx`](mobile/src/components/TermsModal.tsx)) |
| **Addenda a los T&C del repartidor**: custodia y traspaso son obligaciones nuevas que no estaban en la versión que firmó el piloto | **Alta** |
| **Decidir D12 para `item_category = 'DOCUMENTOS'`**: un DNI o un contrato no compensan a nadie y su pérdida perjudica a terceros que no firmaron nada | **Alta** — antes de redactar la cláusula |
| **Verificar el teléfono (o al menos el email)**: hoy la cuenta no se comprueba, así que los frenos del ciclo 38 —que son por cuenta— se evaden registrándose otra vez | Media |
| **Encender `DRIVER_REQUIRES_REVIEW`** al desplegar: con ella apagada cualquiera que se registre puede repartir sin presentar un papel. El aviso de bandeja atrasada (ciclo 43) no sirve de nada hasta entonces | **Alta** — al pasar a producción |
| **Rate limits en memoria del proceso**: con varias instancias cada una cuenta por su lado y el tope real se multiplica. Incluye el `ultimoAvisoDocumentos` del ciclo 43, que haría avisar a cada nodo | Media — antes de escalar a más de una instancia |
| **Rebuild del dev-client** pendiente: `expo-image-manipulator` (ciclo 41) es nativo y sin reconstruir la app las fotos del chat no se pueden enviar | **Alta** — antes de probar las fotos |
| **Poblar `dim_ubicaciones.distrito`**: está vacío, así que `v_demanda_perdida` agrupa todo bajo "(sin zona)" y la parte de *dónde* falta flota no se puede responder | Media |
| **Filtrar mandados por región** (hoy el repartidor ve los de todo el sistema; ver `plan/30`) | Media — cuando se opere fuera de Paita |
| Dockerizar backend + DB para despliegue | Baja |
| Redis para caché/colas | Baja |
| Push notifications (FCM) | Baja |
| Panel admin **web** (el de la app ya existe — ciclo 39) | Baja — cuando las tablas no quepan en un teléfono |
| ~~Revertir `PIURA_CENTER`~~ | ✅ Decidido (2026-10-23): se queda en Paita (`-5.0892, -81.1144`), donde opera el piloto. Vive en `mobile/src/config/geo.ts` |
| **Revertir datos demo courier** en DB: `close_margin_minutes = 0`, `default_prep_minutes = 5`, `delivery_radius_km = 15` y horarios `00:00-23:59` en Pollería El Buen Sabor — restaurar valores reales (margin 10, prep 25, radius 5, horarios 08:00-22:00) | **Alta** — al deployar |
| ~~Quitar debug logs~~ en `useDeviceLocation.ts` y `CourierHomeScreen.tsx` | ✅ Hecho (2026-10-23) |
| **Restaurar `close_margin_minutes`** a 10 en todos los comercios — el filtro `SQL_COMERCIO_PEDIBLE` descarta comercios que ya no dan tiempo de cocinar, y con margin=0 acepta pedidos hasta el último minuto | **Alta** — al deployar |

---

## Archivos de Arquitectura (diagramas)

| Archivo | Contenido |
|---|---|
| `informe.tex/pdf` | Documento completo (requisitos, ER, arquitectura, resiliencia, pagos, pruebas) |
| `casos_de_uso.mmd` | Diagrama de casos de uso |
| `modelo_er.mmd` | Diagrama entidad-relación |
| `diagrama_despliegue.mmd` | Diagrama de despliegue |
| ~~`flujo_financiamiento.mmd`~~ | Diagrama de secuencia de pagos — **el archivo no existe**; el contenido está dentro de `flujo_mandado.mmd` |
| `flujo_mandado.mmd` | Secuencia del camino feliz: crear, ofertar, recoger, entregar, confirmar |
| `flujo_pagos_mercadopago.mmd` | **Ciclo 81:** conectar la cuenta del comercio (OAuth), cobro con Yape y con Checkout Pro, confirmación por webhook o conciliación, vencimiento y reembolso. Reemplaza a `flujo_pagos_culqi.mmd` |
| `flujo_relevo.mmd` | **Ciclo 38:** los cuatro desvíos — nadie lo toma, lo toman y no avanza, percance con el encargo encima (relevo con código), y cancelación tardía del cliente |
