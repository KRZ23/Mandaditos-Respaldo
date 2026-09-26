# Acuerdo de Nivel de Servicio (SLA) — Mandaditos

> **Versión:** 1.0 | **Fecha:** Septiembre 2026
> **Alcance:** Módulo de Mandaditos (envíos/encargos). **Excluido:** Courier (comercios/restaurantes).

---

## 1. Descripción del Servicio

Mandaditos es una plataforma digital que conecta clientes con repartidores independientes para la
recolección y entrega de encargos en la ciudad de Paita, Perú. El servicio incluye:

- **Aplicación móvil** (iOS/Android) para clientes y repartidores
- **Backend Express** con API REST y WebSocket para tracking en tiempo real
- **Base de datos** Supabase Postgres (gestión de usuarios, pedidos, pagos)
- **Sistema de chat** E2EE entre cliente y repartidor
- **Panel de administración** para gestión operativa

### 1.1 Componentes Incluidos

| Componente | Descripción |
|---|---|
| API REST | Endpoints de autenticación, pedidos, ofertas, GPS, pagos |
| WebSocket | Tracking en tiempo real, chat, notificaciones |
| Base de datos | Usuarios, pedidos, pagos, historial, auditoría |
| App móvil | Cliente (crear mandado, seguimiento, chat) y Repartidor (ofertar, navegar, entregar) |
| Admin | Panel de gestión de usuarios, pedidos, documentos, turnos |

### 1.2 Componentes Excluidos (Courier)

- Módulo de comercios/restaurantes (`CourierHome`, `Category`, `Merchant`, `Product`, `Cart`, `Checkout`)
- Sistema de menú y catálogo de productos
- Pagos de comida vía Culqi (`merchant_charges`, `merchant_orders`)
- Código de recojo en comercios
- Sistema de reclamaciones de comercio (`claims`)

---

## 2. Disponibilidad del Servicio

### 2.1 Compromiso de Uptime

| Métrica | Objetivo | Medición |
|---|---|---|
| **Disponibilidad mensual** | ≥ 99.5% | Tiempo activo / Tiempo total del mes |
| **Ventana de mantenimiento** | Máx. 4 horas/mes | Programada entre 02:00 – 06:00 (hora local) |
| **Mantenimiento no programado** | Notificación mín. 2 horas antes | Cuando sea posible |

### 2.2 Exclusiones del Cálculo de Uptime

No cuentan como indisponibilidad:
- Mantenimiento programado dentro de la ventana acordada
- Fuerza mayor (desastres naturales, cortes de energía generalizados)
- Fallos de proveedores externos (Supabase, Expo, Culqi, proveedor de hosting)
- Ataques DDoS o incidentes de seguridad que requieran respuesta inmediata
- Actualizaciones de la aplicación móvil (app stores)

### 2.3 SLA de Supabase (Proveedor de BD)

Supabase ofrece **99.9% de uptime** en su plan Pro. Mandaditos depende de este SLA para la
disponibilidad de la base de datos. En caso de indisponibilidad de Supabase, el backend
responde con errores 503 y la app muestra mensaje de "Servicio temporalmente no disponible".

---

## 3. Rendimiento

### 3.1 Tiempos de Respuesta API

| Endpoint | Objetivo (p95) | Límite (p99) |
|---|---|---|
| `POST /auth/login` | ≤ 800ms | ≤ 1,500ms |
| `POST /auth/register` | ≤ 1,000ms | ≤ 2,000ms |
| `GET /orders` | ≤ 500ms | ≤ 1,000ms |
| `POST /orders` | ≤ 600ms | ≤ 1,200ms |
| `PUT /orders/:id/status` | ≤ 400ms | ≤ 800ms |
| `POST /orders/:id/bids` | ≤ 500ms | ≤ 1,000ms |
| `GET /gps/drivers` | ≤ 300ms | ≤ 600ms |

### 3.2 WebSocket

| Métrica | Objetivo |
|---|---|
| **Latencia de mensajería** | ≤ 200ms (local), ≤ 500ms (regional) |
| **Reconexión automática** | Backoff exponencial 1s → 10s, intentos infinitos |
| **Heartbeat** | Cada 25s, timeout 10s |

### 3.3 Base de Datos

| Métrica | Objetivo |
|---|---|
| **Conexiones simultáneas** | Pool de 20 conexiones (Supabase session pooler) |
| **Queries lentas** | ≤ 5% de queries > 500ms |
| **Espacio en disco** | Alerta al 80%, escalación al 90% |

---

## 4. Soporte y Resolución de Incidentes

### 4.1 Clasificación de Incidentes

| Prioridad | Descripción | Ejemplos |
|---|---|---|
| **P1 — Crítico** | Servicio completamente caído, datos en riesgo | API no responde, fuga de datos, autenticación rota |
| **P2 — Alto** | Funcionalidad principal degradada | No se pueden crear pedidos, pagos fallan, chat no funciona |
| **P3 — Medio** | Funcionalidad secundaria afectada | Notificaciones push no llegan, historial no carga |
| **P4 — Bajo** | Cosmético, mejora no urgente | Error de UI, texto mal, función experimental rota |

### 4.2 Tiempos de Respuesta

| Prioridad | Primer contacto | Diagnóstico | Resolución estimada |
|---|---|---|---|
| **P1** | ≤ 30 min (24/7) | ≤ 2 horas | ≤ 8 horas |
| **P2** | ≤ 2 horas (laboral) | ≤ 4 horas | ≤ 24 horas |
| **P3** | ≤ 8 horas (laboral) | ≤ 24 horas | ≤ 72 horas |
| **P4** | ≤ 24 horas (laboral) | ≤ 48 horas | Siguiente release |

### 4.3 Canales de Soporte

| Canal | Disponibilidad | Uso |
|---|---|---|
| **Email** | 24/7 | Reportes de bug, incidencias no urgentes |
| **WhatsApp/Telegram** | Horario laboral (9:00–18:00) | Soporte a repartidores y clientes activos |
| **Dashboard admin** | 24/7 | Monitoreo, cancelación de pedidos, gestión de usuarios |

### 4.4 Escalación

| Nivel | Quién | Cuándo |
|---|---|---|
| **L1** | Desarrollador on-call | Primer contacto, diagnóstico inicial |
| **L2** | Lead técnico / arquitecto | P1 no resuelto en 2h, P2 no resuelto en 8h |
| **L3** | Equipo completo + proveedores | Incidente de seguridad, pérdida de datos, caída de proveedor |

---

## 5. Seguridad y Protección de Datos

### 5.1 Autenticación y Autorización

- JWT con `HS256`, `issuer` y `audience` explícitos
- Tokens de refresh rotativos (30 días de vida)
- `JWT_SECRET` sin valor por defecto — servidor no arranca sin él
- Rate limiting: login 10/15 min por IP, registro 5/hora, escrituras 120/min

### 5.2 Datos Personales

- **Registro en RNPD** (Ley 29733, D.S. 016-2024-JUS) — obligatorio antes de operar
- **Política de privacidad** publicada en la app y Play Store
- **Datos recogidos:** nombre, email, teléfono, dirección, GPS, historial de pedidos
- **Retención:** datos activos se mantienen mientras la cuenta exista; eliminación bajo
  solicitud (derechos ARCO)
- **GPS histórico:** se purga a los 30 días (`fn_purgar_gps_history`)
- **Chat:** mensajes se purgan a los 24h del cierre del mandado

### 5.3 Cifrado

- **Tránsito:** TLS 1.2+ (HTTPS/WSS)
- **Chat E2EE:** X25519 + HKDF-SHA256 + XChaCha20-Poly1305 (librería @noble)
- **Archivos subidos:** sin URL pública; sirve solo con JWT y comprobación de pertenencia
- **Contraseñas:** bcrypt con salt

### 5.4 Auditoría

- `admin_audit`: toda acción de administrador con motivo obligatorio
- `order_audit`: snapshot de pedidos cancelados o completados
- `sanction_log`: rechazos de frenos automáticos
- `payment_events`: historial de estados de pago

---

## 6. Backups y Recuperación

### 6.1 Backups

| Tipo | Frecuencia | Retención | Almacenamiento |
|---|---|---|---|
| **Backup automático Supabase** | Diario | 7 días | Supabase (incluido en plan) |
| **Backup manual** | Antes de migraciones | Indefinido | Almacenamiento externo (S3/local) |
| **Snapshot de esquema** | Cada migración | Indefinido | Repositorio Git |

### 6.2 Recuperación ante Desastres

| Escenario | RPO (Pérdida de datos) | RTO (Tiempo de recuperación) |
|---|---|---|
| **Fallo de BD** | ≤ 24h (backup diario) | ≤ 4 horas |
| **Fallo de servidor backend** | 0 (sin estado local) | ≤ 1 hora (re-deploy) |
| **Fallo de Supabase** | ≤ 24h | ≤ 4 horas (restore manual) |
| **Pérdida de keystore** | N/A | **Irreversible** — app pierde capacidad de actualizar |

### 6.3 Procedimientos

1. **Backup antes de migración:** `pg_dump` manual + commit del SQL al repositorio
2. **Restore:** desde backup de Supabase vía dashboard o CLI
3. **Verificación:** `replay_schema.sh` compara estructura local contra producción

---

## 7. Mantenimiento

### 7.1 Mantenimiento Programado

- **Ventana:** 02:00 – 06:00 (hora local, UTC-5)
- **Frecuencia:** Máximo 1 vez por mes
- **Notificación:** 48 horas antes por email y notificación in-app
- **Contenido:** Actualizaciones de dependencias, mejoras de rendimiento, migraciones de BD

### 7.2 Mantenimiento No Programado

- **Notificación:** Mínimo 2 horas antes cuando sea posible
- **Criterio:** Seguridad crítica, pérdida de datos,漏洞 activo
- **Comunicación:** Canal de soporte + banner in-app

### 7.3 Versiones de la App

- **Actualizaciones menores:** Corrección de bugs, mejoras de UI — publicación semanal
- **Actualizaciones mayores:** Nuevas funcionalidades — publicación quincenal o mensual
- **Forzar actualización:** Solo si hay cambio de API incompatible o vulnerabilidad de seguridad

---

## 8. Métricas y Reportes

### 8.1 Métricas Operativas (disponibles en panel admin)

| Métrica | Descripción |
|---|---|
| **Pedidos activos** | Mandados en estados `PENDING_ASSIGNMENT` a `IN_TRANSIT` |
| **Tiempo promedio de asignación** | Segundos desde publicación hasta que un driver acepta |
| **Tasa de cancelación** | % de pedidos cancelados / total creados |
| **Repartidores online** | Conductores con turno activo y en línea |
| **Demandas perdidas** | Pedidos que murieron sin ser tomados |

### 8.2 Reportes Mensuales

| Reporte | Contenido |
|---|---|
| **Disponibilidad** | Uptime real, incidentes, tiempo de respuesta |
| **Uso** | Pedidos creados, completados, cancelados, usuarios activos |
| **Rendimiento** | Latencia API, errores HTTP, queries lentas |
| **Seguridad** | Intentos de acceso fallidos, rate limits activados, 403s |

### 8.3 Visibilidad

- **Dashboard admin:** métricas en tiempo real (resumen diario, demanda perdida, finanzas)
- **Exportación:** Reportes en CSV/Excel para análisis externo
- **Alertas automáticas:** Email al equipo cuando uptime < 99% o error rate > 5%

---

## 9. Responsabilidades

### 9.1 Del Proveedor (Mandaditos)

- Mantener el servicio disponible según el SLA de uptime
- Responder incidentes según los tiempos acordados
- Proteger datos personales según la ley peruana (Ley 29733)
- Notificar cambios que afecten a los usuarios con 7 días de anticipación
- Publicar política de privacidad actualizada

### 9.2 Del Usuario (Cliente/Repartidor)

- Mantener la app actualizada (versiones compatibles)
- Reportar incidentes a través de los canales oficiales
- No intentar explotar vulnerabilidades o evadir controles de seguridad
- Cumplir con los Términos y Condiciones

### 9.3 Del Administrador

- Gestionar usuarios, pedidos y documentos desde el panel
- Monitorear métricas operativas diariamente
- Responder a incidencias de soporte según prioridad
- Mantener credenciales seguras (no compartir accessos)

---

## 10. Exclusiones y Limitaciones

### 10.1 No cubierto por este SLA

- **Módulo Courier:** comercios, restaurantes, pagos de comida, catálogos
- **Integraciones de terceros:** Culqi (pagos), Supabase (BD), Firebase (push), OSRM (rutas)
- **Dispositivos del usuario:** compatibilidad con versiones antiguas de Android/iOS
- **Conectividad del usuario:** cobertura de red móvil o WiFi
- **Contenido de mensajes:** el chat es E2EE; Mandaditos no puede leer ni moderar contenido
- **Comportamiento de repartidores:** son independientes; Mandaditos no controla su desempeño físico

### 10.2 Fuerza Mayor

Mandaditos no es responsable por indisponiciones causadas por:
- Desastres naturales, cortes de energía generalizados
- Ataques cibernéticos de gran escala (DDoS)
- Cambios regulatorios que requieran modificación del servicio
- Fallos de proveedores de infraestructura (Supabase, hosting, CDN)

---

## 11. Vigencia y Revisión

| Campo | Valor |
|---|---|
| **Vigencia** | Desde publicación hasta nueva versión |
| **Revisión** | Cada 6 meses o cuando haya cambio significativo |
| **Notificación de cambios** | 14 días antes por email a usuarios registrados |
| **Jurisdicción** | Paita, Piura, Perú |

---

## 12. Definiciones

| Término | Definición |
|---|---|
| **Uptime** | Porcentaje de tiempo en que el servicio está disponible para uso |
| **P1/P2/P3/P4** | Prioridad de incidente (crítico/alto/medio/bajo) |
| **RPO** | Recovery Point Objective — máxima pérdida de datos aceptable |
| **RTO** | Recovery Time Objective — máximo tiempo de indisponibilidad |
| **E2EE** | End-to-End Encryption — cifrado de extremo a extremo |
| **ARCO** | Derechos de Acceso, Rectificación, Cancelación y Oposición |

---

## Anexo A — Stack Técnico (excluyendo Courier)

| Capa | Tecnología | Versión |
|---|---|---|
| Frontend móvil | React Native + Expo | SDK 56 |
| Backend | Express + TypeScript | 5.x |
| Base de datos | Supabase Postgres | — |
| Real-time | Socket.IO | — |
| Chat E2EE | @noble (X25519, XChaCha20) | — |
| Mapas | MapLibre GL + OpenFreeMap | — |
| Autenticación | JWT (HS256) + bcrypt | — |
| Push notifications | Firebase Cloud Messaging | — |
| Hosting | Railway / AWS / Render (pendiente) | — |

---

## Anexo B — Endpoints incluidos en SLA

### Auth
- `POST /auth/login`, `POST /auth/register`, `GET /auth/me`, `PUT /auth/me`
- `POST /auth/forgot-password`, `POST /auth/reset-password`, `POST /auth/refresh`

### Orders
- `GET /orders`, `GET /orders/available`, `GET /orders/:id`, `POST /orders`
- `PUT /orders/:id/delivery-status`, `PUT /orders/:id/status`, `PUT /orders/:id/fee`
- `GET /orders/:id/nearby-drivers`, `GET /orders/:id/fee-suggestion`
- `POST /orders/:id/bids`, `DELETE /orders/:id/bids/mine`, `GET /bids/mine`
- `GET /orders/:id/bids`, `POST /orders/:id/bids/:bidId/accept`
- `POST /orders/:id/release`, `GET /orders/custody`
- `POST /orders/:id/review`, `POST /orders/:id/contact`

### GPS
- `POST /gps/online`, `GET /gps/me`, `GET /gps/drivers`, `GET /gps/track/:driverId`

### Pagos (solo turnos)
- `POST /shifts/checkout` (pendiente de habilitar)

### WebSocket
- `driver:gps`, `client:subscribe`, `driver:status`
- `driver:location`, `order:status`, `order:fee`, `order:new`, `order:taken`
- `bid:new`, `bid:gone`, `bid:accepted`, `bid:rejected`
- `chat:send`, `chat:message`, `chat:read`, `chat:presence`

### Admin
- Todas las rutas `/admin/*` excepto las de Courier

---

## Anexo C — SLA de Supabase (Referencia)

Supabase plan Pro ofrece:
- **99.9% uptime** garantizado
- **Backup automático** diario con 7 días de retención
- **Point-in-time recovery** (PITR) en plan Team/Enterprise
- **Soporte** por email con respuesta en 24h (Pro) o 1h (Enterprise)

Para Mandaditos, el plan **Pro** es suficiente. Si el volumen crece, considerar Team para PITR.
