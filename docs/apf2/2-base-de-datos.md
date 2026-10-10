# Contenido 2 · Integración con base de datos

## 2.1 Motor y despliegue

| | |
|---|---|
| Motor | PostgreSQL 17.11 + pg_cron 1.6 |
| Producción | Servicio `Postgres` en Railway, imagen propia `infra/postgres`, accesible solo por la red privada |
| Desarrollo y pruebas | Contenedor Docker `mandaditos-pg-local` con la misma imagen |
| Tamaño (copia de producción) | 12 MB · 52 tablas · 142 índices · 14 triggers · 12 funciones · 11 vistas |
| Restricciones | 52 claves primarias · 80 claves foráneas · 82 `CHECK` · 18 `UNIQUE` |

## 2.2 Modelo entidad-relación final

Los diagramas **no se dibujaron a mano**: `backend/scripts/apf2/generar_er.py` lee del catálogo de
Postgres las tablas, columnas, claves y relaciones, y genera un diagrama por dominio. Las 52 tablas
están en `er/diccionario_datos.md`, con tipo, nulabilidad y clave de cada columna.

| Dominio | Diagrama | Tablas principales |
|---|---|---|
| Mandados | `er/er_1_mandados.png` | `users`, `orders`, `deliveries`, `order_bids`, `payments`, `driver_reviews`, `order_messages` |
| Courier | `er/er_2_courier.png` | `merchants`, `menu_categories`, `menu_items`, `merchant_orders`, `merchant_charges`, `refunds` |
| Administración y cumplimiento | `er/er_3_administracion.png` | `admin_audit`, `order_audit`, `claims`, `sanction_log`, `chat_reports`, `user_blocks` |
| Data warehouse | `er/er_4_data_warehouse.png` | `fact_pedidos` y 9 dimensiones (modelo estrella) |

En los diagramas, cada tabla muestra sus claves (PK, FK, UK) y hasta cinco columnas más. Una
relación `||--o{` es 1 a N con la FK obligatoria; `|o--o{`, 1 a N con la FK opcional; y `||--|o`,
1 a 1, cuando la FK además es única.

> `modelo_er.mmd`, en la raíz, es el modelo del APF1: le faltan el rol MERCHANT, el módulo Courier y
> las tablas de cumplimiento. El modelo vigente es el de esta carpeta.

## 2.3 Script SQL y tablas creadas

- **71 archivos versionados** en `backend/src/schema/`, numerados del `00_oltp_base.sql` al
  `74_rls_y_privilegios_post_railway.sql`. Son la fuente de verdad del esquema.
- **Se puede reconstruir desde cero:** `backend/perf/preparar_base.sh` crea una base vacía y corre
  los 71 archivos en orden. Resultado del 2026-10-07: **71 archivos, 0 fallos**.
- **Comparación contra producción:** `backend/scripts/replay_schema.sh` compara columna por columna,
  más funciones, triggers y políticas, entre la base reconstruida y la real.
- Las tablas `chat_reports`, `user_blocks` y `email_verifications` están en producción, pero sus
  migraciones (`72_reportes_y_bloqueos_chat.sql` y `73_verificacion_de_correo.sql`) viven en las ramas
  `feat-chat-reportes-y-notificaciones` y `feat-verificacion-correo`, todavía sin unir a `main`.

## 2.4 Conexión del back-end

**El back-end no usa ORM.** Se conecta con `pg` (node-postgres) mediante un pool de conexiones
(`backend/src/db.ts`) y escribe el SQL a mano, siempre parametrizado (`$1, $2…`).

| Pieza | Dónde | Qué hace |
|---|---|---|
| Pool de conexiones | `src/db.ts` | `new Pool({ connectionString: DATABASE_URL, ssl })`, con SSL hacia la base |
| `query` / `queryOne` | `src/db.ts` | Una sentencia parametrizada; devuelve filas tipadas con TypeScript |
| `withTransaction` | `src/db.ts` | `BEGIN` … `COMMIT`, con `ROLLBACK` si algo falla, sobre el mismo cliente del pool |
| Tipos de las filas | `src/types/db.ts` | Interfaces TypeScript de cada tabla |
| Validación | `zod` en cada ruta | Nada llega a una consulta sin pasar por un esquema |

**Por qué SQL directo y no un ORM.** Es una decisión de diseño, no una carencia:

1. **El dominio vive en la base.** Reglas como "una sola entrega viva por pedido" son índices únicos
   parciales (`WHERE released_at IS NULL`). La exclusión al aceptar una oferta usa
   `pg_advisory_xact_lock`. El data warehouse se alimenta con triggers, la retención de datos corre
   con pg_cron y hay vistas con `security_invoker`. Un ORM no modela nada de eso, y habría que
   escribirlo igual en SQL crudo.
2. **Consultas que un ORM no genera bien.** La distancia Haversine en SQL para los comercios y
   repartidores cercanos, la bolsa de mandados con ventana de publicación y los reportes del DW.
3. **Mismo nivel de seguridad.** Los parámetros `$1, $2` cierran la puerta a la inyección SQL igual
   que un ORM, y la prueba de seguridad lo verifica (`' OR '1'='1` en el login → 400/401).
4. **Las migraciones ya son SQL versionado y reproducible** (§2.3); no hace falta que un ORM las
   genere.

## 2.5 Operaciones CRUD funcionando

La evidencia completa está en `evidencia_crud.md`. Cada paso muestra la petición, la respuesta de la
API y la fila tal como quedó en PostgreSQL. Se genera con `backend/scripts/apf2/evidencia_crud.sh`.

| Operación | Mandado (`orders`) | Carta del comercio (`menu_categories`) |
|---|---|---|
| Create | `POST /orders` → 201, fila en `PENDING_ASSIGNMENT` | `POST /merchant/:id/categories` → 201 |
| Read | `GET /orders/:id` → 200 | `GET /merchant/:id/menu` → 200 |
| Update | `PUT /orders/:id/fee` → 200, `delivery_fee` de 6,00 a 8,00 | `PUT /merchant/:id/categories/:id` → 200, nombre nuevo |
| Delete | `PUT /orders/:id/status` `CANCELLED` → 200, fila borrada y rastro en `order_audit` | `DELETE /merchant/:id/categories/:id` → 200, 0 filas |

El CRUD también está cubierto por los casos funcionales CP-11, CP-13, CP-15, CP-35 y CP-38 a CP-42
(ver contenido 5).
