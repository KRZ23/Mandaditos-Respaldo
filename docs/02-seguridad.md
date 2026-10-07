# 2. Capas de seguridad

> Cada capa indica **dónde está en el código** y **cómo se comprobó**. Las pruebas son
> reproducibles: `backend/perf/escenarios/05_seguridad.js` (31 comprobaciones contra la API) y
> `backend/perf/verificar_bd.sql` (catálogo de Postgres). Resultados guardados en
> `backend/perf/resultados/`.

```mermaid
flowchart TB
    A["1 · Transporte<br/>TLS 1.3, HSTS, HTTP→HTTPS, app sin tráfico en claro"] --> B
    B["2 · Borde y red<br/>Railway edge · base solo en red privada · sin proxy TCP público"] --> C
    C["3 · Aplicación HTTP<br/>helmet · CORS · tope de 64 KB · límites de peticiones"] --> D
    D["4 · Identidad<br/>JWT HS256 fijo · bcrypt 12 · refresh rotado · revocación por versión"] --> E
    E["5 · Autorización<br/>roles · propiedad del recurso · estado de cuenta"] --> F
    F["6 · Validación<br/>zod en cada entrada · SQL parametrizado · archivos sin URL pública"] --> G
    G["7 · Base de datos<br/>RLS deny-all · REVOKE · security_invoker · hashes · CHECK/FK · retención"]
    G --> H["8 · Dispositivo<br/>chat E2EE · llave privada en Keystore"]
```

## 2.1 Transporte y red

| Control | Implementación | Evidencia |
|---|---|---|
| HTTPS obligatorio | Certificado Let's Encrypt para `api.mandaditos.codigma.pe` (vence 2026-12-25, Railway lo renueva) | `resultados/produccion_tls_cabeceras.txt`: emisor `Let's Encrypt YE1` |
| TLS moderno | Negociado **TLS 1.3**, `TLS_AES_256_GCM_SHA384` | idem |
| HTTP → HTTPS | `http://` responde **301** a `https://` | idem |
| HSTS | `Strict-Transport-Security: max-age=31536000; includeSubDomains` | idem |
| App sin tráfico en claro | `mobile/app.config.js`: `usesCleartextTraffic` solo en desarrollo; las builds `preview` y `production` apuntan a `https://` (`mobile/eas.json`) | Revisado en el manifiesto del APK compilado (plan 79) |
| Base de datos no expuesta | Postgres escucha solo en la red privada de Railway; **sin proxy TCP público**. Los proxies temporales de la migración se borraron al terminar | Plan 78, partes 4-5 |
| Conexión backend → base cifrada | `pg` con SSL (`backend/src/db.ts`); el servidor reporta `ssl = on` | `resultados/bd_copia_produccion.txt` §11 |
| Socket.IO por WSS | Mismo dominio y certificado; el DNS va sin proxy de Cloudflare para no cortar conexiones largas | Plan 78, parte 6 |

## 2.2 Aplicación HTTP (Express)

| Control | Implementación | Evidencia |
|---|---|---|
| Cabeceras de seguridad | `helmet()` en `backend/src/index.ts`: CSP, HSTS, `nosniff`, `X-Frame-Options`, `Referrer-Policy: no-referrer`, sin `X-Powered-By` | k6 grupo 4 (5/5) y cabeceras reales de producción |
| CORS | `CORS_ORIGINS` definido en producción con el dominio de la landing (verificado en el ciclo 78). La app no envía `Origin` y el token va en `Authorization`, no en cookie | Variable en Railway |
| Tope del cuerpo | `express.json({ limit: '64kb' })`; multer 5 MB solo para fotos | k6: cuerpo de 100 KB → **413** |
| IP real tras el proxy | `TRUST_PROXY=2`, medido; Railway descarta el `X-Forwarded-For` del cliente | Plan 78 (PR #5) |
| Sin archivos estáticos | `/uploads` no se monta desde el ciclo 28; las fotos salen por rutas con sesión que comprueban si quien pide es parte del pedido | k6 y producción: `/uploads/...` → **404** |

### Límites de peticiones (`backend/src/middleware/rateLimit.ts`)

| Límite | Ventana | Clave | Qué frena |
|---|---|---|---|
| Login | 10 / 15 min | IP | Diccionario de contraseñas |
| Registro | 5 / hora | IP | Granjas de cuentas |
| Recuperar contraseña | 5 / 15 min | IP | Bombardeo de correos |
| Consumir token de recuperación | 10 / 15 min | IP | Prueba de tokens en ráfaga |
| Renovar sesión (refresh) | 10 / 15 min | IP | Enumeración de refresh tokens |
| Crear mandado | 5 / hora | usuario | Spam de push a toda la flota |
| Ofertar | 30 / min | usuario | Spam de push al cliente |
| Código de entrega (6 dígitos) | 5 / min | usuario | Fuerza bruta del código |
| Libro de Reclamaciones / borrado web | 5 / 15 min | IP | Llenado de bandejas |
| Escrituras en general | 240 / min | IP | Bucles de la app o colas offline que tumben el servidor |
| Chat (Socket.IO) | 20 mensajes / 10 s | usuario | Flood del chat |

Comprobado con k6 (grupo 7): intentos 1-10 de login con clave errada → 401; el **11.º → 429**;
con la IP bloqueada **ni la contraseña correcta entra** (429) y la respuesta trae
`RateLimit-Reset`. Ráfaga de 250 escrituras: **240 → 200 y 10 → 429**, exacto.

## 2.3 Identidad y sesiones

| Control | Implementación | Evidencia |
|---|---|---|
| Secreto JWT obligatorio | Sin `JWT_SECRET` el proceso **no arranca** (antes había un valor por defecto escrito en el código) | `backend/src/middleware/auth.ts` |
| Algoritmo fijado | Firma y verificación solo con `HS256`, más `issuer` y `audience` | k6: token con `alg: none` y rol admin → **401**; token firmado con otro secreto → **401** |
| Errores sin pistas | Expirado, firma mala o basura dan el mismo `Invalid token` | k6 grupo 1 |
| Contraseñas | bcrypt con **costo 12**; se re-hashean solas al entrar si tenían costo menor. Mínimo 8 caracteres | Base: todas `$2b$`, costo 10-12 (`bd_*.txt` §7) |
| Sin enumeración de cuentas | Correo inexistente compara contra `DUMMY_HASH`: misma respuesta y mismo tiempo que una clave errada | k6 grupo 6: mismo 401, tiempos < 2x |
| Refresh token rotado | 30 días, **se rota en cada uso** (el viejo muere al instante); solo se guarda su SHA-256 | Base: 185 de 185 `token_hash` son SHA-256 (§8) |
| Revocación | `users.token_version`: un reset de contraseña, una suspensión o un borrado de cuenta invalidan todos los JWT y refresh emitidos antes | `checkSession` en cada petición y en el handshake de Socket.IO |
| Cuentas suspendidas | 403 con el plazo restante, comprobado en cada petición, no solo al loguear | `requireAuth` |

## 2.4 Autorización y validación

| Control | Implementación | Evidencia |
|---|---|---|
| Roles | `requireRole('DRIVER' \| 'CLIENT' \| 'PLATFORM_ADMIN' \| 'MERCHANT')`; cada 403 se registra en el log | k6: cliente en ruta de repartidor → **403**; repartidor en ruta de admin → **403** |
| Propiedad del recurso (IDOR) | Cada ruta de pedido comprueba que quien pide es el cliente dueño o el repartidor asignado | k6: otro cliente lee un mandado ajeno → **403**; pide sus teléfonos → 403/404; el dueño → 200 |
| Datos de terceros | Teléfonos de quien entrega y recibe solo los ven el cliente dueño y el repartidor asignado | idem |
| Validación de entrada | `zod` en cada cuerpo y query | k6: coordenada fuera de rango → **400**; tarifa bajo el mínimo → **400** |
| Inyección SQL | Todas las consultas parametrizadas (`$1, $2…` de `pg`) | k6: `' OR '1'='1` en el login → 400/401, nunca 200 ni 500 |
| Archivos subidos | Nombre aleatorio de 128 bits; extensión por MIME, no por el nombre del cliente; patrón anclado y ruta resuelta dentro de `UPLOADS_DIR` (anti path traversal) | `backend/src/config/uploads.ts` |
| Código de entrega | 6 dígitos con TTL de 15 min; en la base solo `SHA-256(order_id:código)` | Schema 28 |
| Webhook de pagos | `POST /webhooks/culqi` exige Basic Auth con credenciales de entorno | `backend/src/routes/payments.ts` |
| Geocerca | Con `GEOFENCE_ENABLED=true`, "llegué" y "entregado" solo se marcan desde el punto real (radio `GEOFENCE_RADIUS_M`) | Ambas variables definidas en Railway |
| Auditoría | `admin_audit` (toda acción de admin, con motivo obligatorio) y `order_audit` | Schemas 33 y 45 |

## 2.5 Base de datos

Comprobado con `backend/perf/verificar_bd.sql` sobre dos bases: `mandaditos_k6`
(reconstruida desde los 71 archivos de `src/schema/`) y la copia local de producción
(restaurada con el mismo procedimiento que Railway).

| Control | Estado | Evidencia |
|---|---|---|
| **Row Level Security** | Activado en las tablas de `public` con **0 políticas**: deny-all para cualquier rol que no sea el dueño. El backend entra como dueño; cualquier otro rol futuro (lectura, BI) no ve nada por defecto | §1-3 |
| Funciones internas | `REVOKE EXECUTE … FROM PUBLIC` en las 12 funciones `fn_*` (triggers del DW, purgas) | §5 |
| Vistas de reportes | Las 11 vistas con `security_invoker=true`: respetan el RLS de sus tablas | §4 |
| `search_path` fijo | Ninguna función `SECURITY DEFINER` sin `search_path` | §6 (vacío) |
| Secretos con hash | Contraseñas bcrypt; refresh tokens, tokens de recuperación y códigos de entrega con SHA-256 | §7-8 |
| Integridad | 82 `CHECK`, 80 claves foráneas, 18 `UNIQUE`, 52 claves primarias. Ejemplos: `delivery_fee >= 3.00`, un solo documento vigente por tipo, una sola entrega activa por pedido | §9 |
| Concurrencia | Aceptar una oferta usa transacción + advisory lock: dos repartidores no pueden quedarse con el mismo mandado | `backend/src/services/bids.ts` |
| Retención (Ley 29733) | pg_cron: `purge-gps-history` borra el rastro GPS a los 30 días; `purge-chat` borra el chat a los 7 | §10 |
| Borrado de cuenta | `DELETE /users/me` anonimiza la fila (se conservan solo los registros contables) y sube `token_version` | Ciclo 66 |
| Chat cifrado de extremo a extremo | X25519 + HKDF-SHA256 + XChaCha20-Poly1305; la base guarda solo `ciphertext` y `nonce` | `mobile/src/lib/e2ee.ts`, schema 07 |
| Llave privada del chat | En `expo-secure-store` (Android Keystore); nunca sale del teléfono | `mobile/src/services/keyService.ts` |

## 2.6 Hallazgos y correcciones

Las pruebas de este ciclo encontraron lo siguiente:

| # | Hallazgo | Severidad | Estado |
|---|---|---|---|
| H1 | La copia de producción tiene las 12 funciones `fn_*` **ejecutables por PUBLIC**. `pg_restore --no-privileges` (paso del procedimiento de migración) no restauró los `REVOKE` del schema 57 | Baja hoy: el único rol de la base es `postgres` y la base no tiene acceso público | Corregido en `src/schema/74_rls_y_privilegios_post_railway.sql`. **Falta aplicarlo en producción** |
| H2 | `driver_shift_subscriptions` y `account_deletion_requests` nacieron después del schema 57 **sin RLS** (50 de 52 tablas) | Baja, mismo motivo | Corregido en el mismo 74. En la base de pruebas: **49/49 con RLS, 0 funciones ejecutables por PUBLIC** |
| H3 | El webhook de Culqi compara usuario y contraseña con `!==` (no en tiempo constante) | Baja | Recomendado: `crypto.timingSafeEqual` |
| H4 | El JWT y el refresh token de la app se guardan en `AsyncStorage`, no en `expo-secure-store` | Media-baja: requiere acceso al almacenamiento del teléfono | Recomendado: moverlos a `SecureStore`, como ya está la llave del chat |
| H5 | `bcryptjs` (JavaScript puro) hacía el hash en el hilo principal: 290 logins simultáneos dejaban sin respuesta al resto de la API | Rendimiento / disponibilidad | **Corregido**: `bcrypt` nativo, hash en el pool de hilos de libuv. Ver [§3.5](03-pruebas-rendimiento.md#35-hallazgo-y-corrección-el-login-bajo-ráfaga) |
| H6 | Los límites de peticiones viven en memoria del proceso | Ninguna con 1 réplica; con 2 o más el tope real se multiplica | Antes de escalar horizontalmente: store compartido (Redis) |

El 74 se ensayó sobre un clon de la copia de producción (`resultados/ensayo_schema_74.txt`):
tablas sin RLS **2 → 0**, funciones `fn_*` ejecutables por PUBLIC **12 → 0**, aplicado dos veces sin
error (idempotente) y la purga de pg_cron sigue corriendo. Para producción se aplica como el resto de los
schemas: con el dueño de acuerdo, proxy TCP temporal en el servicio Postgres, `psql -f`, y se
borra el proxy al terminar (`infra/postgres/README.md`).
