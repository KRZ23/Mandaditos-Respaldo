# Ciclo 34 — Calificaciones, comentarios y perfil público del repartidor

**Depende de:** Ciclo 27 (el repartidor sale de `deliveries`, no de `orders.driver_id`) y del ciclo 28
(reglas de PII y una sola fuente de verificación).

> **ESTADO: IMPLEMENTADO**.

## Qué había

El perfil del repartidor (`driver/ProfileScreen.tsx`) mostraba `--` fijo en Entregas, Calificación y
Días activo: sin fetch, sin endpoint, sin datos. El cliente no tenía forma de decir cómo le fue con
su repartidor ni de saber quién lo va a recoger: el contacto solo existía dentro de un pedido activo
y moría con él.

## Lo que se hizo

### 1. Base de datos (`ciclo_34_clasificaciones`)

- `users.vehicle_plate VARCHAR(20)` — matrícula del repartidor, editable por él mismo.
- `driver_reviews`:
  - `order_id UUID UNIQUE` — **una review por pedido**; el doble voto devuelve 409 `review_exists`.
  - `rating SMALLINT CHECK (rating BETWEEN 1 AND 5)`.
  - `comment TEXT` máx. 500 caracteres (validado en el endpoint, no en la base).
  - `ON DELETE CASCADE` sobre `orders` — patrón `order_bids`: el ciclo 18 **borra** los pedidos
    cancelados, y sin la cascada borrar un pedido con review fallaría por clave foránea.
  - RLS **enabled sin políticas** — patrón `order_messages`/`order_audit`: solo el backend expresa;
    las tablas privadas no se exponen al API de PostgREST.
- **OLTP puro. El DW y los triggers no se tocan.** Una calificación no es un monto financiero:
  `fn_sincronizar_pedido`/`fn_sincronizar_pago` siguen intactos. La consistencia la garantiza el
  endpoint (transacción simple: INSERT en `driver_reviews`).

### 2. API

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| `PUT` | `/auth/me` | JWT | Actualiza `firstName`/`lastName`/`phone`/`vehiclePlate` (≤20) — todo opcional |
| `POST` | `/orders/:id/review` | JWT (CLIENT) | Califica: `{ rating: 1..5, comment? }`. 409 `review_exists` (doble voto), 403 si no es dueño, 409 si no hay repartidor asignado, 409 si la orden no está `COMPLETED_CONFIRMED` |
| `GET` | `/drivers/:id/profile` | JWT | Perfil público: nombre, matrícula, rating, entregas, comentarios |
| `GET` | `/drivers/me/stats` | JWT (DRIVER) | Stats del perfil propio: entregas, rating, review count, días activos, `vehiclePlate` |

**Reglas de PII (ciclo 28):** el perfil público **no** expone email, teléfono ni `public_key`. El
teléfono sigue saliendo solo por `GET /orders/:id/contact` con pedido activo. El autor de cada
comentario es **primer nombre + inicial del apellido** (`María G.`), no el nombre completo.

**De dónde sale el repartidor del pedido:** de `deliveries` (JOIN con `deliveries.status` — el
driver asignado es el de la fila de `deliveries`), **no** de `orders.driver_id` que dejó de existir
en el ciclo 27.

### 3. Móvil

- `services/driverService.ts`: `getProfile(driverId)` + `getMyStats()`.
- `services/orderService.ts`: `submitReview(orderId, { rating, comment })`.
- `services/authService.ts`: `updateProfile(patch)`; `store/authStore.ts`: `updateUser(patch)`.
- `screens/driver/ProfileScreen.tsx` — **stats reales** (reemplaza los `--`):
  - Entrega, rating y días activos vienen de `GET /drivers/me/stats` (con `ActivityIndicator`).
  - La **matrícula se edita en el propio perfil**: input + guardar → `PUT /auth/me` → `updateUser` →
    `notify.success`.
  - Botón **"Ver cómo me ven"** → `DriverProfile` con el propio id.
- `screens/client/DriverProfileScreen.tsx` (nuevo): perfil público — avatar, estrellas (vacías si no
  hay reviews), entregas, matrícula y comentarios con su autor abreviado. En `RootNavigator` como
  screen del Stack Root (`headerShown: false`), visible para ambos roles.
- `screens/client/TrackingScreen.tsx`:
  - Tras confirmar (`COMPLETED_CONFIRMED`) y con repartidor asignado → botones **"Calificar
    repartidor"** (modal 5 estrellas + comentario opcional, ≤500) y **"Ver perfil"**.
  - El doble voto no rompe la pantalla: el 409 `review_exists` llega intacto por el canal del ciclo 29.
- `components/ContactCard.tsx`: botón **"Perfil"** junto a Llamar/WhatsApp/Chat cuando la contraparte
  es DRIVER.

## Qué no se hizo (a propósito)

- **Puntualidad / respuesta / amabilidad por separado**: una sola estrella por ahora; desglosar
  dimensiones no cambia el flujo y sí añade UI.
- **Respuesta del repartidor a la review**: el comentario es unidireccional; responder requiere
  moderación y no entra en el ciclo.
- **Filtro de comentarios**: se muestran todos; con volumen se agregará paginación.
- **Rating en `SearchingSheet`/lista de ofertas**: el perfil ya está a un toque; meter estrellas en
  la hoja de ofertas es decisión de producto.
- **DW**: ver sección 1 — una review no es dinero.

## Archivos

- `backend/src/routes/drivers.ts` (nuevo), `backend/src/routes/orders.ts` (`POST .../review`),
  `backend/src/routes/auth.ts` (`PUT /auth/me`), `backend/src/index.ts`, `backend/src/types/db.ts`.
- `mobile/src/services/driverService.ts` (nuevo), `mobile/src/services/orderService.ts`,
  `mobile/src/services/authService.ts`, `mobile/src/services/index.ts`,
  `mobile/src/screens/client/DriverProfileScreen.tsx` (nuevo),
  `mobile/src/screens/driver/ProfileScreen.tsx`, `mobile/src/screens/client/TrackingScreen.tsx`,
  `mobile/src/components/ContactCard.tsx`, `mobile/src/types/index.ts`,
  `mobile/src/types/navigation.ts`, `mobile/src/navigation/RootNavigator.tsx`,
  `mobile/src/store/authStore.ts`.
