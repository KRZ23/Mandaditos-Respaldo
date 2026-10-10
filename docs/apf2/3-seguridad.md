# Contenido 3 · Controles de seguridad

El detalle técnico de cada capa, con su evidencia, está en `docs/02-seguridad.md`. Este documento
cubre lo que pide la rúbrica: autenticación y autorización, la matriz de roles y permisos, los
controles clasificados en preventivos, detectivos y correctivos, y los riesgos con sus medidas.

## 3.1 Autenticación y autorización

| | Mecanismo |
|---|---|
| Identidad | Correo y contraseña. Hash bcrypt con costo 12, calculado en el pool de hilos (nativo) |
| Sesión | JWT HS256 (7 días) con emisor y audiencia fijos, más refresh token de 30 días que **se rota en cada uso** y del que solo se guarda el SHA-256 |
| Revocación | `users.token_version`: cambiar la contraseña, suspender la cuenta o borrarla invalida al instante todos los tokens emitidos antes |
| Autorización por rol | `requireRole(...)`, delante de la ruta |
| Autorización por pertenencia | `requireMerchantMember` / `requireMerchantOwner`: el usuario tiene que ser parte del comercio |
| Autorización por recurso | El handler comprueba que el pedido es del cliente o que el repartidor es el asignado; si no, responde 403 |
| Estado de la cuenta | Se revisa en cada petición: una cuenta suspendida queda fuera aunque su token no haya vencido |

**Inventario completo:** `inventario_endpoints.md` lista los 151 endpoints del back-end con su control
de acceso, leído del código por `backend/scripts/apf2/inventario_rutas.py`:

| Acceso | Endpoints |
|---|---:|
| Público (login, registro, recuperación, páginas legales, Libro de Reclamaciones, webhook de pagos) | 10 |
| Cualquier usuario con sesión, con verificación de recurso en el handler | 44 |
| Solo CLIENT | 3 |
| Solo DRIVER | 23 |
| MERCHANT, miembro u OWNER del comercio | 30 |
| Solo PLATFORM_ADMIN | 40 |

## 3.2 Matriz de roles y permisos

Leyenda: **C** crear · **L** leer · **A** actualizar · **E** eliminar · "propio" = solo sobre sus recursos.

| Funcionalidad | Visitante | CLIENT | DRIVER | MERCHANT | PLATFORM_ADMIN |
|---|---|---|---|---|---|
| Registrarse, iniciar sesión, recuperar contraseña | C | — | — | — | — |
| Perfil, foto y borrado de la cuenta | — | L A E propio | L A E propio | L A E propio | L A propio |
| Cotizar la tarifa de un mandado | — | L | L | L | L |
| Crear un mandado | — | **C** | No | No | No |
| Ver, subir la tarifa y cancelar un mandado | — | L A E propio | — | — | L, cancelar cualquiera |
| Ver la bolsa de mandados disponibles | — | No | L | — | — |
| Ofertar y retirar una oferta | — | — | C E (nunca sobre uno propio) | — | — |
| Elegir la oferta (asignar) | — | A propio | — | — | — |
| Avanzar el estado de la entrega | — | — | A solo si es el asignado | — | Liberar el mandado |
| Código de entrega | — | C propio | Verificar, si es el asignado | — | — |
| Chat cifrado del pedido | — | C L propio | C L si es el asignado | — | — |
| Calificar al repartidor | — | C, tras confirmar la recepción | — | — | — |
| Ponerse en línea (GPS) | — | — | A, con turno activo y papeles aprobados | — | L de todos |
| Documentos del repartidor (DNI, licencia, SOAT) | — | — | C L propio | — | L, aprobar o rechazar |
| Turnos de reparto | — | — | L propio | — | C L E |
| Catálogo de comercios y su carta | — | L | L | L A propio (categorías, productos, promociones) | C L A |
| Datos, horario y apertura del comercio | — | — | — | A (OWNER) | A, aprobar o suspender |
| Pedidos de comercio (preparar, listo, código de recojo) | — | C (checkout) | Verificar recojo | A propio | L |
| Usuarios: suspender o restablecer | — | — | — | — | A, con motivo obligatorio |
| Reportes del data warehouse | — | — | — | — | L |
| Libro de Reclamaciones | C | C | C | C | L, resolver |
| Bandeja de borrados de cuenta | C (web) | — | — | — | L, resolver |

Comprobado en la práctica: los casos funcionales CP-19, CP-23, CP-41, CP-43 y CP-44 y la prueba de
seguridad (grupo 2) intentan cada cruce prohibido y reciben 403 o 404.

## 3.3 Controles preventivos, detectivos y correctivos

| Tipo | Control | Dónde | Evidencia |
|---|---|---|---|
| **Preventivo** | TLS 1.3, HSTS y redirección HTTP → HTTPS | Borde de Railway | `produccion_tls_cabeceras.txt` |
| Preventivo | Base solo en la red privada, sin proxy público, conexión con SSL | Railway, `db.ts` | Plan 78 · `bd_*.txt` §11 |
| Preventivo | Cabeceras de seguridad (helmet), CORS restringido y tope de 64 KB por petición | `index.ts` | k6 05, grupos 3 y 4 |
| Preventivo | Límites de peticiones: login 10/15 min, registro 5/h, mandados 5/h, código de entrega 5/min… | `rateLimit.ts` | k6 05, grupo 7 (el intento 11 → 429) |
| Preventivo | JWT con algoritmo fijo; sin `JWT_SECRET` el servidor no arranca | `middleware/auth.ts` | k6 05, grupo 1 (`alg: none` → 401) |
| Preventivo | bcrypt costo 12 y respuesta idéntica para cuenta inexistente o clave errada | `routes/auth.ts` | k6 05, grupo 6 |
| Preventivo | Roles, pertenencia y propiedad del recurso | rutas | Matriz §3.2 · CP-19/23/41/43/44 |
| Preventivo | Validación de cada entrada con zod; SQL parametrizado | rutas | k6 05, grupo 3 |
| Preventivo | Archivos sin URL pública; nombres aleatorios; control de path traversal | `config/uploads.ts` | `/uploads/…` → 404 |
| Preventivo | RLS deny-all, funciones sin `EXECUTE` público, vistas `security_invoker` | schemas 44, 46, 57 y 74 | `bd_*.txt` §1-6 |
| Preventivo | Chat cifrado de extremo a extremo; llave privada en el Keystore | app | `mobile/src/lib/e2ee.ts` |
| Preventivo | Geocerca: "llegué" y "entregado" solo desde el punto real | `GEOFENCE_ENABLED` | Variable en Railway |
| **Detectivo** | Registro de cada 403 por rol (quién, qué ruta, qué rol tenía) | `requireRole` | Log del backend |
| Detectivo | Auditoría de acciones del admin, con motivo obligatorio | `admin_audit` | Schema 33 |
| Detectivo | Auditoría del ciclo de vida de cada pedido | `order_audit` + triggers | `evidencia_crud.md` (cancelación) |
| Detectivo | Healthcheck de la plataforma y métricas HTTP (latencia, 4xx, 5xx) | Railway | `produccion_railway_7d.md` |
| Detectivo | Webhook de pagos autenticado y bitácora de eventos | `payment_events` | `routes/payments.ts` |
| Detectivo | Pruebas automáticas de seguridad y de base de datos | `backend/perf/` | 31/31 en k6 05 · `verificar_bd.sql` |
| **Correctivo** | Revocación inmediata de sesiones con `token_version` | `checkSession` | CP-37: el token de la cuenta suspendida → 401 |
| Correctivo | Suspensión de cuentas con plazo (24 h, 7 días o indefinida) y restablecimiento | `adminActions.ts` | CP-37 |
| Correctivo | Rotación del refresh token: uno robado sirve una sola vez | `refreshTokens.ts` | CP-08: el refresh reusado → 401 |
| Correctivo | Barridos automáticos: vencen ofertas, liberan mandados abandonados, levantan sanciones cumplidas, vencen documentos | `services/*Sweep.ts` | Temporizadores periódicos del backend |
| Correctivo | Rollback del despliegue a la versión anterior | Railway | Ver contenido 6 |
| Correctivo | Correcciones aplicadas tras los hallazgos (schema 74, bcrypt nativo, rol en `POST /orders`) | repo | Ver contenido 5, registro de defectos |

## 3.4 Protección de datos y sesiones

| Dato | Protección |
|---|---|
| Contraseñas | bcrypt costo 12; nunca salen del servidor |
| Refresh tokens, tokens de recuperación, códigos de entrega | Solo su SHA-256 en la base |
| Mensajes del chat | Cifrados en el teléfono (X25519 + XChaCha20-Poly1305); el servidor guarda solo el texto cifrado |
| Teléfonos de terceros (quien entrega y quien recibe) | Solo los ven el cliente dueño y el repartidor asignado |
| Documentos de identidad y fotos | Fuera de cualquier URL pública; se piden con sesión y comprobando quién pregunta |
| Rastro GPS | Se borra a los 30 días (pg_cron) |
| Chat | Se borra a los 7 días (pg_cron) |
| Cuenta borrada | Se anonimiza; se conservan solo los registros contables |
| Sesión en el teléfono | Token JWT en el almacenamiento de la app; la llave del chat, en el Keystore (ver riesgo R15) |

## 3.5 Riesgos y medidas de mitigación

Se parte del registro de riesgos del APF1 (R1 a R10), con su estado actualizado, y se agregan los
riesgos detectados en este sprint (R11 a R16). Severidad = probabilidad (P) × impacto (I), en
escalas de 1 a 5.

| ID | Riesgo | P | I | Sev. | Estado APF1 | Estado actual | Medida de mitigación |
|---|---|---:|---:|---:|---|---|---|
| R1 | Pérdida del almacén de firmas de la app | 1 | 5 | 5 | Vigente | **Mitigado** | Keystore guardado por EAS; Play App Signing activo (la llave de EAS es solo de subida) |
| R2 | Indisponibilidad del proveedor de base de datos | 2 | 4 | 8 | Vigente | **Cambió**: ahora Railway | Base y backend en el mismo proveedor y la misma red privada; Supabase intacto como respaldo frío |
| R3 | Fuga de datos personales o documentos | 2 | 5 | 10 | Mitigado | Mitigado y verificado | Capas §3.3; 31/31 en la prueba de seguridad; schema 74 |
| R4 | Límites de peticiones en memoria al escalar | 3 | 3 | 9 | Aceptado | Aceptado | Una réplica; antes de escalar, Redis como almacén compartido |
| R5 | Operar sin inscribir el banco de datos (Ley 29733) | 3 | 5 | 15 | Abierto | **Por confirmar** | Política de privacidad publicada; la inscripción ante la ANPD depende del titular |
| R6 | Flota insuficiente en horas punta | 4 | 4 | 16 | Abierto | Abierto | Turnos de reparto (ciclo 60) y reporte de demanda perdida |
| R7 | Compilación nativa para probar cambios | 4 | 2 | 8 | Aceptado | Aceptado | Builds de EAS (`preview` y `production`) |
| R8 | Crecimiento del alcance | 4 | 3 | 12 | Materializado | Materializado | Alcance cerrado en la planificación (acuerdo del sprint 2) |
| R9 | Rechazo de la cuenta por la pasarela de pago | 2 | 3 | 6 | Vigente | Vigente | Culqi en modo prueba; cobro fuera de la app mientras tanto |
| R10 | Pérdida del encargo en un relevo | 3 | 4 | 12 | Mitigado | Mitigado | Custodia con código de 6 dígitos y cierre a los 60 min |
| **R11** | **Pérdida del volumen de la base o de los archivos subidos** | 2 | 5 | **10** | — | **Abierto** | Activar los backups de Railway (requiere rol admin en el workspace) |
| R12 | Latencia alta desde Perú (servidor en California) | 5 | 2 | 10 | — | Abierto | Mover el servicio a la región este de EE. UU.; p50 de 432 ms medido desde Perú |
| R13 | Caída del servicio ante una ráfaga de logins | 2 | 4 | 8 | — | **Corregido** | bcrypt nativo: 13,2 % → 0 % de errores con 300 logins simultáneos |
| R14 | Privilegios de base perdidos al migrar | 2 | 3 | 6 | — | Corregido en el repo | Schema 74 (falta aplicarlo en producción) |
| R15 | Robo del token de sesión desde el teléfono | 2 | 3 | 6 | — | Abierto | Mover el JWT y el refresh token a `expo-secure-store` |
| R16 | Fechas mostradas con 5 horas de desfase | 4 | 2 | 8 | — | Abierto (D-06) | Leer `TIMESTAMP` como UTC en el driver `pg` |
