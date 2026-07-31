# Ciclo 15 — Contacto y chat cifrado entre cliente y repartidor

**Depende de:** Ciclo 07 (Socket.IO + tracking), Ciclo 12 (push notifications)

## Motivo

Hoy no hay forma de que cliente y repartidor se comuniquen: ni teléfono visible ni
mensajería. Un repartidor que no encuentra la dirección o necesita confirmar un producto
no tiene canal.

Se agregan dos cosas: **teléfono de la contraparte** (llamada / WhatsApp) y **chat en
tiempo real cifrado de punta a punta**, reusando el Socket.IO del Ciclo 07 (mismo
servidor, misma auth JWT).

## Decisiones tomadas

| # | Decisión | Implicación |
|---|---|---|
| 1 | Teléfono **bidireccional** | Ambos ven el del otro a partir de `ASSIGNED` |
| 2 | **Número real**, sin proxy | Sin costo de Twilio; el corte por estado del pedido es la única mitigación |
| 3 | **Sin ventana de gracia** | El chat se cierra al marcar el pedido entregado |
| 4 | **Solo texto** | Sin adjuntos en v1 |
| 5 | **E2EE** | El servidor no puede leer los mensajes. Ni el admin |
| 6 | **Borrado a las 24 h del cierre** del pedido | Vía `pg_cron` |
| 7 | Sin chat de soporte | La conversación *es* el pedido; modelo simple `order_messages` |

Consecuencias aceptadas de la decisión 5:
- El push **no puede mostrar el contenido**: dice "Nuevo mensaje de Carlos" y nada más.
- **No hay evidencia para disputas.** Irreversible por diseño.
- Reinstalar la app deja ilegibles los mensajes previos (irrelevante con retención de 24 h).

---

## Fase 0 — Fix de seguridad, bloqueante

**`backend/src/ws/tracking.ts` no valida pertenencia a la room.** Hoy `client:subscribe`
hace `socket.join('order:' + orderId)` con la única validación de que `orderId` sea
string: **cualquier usuario autenticado puede unirse a la room de un pedido ajeno y
recibir el GPS del repartidor en vivo.** Es el mismo IDOR que se cerró en
`GET /orders/:id` (Ciclo 14), pero por el canal de socket.

Hay que arreglarlo **antes** de meter chat, o una fuga de ubicación pasa a ser también
una fuga de conversaciones (aunque estén cifradas, se filtra quién habla con quién y
cuándo).

- Helper `authorizeOrder(socket, orderId)`: consulta `orders` + `deliveries` y cachea el
  resultado en `socket.data.orderIds: Set<string>`.
- Aplicarlo a `client:subscribe`, `driver:status` y `driver:gps`. **El cache es
  obligatorio en `driver:gps`**: son varios eventos por segundo, no puede haber una query
  por tick (ver Ciclo 07, volumen de escrituras).
- Un `client:subscribe` a un pedido ajeno responde `error` y no hace `join`.
- Agregar `socket.join('user:' + userId)` en `connection` — lo necesita el chat.

*Verificable:* con tokens de dos clientes distintos, B se suscribe al pedido de A y no
recibe ningún `driver:location`; A sigue viendo el GPS sin perder frecuencia.

---

## Parte 1 — Teléfono

`users.phone` ya existe, se captura en registro (`isValidPeruPhone`) y se expone en
`/auth/*`. Lo que falta es exponerlo **en el contexto de un pedido**.

### Endpoint dedicado, no `mapOrder`

`mapOrder()` sirve a tres endpoints con reglas de autorización distintas
(`/orders`, `/orders/available`, `/orders/:id`); meter PII ahí obliga a razonar sobre las
tres a la vez. En su lugar: **`GET /orders/:id/contact`**, un solo punto de control.

Lo único que se agrega a `mapOrder` es `clientName` (el repartidor necesita saber a quién
entrega), visible solo para el repartidor asignado. Requiere firma
`mapOrder(row, viewer)` — hay 4 call sites.

### Reglas de visibilidad (en el servidor, nunca en la UI)

| Quién pide | Estado del pedido | Recibe |
|---|---|---|
| Cliente dueño | `ASSIGNED` … `DELIVERED` | Nombre + teléfono del repartidor |
| Repartidor asignado | `ASSIGNED` … `DELIVERED` | Nombre + teléfono del cliente |
| Repartidor no asignado | cualquiera | `403` |
| Cualquiera | `COMPLETED_CONFIRMED` / `CANCELLED` | `403` |
| `PLATFORM_ADMIN` | — | `403` |

El repartidor ve el teléfono **después de aceptar**, no en la lista de disponibles.

Respuesta: `{ counterpartRole, counterpartId, name, phone, canCall }` — solo la
contraparte, nunca ambos lados.

**No loguear `phone`** en los `console.error` de estos handlers.

### Deep links

- Llamada: `Linking.openURL('tel:+51…')`. `Linking` es de `react-native` core.
- WhatsApp: **`https://wa.me/51…`, no `whatsapp://send`.** El bloque `<queries>` de
  `mobile/android/app/src/main/AndroidManifest.xml` solo declara el scheme `https`; con
  scheme custom, `canOpenURL` devuelve `false` en Android 11+ y habría que editar un
  manifest generado por prebuild. `wa.me` sobre https abre igual la app si está instalada.
- Normalizar antes de armar la URL: `users.phone` acepta `+51999999999`, `999999999` y
  `51999999999`. Agregar `toE164Peru()` y `toWhatsappNumber()` en `mobile/src/utils/index.ts`.
- `openURL` en try/catch con `Alert` de fallback. No usar `canOpenURL` para `tel:`.

### Archivos

| Archivo | Cambio |
|---|---|
| `backend/src/routes/orders.ts` | `GET /orders/:id/contact`; `clientName` en `mapOrder(row, viewer)` |
| `mobile/src/types/index.ts` | `clientName?` en `Order`; tipo `OrderContact` |
| `mobile/src/services/orderService.ts` | `getContact(orderId)` |
| `mobile/src/components/DriverInfoCard.tsx` | Reescribir como `ContactCard.tsx` — hoy es código muerto y ya tiene una prop `driverPhone` sin consumidor |
| `mobile/src/screens/client/TrackingScreen.tsx` | Reemplazar el bloque `driverCard` por `<ContactCard />` |
| `mobile/src/screens/driver/ActiveDeliveryScreen.tsx` | Insertar la tarjeta entre `DeliveryStepIndicator` y el mapa |

---

## Parte 2 — Cifrado de punta a punta

### Por qué es viable acá

Las decisiones 3 y 6 abaratan mucho el E2EE: los problemas que normalmente lo vuelven
caro —backup de claves, historial de años, multi-dispositivo, recuperar conversaciones
tras reinstalar— casi desaparecen cuando la conversación vive horas y muere con el pedido.

**Sin módulos nativos nuevos.** `@noble/curves` y `@noble/ciphers` (2.2.0) son JS puro y
auditadas, así que no requieren otro `prebuild` — relevante por lo que costó el
dev-client del Ciclo 14. `expo-secure-store` sí es nativo, pero ya entra en el prebuild
existente; instalar con `npx expo install expo-secure-store` para que resuelva la versión
compatible con SDK 56 (la de npm, 57.x, es para SDK 57).

### Esquema criptográfico

- Par **X25519** por usuario, generado al primer login tras la actualización.
- Privada en `expo-secure-store` (Keychain / Android Keystore). **Nunca sale del device.**
- Pública publicada en `users.public_key`.
- Secreto compartido por **ECDH X25519**, derivado a clave simétrica con **HKDF-SHA256**.
- Cifrado con **XChaCha20-Poly1305** (AEAD): nonce de 24 bytes aleatorio por mensaje.
- AAD = `orderId` + `senderId`, para que un ciphertext no se pueda reubicar en otra
  conversación.

### Rotación y clave del emisor

El receptor deriva el secreto con `ECDH(priv_receptor, pub_emisor)`. Si el emisor rotó su
clave (reinstalación), el receptor necesita saber **cuál** usar. Por eso cada mensaje
guarda `sender_public_key` (32 bytes): el receptor siempre puede derivar sin ambigüedad,
y si aun así falla el descifrado muestra un placeholder "Mensaje no disponible" en vez de
romper la pantalla.

### Precondición

El chat requiere que **ambos** tengan clave pública publicada. Si falta la de la
contraparte, la UI muestra "Chat no disponible todavía" y ofrece el teléfono. El
endpoint de envío devuelve `NO_PUBLIC_KEY`.

### Archivos

| Archivo | Contenido |
|---|---|
| `mobile/src/lib/e2ee.ts` (nuevo) | `getOrCreateKeyPair()`, `deriveSharedKey(privKey, peerPubKey)`, `encryptMessage()`, `decryptMessage()` |
| `mobile/src/services/keyService.ts` (nuevo) | `publishPublicKey()`, `getPublicKey(userId)` |
| `backend/src/routes/auth.ts` | `PUT /auth/public-key`; incluir `publicKey` en `/auth/me` |
| `backend/src/routes/messages.ts` | `GET /users/:id/public-key` — solo si el solicitante comparte un pedido activo con ese usuario |

---

## Parte 3 — Esquema de base de datos

Archivo nuevo: **`backend/src/schema/07_order_messages.sql`**.

```sql
-- ============================================================
-- Clave pública E2EE por usuario (X25519, base64)
-- ============================================================
ALTER TABLE users ADD COLUMN IF NOT EXISTS public_key VARCHAR(64);

-- ============================================================
-- TABLA: ORDER_MESSAGES — chat 1:1 cliente ↔ repartidor por pedido
-- ============================================================
-- El servidor NO puede leer el contenido: solo almacena el ciphertext.
--
-- RLS habilitado SIN políticas a propósito: el mobile no usa Supabase Auth
-- (auth.uid() es null) y la anon key es pública, así que el único predicado
-- seguro sería `false` — que es justo lo que da RLS sin políticas. Todo acceso
-- pasa por el backend Express con el pool pg, que bypasea RLS.
-- NO agregar políticas permisivas para "arreglar" el warning del linter.
CREATE TABLE IF NOT EXISTS order_messages (
    id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id          UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    sender_id         UUID NOT NULL REFERENCES users(id),
    recipient_id      UUID NOT NULL REFERENCES users(id),
    ciphertext        TEXT NOT NULL,
    nonce             VARCHAR(48) NOT NULL,
    sender_public_key VARCHAR(64) NOT NULL,
    client_msg_id     VARCHAR(64) NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    read_at           TIMESTAMPTZ,
    CONSTRAINT order_messages_ciphertext_len CHECK (char_length(ciphertext) BETWEEN 1 AND 4000),
    CONSTRAINT order_messages_not_self CHECK (sender_id <> recipient_id)
);

-- Idempotencia: el mismo mensaje puede llegar por socket, por retry REST y por
-- el replay de la cola offline. Solo se persiste una vez.
CREATE UNIQUE INDEX IF NOT EXISTS uq_order_messages_client_msg
    ON order_messages (sender_id, client_msg_id);

-- Paginación keyset del historial (más nuevo primero).
CREATE INDEX IF NOT EXISTS idx_order_messages_order_created
    ON order_messages (order_id, created_at DESC, id DESC);

-- Contador de no leídos sin escanear la tabla.
CREATE INDEX IF NOT EXISTS idx_order_messages_unread
    ON order_messages (recipient_id, order_id)
    WHERE read_at IS NULL;

ALTER TABLE order_messages ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE order_messages IS
  'Chat E2EE por pedido. El servidor solo almacena ciphertext. RLS enabled sin políticas = deny-all para anon; acceso exclusivo del backend Express vía pool pg.';
```

### Notas de diseño

**`TIMESTAMPTZ` en vez de `TIMESTAMP`.** El resto del esquema usa `TIMESTAMP` sin zona;
acá se desvía a propósito porque los cursores de paginación viajan como ISO string y se
comparan contra la columna — con `TIMESTAMPTZ` la comparación no depende del `TimeZone`
de la sesión del pooler.

**`read_at` por fila, no una tabla `order_chat_reads`.** El chat es estrictamente 1:1, no
hay fan-out. Marcar leído es un solo `UPDATE ... WHERE recipient_id = $me AND order_id = $o
AND read_at IS NULL`, ejecutado al abrir la pantalla y al volver a foreground — no por
mensaje. Además da el "visto" por mensaje, que un `last_read_at` agregado no permite.

**Sin tabla de conversaciones.** La conversación es el pedido: `order_id` es la clave
natural, los participantes salen de `orders.client_id` + `deliveries.driver_id`, y el
ciclo de vida es el mismo. (Revisar si alguna vez entra chat de soporte — ver decisión 7.)

### Retención

```sql
-- Borra conversaciones 24 h después de que el pedido llegó a estado terminal.
SELECT cron.schedule('purge-order-messages', '0 * * * *', $$
  DELETE FROM order_messages m
  USING orders o
  WHERE m.order_id = o.id
    AND o.status IN ('COMPLETED_CONFIRMED', 'CANCELLED')
    AND m.created_at < now() - interval '24 hours'
$$);
```

Se cuenta desde el cierre del pedido, no desde el envío del mensaje, para que una entrega
larga no pierda el principio de la conversación a mitad de camino.

---

## Parte 4 — Contrato de eventos Socket.IO

**El chat rutea por rooms de usuario (`user:<userId>`), no por la room del pedido.**
Razones:

1. La room del pedido arrastra el problema de membresía de la Fase 0 y hoy la usa el GPS;
   separar canales limita el radio de explosión.
2. El destinatario tiene que recibir el mensaje **aunque no tenga ese chat abierto**
   (badge de no leídos desde otra pestaña).
3. La presencia para decidir si mandar push sale de `io.in('user:'+id).fetchSockets()`,
   sin mapas manuales.

| Evento | Dirección | Payload |
|---|---|---|
| `chat:send` | cliente → server | `({ orderId, clientMsgId, ciphertext, nonce, senderPublicKey }, ack)` |
| `chat:read` | cliente → server | `{ orderId }` |
| `chat:presence` | cliente → server | `{ orderId: string \| null }` — qué chat tiene abierto |
| `chat:message` | server → `user:<sender>` y `user:<recipient>` | `ChatMessage` |
| `chat:receipt` | server → `user:<sender>` | `{ orderId, readerId, readAt, messageIds }` |
| `chat:error` | server → emisor | `{ orderId?, clientMsgId?, code, message }` |

Tipos (idénticos en **los dos** archivos duplicados — `backend/src/ws/events.ts` y
`mobile/src/ws/types.ts`; el de mobile además tiene tipos de Queue al final, no copiar el
archivo entero):

```ts
export interface ChatMessage {
  id: string
  orderId: string
  senderId: string
  recipientId: string
  ciphertext: string
  nonce: string
  senderPublicKey: string
  clientMsgId: string
  createdAt: string
  readAt: string | null
}

export type ChatSendAck =
  | { ok: true; message: ChatMessage }
  | { ok: false; code: 'NOT_PARTICIPANT' | 'ORDER_CLOSED' | 'NO_PUBLIC_KEY' | 'INVALID' | 'RATE_LIMITED'; message: string }
```

`chat:send` **persiste antes de emitir**, para que el broadcast lleve el `id` y el
`createdAt` canónicos y el orden sea el de la DB. El costo es un round-trip al pooler; la
UI ya muestra la burbuja optimista.

---

## Parte 5 — Backend

| Archivo | Contenido |
|---|---|
| `backend/src/ws/io.ts` (nuevo) | Singleton del `Server` para que las rutas REST emitan sin importar `tracking.ts` (evita el ciclo `routes → ws/tracking → db`). `setIo`, `getIo`, `isUserOnline(userId, forOrderId?)` |
| `backend/src/services/chat.ts` (nuevo) | Toda la lógica de dominio, compartida entre el handler de socket, la ruta REST y `/offline/sync` — **una sola** implementación de autorización e inserción |
| `backend/src/ws/tracking.ts` | Fase 0 + handlers `chat:send`, `chat:read`, `chat:presence` delegando en `services/chat.ts`. Validación con `zod` (ya es dependencia) |
| `backend/src/routes/messages.ts` (nuevo) | Endpoints REST. **Registrar en `backend/src/index.ts`** junto a los otros routers |
| `backend/src/routes/offline.ts` | Agregar `'CHAT_MESSAGE'` al `z.enum` y su rama |
| `backend/src/types/db.ts` | `DbOrderMessage` |

### `services/chat.ts`

- `getParticipants(orderId)` → `{ clientId, driverId, status }` (una query con join a `deliveries`).
- `assertCanChat(orderId, userId)` → `{ recipientId, status }` o lanza. El emisor debe ser
  `client_id` o el `driver_id` asignado; debe haber repartidor; el estado no puede ser
  `PENDING_ASSIGNMENT` ni terminal (**sin gracia** — decisión 3).
- `persistMessage(...)` — insert idempotente:
  ```sql
  INSERT INTO order_messages
    (order_id, sender_id, recipient_id, ciphertext, nonce, sender_public_key, client_msg_id)
  VALUES ($1,$2,$3,$4,$5,$6,$7)
  ON CONFLICT (sender_id, client_msg_id)
    DO UPDATE SET ciphertext = order_messages.ciphertext
  RETURNING *
  ```
  El `DO UPDATE` no-op (en vez de `DO NOTHING`) hace que `RETURNING` devuelva la fila
  también en el caso de conflicto, así el reenvío desde la cola offline recibe el mensaje
  original en vez de `null`.
- `deliverMessage(message)` — emite `chat:message` a ambas rooms de usuario; si el
  destinatario no está online **con ese chat abierto**, dispara
  `notifyUser(recipientId, senderName, 'Nuevo mensaje', { type: 'chat_message', orderId })`.
  **Sin preview del contenido: el servidor no puede leerlo** (decisión 5).
- `markRead(orderId, readerId)` → `UPDATE ... RETURNING id` + emite `chat:receipt`.
- Rate limit en memoria: `Map<userId, number[]>`, ventana deslizante, 20 mensajes / 10 s.
  Es anti-abuso, no anti-volumen — los mensajes son de baja frecuencia, nada que ver con
  el throttle de GPS del Ciclo 07, y cada uno se escribe una sola vez.

### Endpoints REST

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/orders/:id/messages?before=<ISO>&beforeId=<uuid>&limit=50` | Historial, keyset paginado, más nuevo primero. `limit` clampeado a 100 |
| POST | `/orders/:id/messages` | Fallback cuando el socket está caído. Idempotente; emite por socket igual |
| PUT | `/orders/:id/messages/read` | Marca leídos + emite acuse |
| GET | `/messages/unread` | `[{ orderId, unreadCount, lastMessageAt }]` para poblar badges al arrancar |
| GET | `/users/:id/public-key` | Clave pública de la contraparte, solo si comparten pedido activo |

```sql
-- Historial: keyset con comparación de fila, apoyado en el índice compuesto
SELECT id, order_id, sender_id, recipient_id, ciphertext, nonce,
       sender_public_key, client_msg_id, created_at, read_at
FROM order_messages
WHERE order_id = $1
  AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::uuid))
ORDER BY created_at DESC, id DESC
LIMIT $4
```

Autorización del historial **más estricta que `GET /orders/:id`**: ahí un repartidor no
asignado puede ver un pedido `PENDING_ASSIGNMENT` para decidir si lo acepta; acá no —
solo `client_id` y el `driver_id` de `deliveries`. Sin excepción para admin.

En `/offline/sync`, el `recipient_id` se **resuelve en el servidor**, nunca se toma del
payload.

---

## Parte 6 — Mobile

| Archivo | Contenido |
|---|---|
| `mobile/src/store/chatStore.ts` (nuevo) | Store zustand separado |
| `mobile/src/services/chatService.ts` (nuevo) | `getHistory`, `send`, `markRead`, `getUnreadSummary`. Exportar en `services/index.ts` |
| `mobile/src/hooks/useChatSocket.ts` (nuevo) | Hook **global**, montado una sola vez |
| `mobile/src/hooks/useOrderChat.ts` (nuevo) | Hook por pantalla: historial, presencia, marcar leído, paginación |
| `mobile/src/screens/chat/ChatScreen.tsx` (nuevo) | Una sola pantalla para ambos roles |
| `mobile/src/components/chat/` (nuevo) | `MessageBubble`, `ChatInput`, `ChatDateSeparator`, `UnreadBadge` |
| `mobile/src/navigation/RootNavigator.tsx` | Registrar `Chat`; montar `useChatSocket` |
| `mobile/src/types/navigation.ts` | `Chat: { orderId, counterpartName? }` en `RootStackParamList` |

### `chatStore` — store nuevo, no extender `orderStore`

`orderStore` es CRUD de pedidos con un `isLoading` **global compartido**; los mensajes
tienen su propio ciclo (histórico paginado, estado optimista por mensaje, contadores) y
ese `isLoading` compartido rompería la UI.

```ts
messagesByOrder: Record<string, ChatMessage[]>          // ASC por createdAt
plaintextByMsg: Record<string, string>                  // descifrado, solo en memoria
unreadByOrder: Record<string, number>
statusByMsg: Record<string, 'sending'|'sent'|'failed'|'queued'>
cursorByOrder: Record<string, Cursor | null>
```

`sendMessage`: genera `clientMsgId`, cifra, inserta burbuja optimista, intenta
`emit('chat:send', …, ack)` con timeout ~5 s → si el socket está caído o no llega el ack,
`POST /orders/:id/messages` → si falla por red, `enqueue('CHAT_MESSAGE', …)` y estado
`queued`. `receiveMessage` deduplica por `clientMsgId` (reemplaza la optimista) y por `id`.

**El texto plano nunca se persiste en el device**: se descifra en memoria al cargar el
historial. Si el usuario cierra la app, se vuelve a descifrar al abrir.

`reset()` hay que llamarlo desde `logout()` en `mobile/src/store/authStore.ts` — si no, el
siguiente usuario del dispositivo ve las conversaciones del anterior.

### Cola offline

Usar `mobile/src/lib/offlineStorage.ts` + `POST /offline/sync` con el tipo `CHAT_MESSAGE`,
**no** el `QueueManager` de `mobile/src/queue/`: ese tiene `ttlMs: 300000` (5 min) y
`maxRetries: 3` y descarta en silencio — inaceptable para un mensaje que el usuario cree
haber enviado. `offlineStorage` persiste en archivo, aguanta 1000 eventos y no tiene TTL.

**Trampa verificada:** `mobile/src/services/api.ts` encola automáticamente cuando
`shouldQueueRequest(path, method)` da true. `/orders/:id/messages` **no** matchea ninguno
de sus patrones, así que no hay doble encolado. **No agregarlo** a esa lista — el manejo
offline del chat va en el store.

La idempotencia por `(sender_id, client_msg_id)` es lo que hace seguro todo esto.

### Navegación

`Chat` va en el **root stack**, siguiendo el precedente de `Payment`, con presentación
`card` (no `fullScreenModal`) para tener botón de volver nativo.

Dos detalles que rompen si se pasan por alto:
- En `RootNavigator.tsx` la rama del driver registra **solo** `<Stack.Screen name="DriverTabs">`
  sin fragmento. Hay que envolverla en `<>…</>` y registrar `Chat` en **ambas** ramas, o el
  repartidor no puede navegar ahí.
- `DriverTabs` hoy tipa `undefined` en `RootStackParamList`; pasa a
  `NavigatorScreenParams<DriverTabParamList>`.
- Navegar de un tab al stack padre requiere `CompositeNavigationProp` (mismo patrón que ya
  se usó para `Payment` en el Ciclo 14).

### Badges

`tabBarBadge` en `ClientTabs.tsx` (tab `Tracking`) y `DriverTabs.tsx` (tab
`ActiveDelivery`), leyendo el total del `chatStore`. **Si el selector devuelve un objeto o
array nuevo en cada llamada, usar `useShallow`** — precedente documentado en
`mobile/src/screens/driver/HomeScreen.tsx`, donde eso causó un bucle de renders.

### Push

- `mobile/src/services/notifications.ts`: agregar `'chat_message'` a `PushNotificationData['type']`.
- `useNotificationNavigator`: `case 'chat_message'` → `navigate('Chat', { orderId })`.
  Funciona porque `useNavigation()` dentro de `NotificationGate` cae al
  `NavigationContainerRefContext`, que resuelve a nivel root — donde vive `Chat`.
- **Bug preexistente a arreglar de paso:** ese mismo switch hace `navigate('Tracking')`
  para `status_change` y `navigate('Earnings')` para `payment_received`, pero `Tracking` no
  existe en `DriverTabParamList` y un cliente no tiene `Earnings`. Hoy fallan en silencio
  según el rol.

---

## Parte 7 — Entrega garantizada

| Situación del destinatario | Mecanismo |
|---|---|
| App abierta, chat abierto | `chat:message` por socket → render directo |
| App abierta, otra pantalla | `chat:message` → `chatStore` incrementa no leídos → badge |
| App en background o cerrada | Push sin preview: "Nuevo mensaje de Carlos" |
| Socket caído, red OK | Envío por `POST /orders/:id/messages`; recepción se recupera al reconectar con `GET /orders/:id/messages` |
| Sin red | Cola offline → se envía al reconectar, una sola vez (idempotencia) |

La detección de "está online" combina **dos** señales: existe un socket en `user:<id>`
**y** ese socket declaró `activeChatOrderId === orderId` vía `chat:presence`. Solo con la
primera, un socket que sobrevive unos segundos en background haría que el push nunca
salga. El cliente emite `chat:presence` en mount/unmount y en los cambios de `AppState`
(el patrón ya está en `mobile/src/hooks/useNotifications.ts`).

---

## Ciclo de vida

| Estado del pedido | Chat | Teléfono |
|---|---|---|
| `PENDING_ASSIGNMENT` | No existe (sin repartidor) | Oculto |
| `ASSIGNED` … `IN_TRANSIT` | Lectura + escritura | Visible |
| `DELIVERED` | **Cerrado**, solo lectura | Oculto |
| `COMPLETED_CONFIRMED` / `CANCELLED` | Solo lectura, banner "Conversación cerrada" | Oculto |
| +24 h del cierre | Borrado por `pg_cron` | — |

El servidor es el que corta; la UI solo esconde el botón.

---

## Orden de implementación

| Fase | Contenido | Verificable con |
|---|---|---|
| **0** | Fix de membresía de rooms + `user:<id>` | Cliente B no recibe el GPS del pedido de A; A no pierde frecuencia |
| **1** | Teléfono backend | curl: driver no asignado → 403; tras aceptar → 200; tras cerrar → 403 |
| **2** | Teléfono mobile | En dispositivo: Llamar abre el marcador; WhatsApp abre la conversación |
| **3** | E2EE: claves, `PUT /auth/public-key`, `lib/e2ee.ts` | Dos usuarios publican clave; test de ida y vuelta cifrar/descifrar |
| **4** | DB + backend del chat | Dos sockets: A envía, B recibe; reenviar el mismo `clientMsgId` no duplica (`SELECT count(*)`); un tercero recibe 403 |
| **5** | Chat en mobile | Dos dispositivos intercambian mensajes; al reabrir la app el historial se recupera y se descifra |
| **6** | Push, no leídos, cola offline | Con la app cerrada llega el push y abre el chat correcto; en modo avión el mensaje sale solo al recuperar red, una vez |
| **7** | Ciclo de vida, `pg_cron`, docs | Al marcar entregado el input se bloquea; actualizar `AGENTS.md` |
| **8** | `GET /orders/driver/active` | Ver riesgo R1 |

---

## Riesgos conocidos

**R1 — El repartidor pierde su pedido activo al reiniciar la app.** `activeOrder` solo se
puebla en `acceptOrder()` / `updateDeliveryStatus()` del store; no hay endpoint que
devuelva la entrega en curso de un driver (`/orders` filtra por `client_id`,
`/orders/available` solo `PENDING`, `/orders/driver/earnings` solo completados). Tras un
restart, `ActiveDeliveryScreen` muestra el `EmptyState` y **el repartidor se queda sin
acceso al chat ni al teléfono de su entrega en curso.** Es la fase 8 y no es opcional.

**R2 — Sin evidencia para disputas.** Consecuencia aceptada del E2EE. Si más adelante
aparece la necesidad legal de conservar conversaciones, no se puede aplicar
retroactivamente.

**R3 — Números reales expuestos.** Sin proxy, el celular del repartidor queda en el
historial de llamadas del cliente para siempre. El corte por estado del pedido no evita
que el número ya haya sido guardado. Mitigación futura: proxy tipo Twilio (decisión 2).

**R4 — Los tipos de socket están duplicados** en `backend/src/ws/events.ts` y
`mobile/src/ws/types.ts`. Editar **los dos en el mismo commit** o el contrato se desincroniza
en silencio (TypeScript no cruza los dos proyectos).
