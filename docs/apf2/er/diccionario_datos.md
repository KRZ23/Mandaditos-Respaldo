# Diccionario de datos

Generado desde la base `railway` (estructura de producción) con `backend/scripts/apf2/generar_er.py`.
52 tablas en el esquema `public`. Filas: estimación de Postgres (`reltuples`).

## `account_deletion_requests` — 0 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `email` | character varying | no |  |  |
| `notes` | text | sí |  |  |
| `requested_at` | timestamp with time zone | no |  |  |
| `requester_ip` | character varying | sí |  |  |
| `handled_at` | timestamp with time zone | sí |  |  |
| `handled_by` | uuid | sí | FK→users |  |
| `outcome` | character varying | sí |  |  |

## `admin_audit` — 18 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `admin_id` | uuid | no | FK→users |  |
| `action` | character varying | no |  |  |
| `target_type` | character varying | no |  |  |
| `target_id` | uuid | no |  |  |
| `reason` | text | sí |  |  |
| `snapshot` | jsonb | sí |  |  |
| `created_at` | timestamp with time zone | no |  |  |

## `chat_reports` — 0 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `reporter_id` | uuid | no | FK→users |  |
| `reported_id` | uuid | no | FK→users |  |
| `order_id` | uuid | sí | FK→orders |  |
| `reason` | character varying | no |  |  |
| `details` | text | sí |  |  |
| `message_excerpt` | text | sí |  |  |
| `status` | character varying | no |  |  |
| `resolution_note` | text | sí |  |  |
| `reviewed_by` | uuid | sí | FK→users |  |
| `reviewed_at` | timestamp with time zone | sí |  |  |
| `created_at` | timestamp with time zone | no |  |  |

## `claim_attachments` — 0 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `claim_id` | uuid | no | FK→claims |  |
| `file_name` | character varying | no |  |  |
| `created_at` | timestamp with time zone | no |  |  |

## `claim_codes` — 0 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `year` | integer | no | PK |  |
| `counter` | integer | no |  |  |

## `claims` — 0 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `code` | character varying | no | UK |  |
| `kind` | character varying | no |  |  |
| `user_id` | uuid | sí | FK→users |  |
| `order_id` | uuid | sí | FK→orders |  |
| `claimant_name` | character varying | no |  |  |
| `claimant_doc` | character varying | no |  |  |
| `claimant_email` | character varying | no |  |  |
| `claimant_phone` | character varying | sí |  |  |
| `claimant_address` | text | sí |  |  |
| `service_detail` | text | no |  |  |
| `amount` | numeric | sí |  |  |
| `detail` | text | no |  |  |
| `request` | text | no |  |  |
| `fault` | character varying | sí |  |  |
| `resolution` | text | sí |  |  |
| `resolved_by` | uuid | sí | FK→users |  |
| `resolved_at` | timestamp with time zone | sí |  |  |
| `due_at` | timestamp with time zone | no |  |  |
| `status` | character varying | no |  |  |
| `created_at` | timestamp with time zone | no |  |  |
| `claimant_is_minor` | boolean | no |  |  |
| `guardian_name` | character varying | sí |  |  |
| `guardian_doc` | character varying | sí |  |  |

## `deliveries` — 5 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `order_id` | uuid | no | FK→orders |  |
| `driver_id` | uuid | no | FK→users |  |
| `status` | character varying | no |  |  |
| `assigned_at` | timestamp without time zone | sí |  |  |
| `picked_up_at` | timestamp without time zone | sí |  | Ciclo 22: el repartidor tiene el encargo y sale hacia la entrega. Antes se escribía al llegar al punto. |
| `delivered_at` | timestamp without time zone | sí |  |  |
| `arrived_at` | timestamp without time zone | sí |  | Ciclo 22: el repartidor llegó al punto de recojo. Todavía no tiene el encargo. |
| `released_at` | timestamp with time zone | sí |  |  |
| `release_reason` | character varying | sí |  |  |
| `release_notes` | text | sí |  |  |
| `custody_state` | character varying | no |  | Ciclo 38: PENDING_HANDOFF = soltó el mandado pero el encargo sigue en su poder. Bloquea aceptar otros mandados hasta el traspaso. |
| `handoff_code_hash` | character varying | sí |  |  |
| `handoff_code_expires_at` | timestamp with time zone | sí |  |  |
| `handoff_confirmed_at` | timestamp with time zone | sí |  |  |

## `dim_categorias_encargo` — 6 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `categoria_key` | integer | no | PK |  |
| `codigo_categoria` | character varying | no | UK |  |
| `nombre_categoria` | character varying | no |  |  |
| `descripcion` | text | sí |  |  |

## `dim_estados_pago` — 7 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `pago_estado_key` | integer | no | PK |  |
| `codigo_estado` | character varying | no | UK |  |
| `nombre_estado` | character varying | no |  |  |
| `categoria` | character varying | no |  |  |
| `descripcion` | text | sí |  |  |
| `fecha_carga` | timestamp without time zone | sí |  |  |

## `dim_estados_pedido` — 8 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `estado_key` | integer | no | PK |  |
| `codigo_estado` | character varying | no | UK |  |
| `nombre_estado` | character varying | no |  |  |
| `categoria` | character varying | no |  |  |
| `orden_flujo` | integer | no |  |  |
| `descripcion` | text | sí |  |  |
| `fecha_carga` | timestamp without time zone | sí |  |  |

## `dim_menu_item` — 7 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `menu_item_key` | integer | no | PK |  |
| `menu_item_id` | uuid | no | UK |  |
| `merchant_id` | uuid | no |  |  |
| `name` | character varying | no |  |  |
| `category_name` | character varying | sí |  |  |
| `price` | numeric | no |  |  |
| `created_at` | timestamp with time zone | no |  |  |

## `dim_merchant` — 15 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `merchant_key` | integer | no | PK |  |
| `merchant_id` | uuid | no | UK |  |
| `name` | character varying | no |  |  |
| `kind` | character varying | no |  |  |
| `address` | text | sí |  |  |
| `commission_rate` | numeric | sí |  |  |
| `created_at` | timestamp with time zone | no |  |  |

## `dim_motivos_cancelacion` — 9 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `motivo_key` | integer | no | PK |  |
| `codigo_motivo` | character varying | no | UK |  |
| `nombre_motivo` | character varying | no |  |  |
| `responsable` | character varying | no |  |  |
| `categoria` | character varying | no |  |  |
| `es_perdida_de_demanda` | boolean | no |  | Ciclo 38: TRUE cuando hubo un mandado que nadie pudo atender. Es la base de la métrica de cuándo ampliar la flota. |
| `descripcion` | text | sí |  |  |
| `fecha_carga` | timestamp without time zone | sí |  |  |

## `dim_tiempo` — 2192 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `tiempo_key` | integer | no | PK |  |
| `fecha_completa` | date | no | UK |  |
| `anio` | integer | no |  |  |
| `mes` | integer | no |  |  |
| `nombre_mes` | character varying | no |  |  |
| `dia_mes` | integer | no |  |  |
| `dia_semana` | integer | no |  |  |
| `nombre_dia` | character varying | no |  |  |
| `semana_anio` | integer | no |  |  |
| `trimestre` | integer | no |  |  |
| `es_finde` | boolean | no |  |  |
| `hora` | integer | sí |  |  |
| `minuto` | integer | sí |  |  |
| `fecha_carga` | timestamp without time zone | sí |  |  |

## `dim_ubicaciones` — 76 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `ubicacion_key` | integer | no | PK |  |
| `direccion_texto` | text | no |  |  |
| `latitud` | numeric | sí |  |  |
| `longitud` | numeric | sí |  |  |
| `distrito` | character varying | sí |  |  |
| `ciudad` | character varying | sí |  |  |
| `region` | character varying | sí |  |  |
| `pais` | character varying | sí |  |  |
| `tipo_ubicacion` | character varying | sí |  |  |
| `fecha_carga` | timestamp without time zone | sí |  |  |

## `dim_usuarios` — 75 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `usuario_key` | integer | no | PK |  |
| `usuario_id` | uuid | no | UK |  |
| `correo` | character varying | no |  |  |
| `nombres` | character varying | no |  |  |
| `apellidos` | character varying | no |  |  |
| `telefono` | character varying | sí |  |  |
| `rol` | character varying | no |  |  |
| `fecha_registro` | timestamp without time zone | no |  |  |
| `activo` | boolean | sí |  |  |
| `fecha_carga` | timestamp without time zone | sí |  |  |

## `driver_documents` — 0 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `driver_id` | uuid | no | FK→users |  |
| `kind` | character varying | no |  |  |
| `file_name` | character varying | no |  |  |
| `expires_at` | date | sí |  |  |
| `status` | character varying | no |  |  |
| `reviewed_by` | uuid | sí | FK→users |  |
| `reviewed_at` | timestamp with time zone | sí |  |  |
| `reject_reason` | text | sí |  |  |
| `created_at` | timestamp with time zone | no |  |  |

## `driver_gps_history` — 2 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `driver_id` | uuid | no | FK→users |  |
| `latitude` | numeric | sí |  |  |
| `longitude` | numeric | sí |  |  |
| `recorded_at` | timestamp without time zone | sí |  |  |

## `driver_gps_track` — 3 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `driver_id` | uuid | no | PK FK→users |  |
| `last_lat` | numeric | sí |  |  |
| `last_lng` | numeric | sí |  |  |
| `is_online` | boolean | sí |  |  |
| `updated_at` | timestamp without time zone | sí |  |  |

## `driver_reviews` — 2 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `order_id` | uuid | no | FK→orders UK |  |
| `driver_id` | uuid | no | FK→users |  |
| `client_id` | uuid | no | FK→users |  |
| `rating` | smallint | no |  |  |
| `comment` | text | sí |  |  |
| `created_at` | timestamp without time zone | sí |  |  |

## `driver_shift_subscriptions` — 9 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `driver_id` | uuid | no | FK→users |  |
| `shift_type` | character varying | no |  |  |
| `status` | character varying | no |  |  |
| `paid_amount` | numeric | no |  |  |
| `payment_method` | character varying | sí |  |  |
| `provider_payment_id` | character varying | sí |  |  |
| `starts_at` | timestamp with time zone | no |  |  |
| `ends_at` | timestamp with time zone | no |  |  |
| `created_at` | timestamp with time zone | no |  |  |
| `cancelled_at` | timestamp with time zone | sí |  |  |
| `cancelled_by` | uuid | sí | FK→users |  |
| `cancel_reason` | text | sí |  |  |

## `email_verifications` — 0 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `user_id` | uuid | no | PK FK→users |  |
| `code_hash` | text | no |  |  |
| `expires_at` | timestamp with time zone | no |  |  |
| `attempts` | integer | no |  |  |
| `last_sent_at` | timestamp with time zone | no |  |  |

## `fact_pedidos` — 94 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `pedido_fact_key` | integer | no | PK |  |
| `usuario_key` | integer | no | FK→dim_usuarios |  |
| `tiempo_creacion_key` | integer | no | FK→dim_tiempo |  |
| `tiempo_asignacion_key` | integer | sí | FK→dim_tiempo |  |
| `tiempo_entrega_key` | integer | sí | FK→dim_tiempo |  |
| `ubicacion_origen_key` | integer | sí | FK→dim_ubicaciones |  |
| `ubicacion_destino_key` | integer | sí | FK→dim_ubicaciones |  |
| `estado_pedido_key` | integer | no | FK→dim_estados_pedido |  |
| `estado_pago_key` | integer | sí | FK→dim_estados_pago |  |
| `pedido_id_original` | uuid | no |  |  |
| `conductor_id_original` | uuid | sí |  |  |
| `presupuesto_estimado` | numeric | sí |  | OBSOLETA (ciclo 19). NULL en el modelo de recojo. Se conserva por el histórico anterior. |
| `costo_real_producto` | numeric | sí |  | OBSOLETA (ciclo 19). NULL en el modelo de recojo. Se conserva por el histórico anterior. |
| `tarifa_delivery` | numeric | no |  | Ciclo 19: precio total del mandado; ingreso bruto de la operación. |
| `monto_total` | numeric | no |  | Ciclo 19: igual a tarifa_delivery. Lo escribe fn_sincronizar_pago desde payments.total_amount. |
| `comision_plataforma` | numeric | sí |  | Ciclo 19: lo escribe fn_sincronizar_pago desde payments. Hoy 0 — la comisión se cobra fuera de la app (D1). |
| `ganancia_conductor` | numeric | sí |  | Ciclo 19: lo escribe fn_sincronizar_pago desde payments.driver_earnings. |
| `tiempo_espera_asignacion_min` | integer | sí |  |  |
| `tiempo_compra_min` | integer | sí |  | Ciclo 19: minutos de asignación a RECOJO del encargo. El nombre viene del modelo anterior. |
| `tiempo_entrega_min` | integer | sí |  |  |
| `tiempo_total_min` | integer | sí |  |  |
| `es_express` | boolean | sí |  |  |
| `fue_cancelado` | boolean | sí |  |  |
| `tiene_foto_ticket` | boolean | sí |  | Ciclo 19: pasa a significar "hay foto del encargo". Se poblaba con el literal false. |
| `fecha_carga` | timestamp without time zone | sí |  |  |
| `fecha_actualizacion` | timestamp without time zone | sí |  |  |
| `categoria_key` | integer | sí | FK→dim_categorias_encargo |  |
| `modalidad_entrega` | character varying | sí |  |  |
| `es_para_tercero` | boolean | sí |  |  |
| `ofertas_recibidas` | integer | sí |  | Repartidores distintos que ofertaron. No cuenta el regateo: quien baja su precio tres veces sigue siendo uno compitiendo. |
| `precio_publicado` | numeric | sí |  | Lo que el cliente pidió pagar. `tarifa_delivery` es lo que terminó pagando. |
| `fue_contraoferta` | boolean | sí |  | La oferta aceptada pedía algo distinto de lo publicado. |
| `segundos_primera_oferta` | integer | sí |  |  |
| `motivo_cancelacion_key` | integer | sí | FK→dim_motivos_cancelacion |  |
| `veces_reasignado` | smallint | sí |  |  |
| `minutos_hasta_cancelacion` | integer | sí |  | Ciclo 38: desde que el mandado fue visible hasta que murió. Con SIN_OFERTAS mide cuánto aguantó la demanda sin respuesta. |
| `traspasos_con_encargo` | smallint | sí |  | Ciclo 38: veces que el encargo cambió de manos en la calle. Cifra a vigilar. |
| `merchant_key` | integer | sí | FK→dim_merchant | Ciclo 44. FK a dim_merchant. NULL para pedidos ERRAND. |
| `menu_item_key` | integer | sí | FK→dim_menu_item |  |
| `items_subtotal` | numeric | sí |  | Ciclo 44. Subtotal de ítems antes de descuentos. NULL para ERRAND. |
| `promo_discount` | numeric | sí |  |  |
| `charged_amount` | numeric | sí |  |  |
| `commission_amount` | numeric | sí |  |  |

## `menu_categories` — 5 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `merchant_id` | uuid | no | FK→merchants |  |
| `name` | character varying | no |  |  |
| `sort_order` | smallint | no |  |  |
| `is_visible` | boolean | no |  |  |

## `menu_items` — 7 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `merchant_id` | uuid | no | FK→merchants |  |
| `category_id` | uuid | sí | FK→menu_categories |  |
| `name` | character varying | no |  |  |
| `description` | text | sí |  |  |
| `price` | numeric | no |  |  |
| `photo_url` | text | sí |  |  |
| `is_available` | boolean | no |  | Ciclo 44. El "se acabó". Es la verdad operativa de la disponibilidad; `stock` es un apoyo opcional que puede apagarla pero nunca encenderla. |
| `stock` | smallint | sí |  |  |
| `prep_minutes_override` | smallint | sí |  |  |
| `requires_age_check` | boolean | no |  | Ciclo 44. Alcohol y similares: el repartidor verifica mayoría de edad al entregar. Si no hay mayor de edad, no se entrega y aplica la regla del cliente ausente. |
| `sale_starts_at` | time without time zone | sí |  | Ciclo 44. Franja de venta del producto, INDEPENDIENTE del horario del comercio. Existe para el horario municipal de venta de alcohol. |
| `sale_ends_at` | time without time zone | sí |  |  |
| `sort_order` | smallint | no |  |  |

## `menu_option_groups` — 1 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `item_id` | uuid | no | FK→menu_items |  |
| `name` | character varying | no |  |  |
| `min_select` | smallint | no |  |  |
| `max_select` | smallint | no |  |  |
| `sort_order` | smallint | no |  |  |

## `menu_options` — 2 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `group_id` | uuid | no | FK→menu_option_groups |  |
| `name` | character varying | no |  |  |
| `price_delta` | numeric | no |  |  |
| `is_available` | boolean | no |  |  |
| `sort_order` | smallint | no |  |  |

## `menu_promotions` — 1 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `merchant_id` | uuid | no | FK→merchants |  |
| `name` | character varying | no |  |  |
| `kind` | character varying | no |  |  |
| `value` | numeric | sí |  |  |
| `buy_qty` | smallint | sí |  |  |
| `pay_qty` | smallint | sí |  |  |
| `scope` | character varying | no |  |  |
| `target_id` | uuid | sí |  |  |
| `min_order` | numeric | sí |  |  |
| `weekdays` | ARRAY | sí |  |  |
| `starts_at` | timestamp with time zone | sí |  |  |
| `ends_at` | timestamp with time zone | sí |  |  |
| `max_redemptions` | smallint | sí |  | Ciclo 44. Cupo total de canjes. Lo consumido NO vive acá: se cuenta desde promo_redemptions, para no decrementar un contador (escritura destructiva y carrera). |
| `conditions_text` | character varying | no |  | Ciclo 44. Condiciones visibles junto al precio. Obligatorio: la plataforma publica la promoción, así que responde por informarla completa aunque el descuento lo |
| `is_active` | boolean | no |  |  |
| `banner_url` | text | sí |  |  |

## `merchant_charges` — 3 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `order_id` | uuid | no | PK FK→orders |  |
| `items_subtotal` | numeric | no |  |  |
| `discount_amount` | numeric | no |  |  |
| `charged_amount` | numeric | no |  | Lo que se cobra EN LA APP: solo la comida (subtotal menos descuentos). La tarifa de reparto se paga en la puerta y vive en payments.total_amount. |
| `commission` | numeric | no |  |  |
| `paid_to_merchant` | numeric | no |  |  |
| `method` | character varying | no |  |  |
| `provider` | character varying | no |  |  |
| `provider_ref` | character varying | sí | UK | Cargo (chr_…) u orden QR (ord_…) en la pasarela. NULL entre que se crea el pedido y que se emite el cobro. |
| `split_ref` | character varying | sí |  |  |
| `status` | character varying | no |  |  |
| `paid_at` | timestamp with time zone | sí |  |  |
| `created_at` | timestamp with time zone | no |  |  |

## `merchant_documents` — 0 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `merchant_id` | uuid | no | FK→merchants |  |
| `kind` | character varying | no |  | Tipo de documento: RUC, LICENCIA_FUNCIONAMIENTO, CARNE_SANITARIO, OTRO |
| `file_name` | character varying | no |  |  |
| `expires_at` | date | sí |  | Fecha de vencimiento. Licencia y carné vencen; el RUC no. |
| `status` | character varying | no |  | PENDING → APPROVED o REJECTED. El admin decide. |
| `reviewed_by` | uuid | sí | FK→users |  |
| `reviewed_at` | timestamp with time zone | sí |  |  |
| `reject_reason` | text | sí |  |  |
| `created_at` | timestamp with time zone | no |  |  |

## `merchant_hours` — 56 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `merchant_id` | uuid | no | FK→merchants |  |
| `weekday` | smallint | no |  |  |
| `opens_at` | time without time zone | no |  |  |
| `closes_at` | time without time zone | no |  |  |

## `merchant_incidents` — 0 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `order_id` | uuid | no | FK→orders |  |
| `merchant_id` | uuid | no | FK→merchants |  |
| `kind` | character varying | no |  |  |
| `notes` | text | sí |  |  |
| `reported_by` | uuid | no | FK→users |  |
| `created_at` | timestamp with time zone | no |  |  |

## `merchant_order_items` — 3 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `order_id` | uuid | no | FK→orders |  |
| `menu_item_id` | uuid | sí | FK→menu_items |  |
| `name_snapshot` | character varying | no |  |  |
| `unit_price_snapshot` | numeric | no |  |  |
| `quantity` | smallint | no |  |  |
| `options_snapshot` | jsonb | sí |  |  |
| `promo_snapshot` | jsonb | sí |  |  |
| `line_total` | numeric | no |  |  |
| `requires_age_check` | boolean | no |  |  |
| `note` | text | sí |  |  |

## `merchant_orders` — 3 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `order_id` | uuid | no | PK FK→orders |  |
| `merchant_id` | uuid | no | FK→merchants |  |
| `status` | character varying | no |  |  |
| `prep_minutes` | smallint | no |  |  |
| `ready_eta_at` | timestamp with time zone | no |  |  |
| `ready_at` | timestamp with time zone | sí |  | Ciclo 44. Cuándo estuvo listo DE VERDAD. Contra ready_eta_at mide la puntualidad del comercio, y es el dato que habilita la publicación anticipada a la flota. |
| `picked_up_at` | timestamp with time zone | sí |  |  |
| `merchant_note` | text | sí |  |  |
| `pickup_code_hash` | character varying | sí |  |  |
| `created_at` | timestamp with time zone | no |  |  |
| `pickup_code_expires_at` | timestamp with time zone | sí |  | Ciclo 44. Hasta cuándo vale el código de recojo (15 min). Después de eso hay que regenerarlo. |
| `pickup_code_verified_at` | timestamp with time zone | sí |  | Ciclo 44. Cuándo el repartidor presentó el código. Una vez verificado, el hash deja de valer: la verificación es de un solo uso. |

## `merchant_reviews` — 0 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `order_id` | uuid | no | FK→orders UK |  |
| `merchant_id` | uuid | no | FK→merchants |  |
| `client_id` | uuid | no | FK→users |  |
| `rating` | smallint | no |  |  |
| `comment` | text | sí |  |  |
| `created_at` | timestamp with time zone | no |  |  |

## `merchant_users` — 5 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `merchant_id` | uuid | no | PK FK→merchants |  |
| `user_id` | uuid | no | PK FK→users |  |
| `merchant_role` | character varying | no |  |  |
| `is_on_call` | boolean | no |  | Ciclo 44. Recibe el escalado de 60 s cuando nadie atiende el tablero. Si ningún miembro lo tiene, el aviso cae en todos los OWNER; si tampoco hay, en el admin. |

## `merchants` — 9 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `name` | character varying | no |  |  |
| `kind` | character varying | no |  | Ciclo 44. Rubro del comercio. Decide reglas: LICORERIA exige franja horaria del alcohol y verificación de edad; FARMACIA distingue venta libre de receta (la rec |
| `ruc` | character varying | sí |  |  |
| `phone` | character varying | sí |  |  |
| `address` | text | no |  |  |
| `lat` | numeric | no |  |  |
| `lng` | numeric | no |  |  |
| `logo_file_name` | character varying | sí |  |  |
| `status` | character varying | no |  |  |
| `is_open` | boolean | no |  |  |
| `paused_until` | timestamp with time zone | sí |  | Ciclo 44. Pausa temporal del comercio. Se lee SOLO en el catálogo y en la revalidación del checkout; ninguna ruta de estado de pedido debe mirarlo. No necesita  |
| `default_prep_minutes` | smallint | no |  |  |
| `close_margin_minutes` | smallint | no |  |  |
| `delivery_radius_km` | numeric | no |  |  |
| `commission_rate` | numeric | no |  |  |
| `menu_version` | integer | no |  | Ciclo 44. Sube con cada escritura de catálogo. El checkout compara contra la versión que vio el carrito para detectar cambios de precio o disponibilidad. |
| `payout_ref` | character varying | sí |  |  |
| `yape_phone` | character varying | sí |  |  |
| `created_at` | timestamp with time zone | no |  |  |
| `immediate_dispatch` | boolean | no |  | Ciclo 63. El pedido sale a la flota al confirmarse, sin esperar a que el comercio lo marque listo. Para rubros sin preparación real. |

## `order_attachments` — 0 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `order_id` | uuid | no | FK→orders |  |
| `sender_id` | uuid | no | FK→users |  |
| `file_name` | character varying | no |  |  |
| `byte_size` | integer | no |  |  |
| `created_at` | timestamp with time zone | no |  |  |

## `order_audit` — 54 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `order_id` | uuid | no |  |  |
| `client_id` | uuid | no |  |  |
| `driver_id` | uuid | sí |  |  |
| `action` | character varying | no |  |  |
| `snapshot` | jsonb | no |  |  |
| `cancelled_by` | uuid | sí |  |  |
| `created_at` | timestamp without time zone | sí |  |  |
| `reason_code` | character varying | sí |  |  |
| `reason_notes` | text | sí |  |  |
| `late_cancel_ack_at` | timestamp with time zone | sí |  | Ciclo 77. Cuándo confirmó el cliente el aviso de cancelación tardía (cláusula 5). Solo en ORDER_CANCELLED con reason_code CLIENTE_DESISTIO_CON_ENCARGO. |
| `late_cancel_terms_version` | character varying | sí |  | Ciclo 77. TERMS_VERSION vigente cuando aceptó el aviso: qué texto de la cláusula 5 le aplica. |

## `order_bids` — 5 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `order_id` | uuid | no | FK→orders |  |
| `driver_id` | uuid | no | FK→users |  |
| `amount` | numeric | no |  |  |
| `published_fee` | numeric | no |  |  |
| `status` | character varying | no |  |  |
| `created_at` | timestamp with time zone | no |  |  |
| `expires_at` | timestamp with time zone | no |  | Ciclo 69. TIMESTAMPTZ: antes era naive y la app lo leía con el desfase del servidor, mostrando cuentas atrás de horas. |

## `order_messages` — 0 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `order_id` | uuid | no | FK→orders |  |
| `sender_id` | uuid | no | FK→users |  |
| `recipient_id` | uuid | no | FK→users |  |
| `ciphertext` | text | no |  |  |
| `nonce` | character varying | no |  |  |
| `sender_public_key` | character varying | no |  |  |
| `client_msg_id` | character varying | no |  |  |
| `created_at` | timestamp with time zone | no |  |  |
| `read_at` | timestamp with time zone | sí |  |  |

## `orders` — 10 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `client_id` | uuid | no | FK→users |  |
| `status` | character varying | no |  |  |
| `item_description` | text | sí |  | Ciclo 19: qué hay que recoger, no qué hay que comprar. |
| `pickup_address` | text | sí |  | Ciclo 19: punto de recojo, ya no "dirección de compra". |
| `pickup_lat` | numeric | sí |  |  |
| `pickup_lng` | numeric | sí |  |  |
| `delivery_address` | text | sí |  |  |
| `delivery_lat` | numeric | sí |  |  |
| `delivery_lng` | numeric | sí |  |  |
| `estimated_budget` | numeric | sí |  | OBSOLETA (ciclo 19). Presupuesto del modelo "compra por mí". NULL en pedidos nuevos. |
| `actual_product_cost` | numeric | sí |  | OBSOLETA (ciclo 19). Costo real del producto en el modelo "compra por mí". |
| `receipt_image_url` | text | sí |  | Ciclo 19: dormida. La foto vuelve como prueba de recojo dentro del chat (D3), no acá — /uploads se sirve sin auth. |
| `delivery_fee` | numeric | no |  | Ciclo 19: precio TOTAL del mandado, lo único que paga el cliente. Negociable mientras esté en PENDING_ASSIGNMENT. |
| `created_at` | timestamp without time zone | sí |  |  |
| `payment_status` | text | sí |  | pending / paid / failed. Espejo de payments.status, sincronizado por trigger en ambos sentidos (ciclo 22). Lo escriben tanto los webhooks de las pasarelas como  |
| `payment_method` | character varying | no |  |  |
| `delivery_mode` | character varying | no |  |  |
| `item_category` | character varying | sí |  |  |
| `sender_phone` | character varying | sí |  |  |
| `recipient_phone` | character varying | sí |  |  |
| `driver_notes` | text | sí |  |  |
| `recipient_type` | character varying | no |  |  |
| `recipient_name` | character varying | sí |  |  |
| `delivery_code_hash` | character varying | sí |  |  |
| `delivery_code_expires_at` | timestamp with time zone | sí |  |  |
| `delivery_code_verified_at` | timestamp with time zone | sí |  |  |
| `published_at` | timestamp with time zone | no |  | Ciclo 38: desde cuándo es visible para la flota. Se pone en el futuro al crear (ventana de gracia) y se reinicia al volver a la bolsa. |
| `announced_at` | timestamp with time zone | sí |  |  |
| `released_count` | smallint | no |  |  |
| `cancel_reason_code` | character varying | sí |  |  |
| `cancel_notes` | text | sí |  |  |
| `handoff_lat` | numeric | sí |  |  |
| `handoff_lng` | numeric | sí |  |  |
| `handoff_address` | text | sí |  |  |
| `handoff_from_driver_id` | uuid | sí | FK→users | Ciclo 38: si no es NULL, el mandado es un RELEVO — el encargo ya fue recogido y está en poder de este repartidor. |
| `handoff_updated_at` | timestamp with time zone | sí |  |  |
| `order_kind` | character varying | no |  | Ciclo 44. ERRAND = mandado descrito por el cliente (el modelo del ciclo 19). MERCHANT = pedido de catálogo a un comercio afiliado. Toda consulta pensada para ma |
| `merchant_id` | uuid | sí | FK→merchants |  |
| `route_km` | numeric | sí |  | Ciclo 70. Distancia recojo -> entrega usada para sugerir la tarifa (haversine por ROAD_FACTOR). NULL en los pedidos anteriores al ciclo. |
| `route_min` | integer | sí |  | Ciclo 70. Minutos estimados a AVERAGE_SPEED_KMH. Hoy solo se registra; la fórmula no lo usa. |

## `password_resets` — 2 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `user_id` | uuid | no | FK→users |  |
| `token_hash` | text | no | UK |  |
| `expires_at` | timestamp without time zone | no |  |  |
| `used_at` | timestamp without time zone | sí |  |  |
| `created_at` | timestamp without time zone | no |  |  |

## `payment_events` — 0 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `provider` | character varying | no |  |  |
| `event_id` | character varying | no |  |  |
| `payload` | jsonb | no |  |  |
| `processed` | boolean | no |  |  |
| `created_at` | timestamp with time zone | no |  |  |

## `payments` — 10 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `order_id` | uuid | no | FK→orders |  |
| `status` | character varying | no |  | PENDING / PAID / VOIDED. Describe si el mandado se cobró, no el ciclo de un PaymentIntent — ver plan/22-coherencia-datos.md. |
| `total_amount` | numeric | sí |  |  |
| `platform_commission` | numeric | sí |  |  |
| `driver_earnings` | numeric | sí |  |  |
| `created_at` | timestamp without time zone | sí |  |  |
| `captured_at` | timestamp without time zone | sí |  |  |
| `payment_method` | character varying | sí |  |  |
| `provider` | character varying | sí |  | Pasarela que procesó el cobro. Hoy siempre CULQI; el histórico puede traer STRIPE o TAYPI. |
| `provider_payment_id` | character varying | sí |  | Identificador del cargo o de la orden QR en la pasarela (chr_… / ord_… en Culqi). NULL mientras no se haya emitido ninguno: es la marca de "todavía no se cobró  |
| `payer_wallet` | character varying | sí |  |  |
| `expires_at` | timestamp without time zone | sí |  |  |

## `promo_redemptions` — 0 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `promotion_id` | uuid | no | PK FK→menu_promotions |  |
| `order_id` | uuid | no | PK FK→orders |  |
| `created_at` | timestamp with time zone | no |  |  |

## `push_tokens` — 7 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `user_id` | uuid | no | FK→users |  |
| `token` | character varying | no | UK |  |
| `platform` | character varying | no |  |  |
| `created_at` | timestamp without time zone | sí |  |  |
| `updated_at` | timestamp without time zone | sí |  |  |

## `refresh_tokens` — 185 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `user_id` | uuid | no | FK→users |  |
| `token_hash` | character varying | no | UK |  |
| `token_version` | integer | no |  |  |
| `expires_at` | timestamp with time zone | no |  |  |
| `created_at` | timestamp with time zone | no |  |  |
| `revoked_at` | timestamp with time zone | sí |  |  |

## `refunds` — 0 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `order_id` | uuid | no | FK→orders |  |
| `amount` | numeric | no |  |  |
| `kind` | character varying | no |  |  |
| `reason` | character varying | no |  |  |
| `notes` | text | no |  |  |
| `fault` | character varying | no |  |  |
| `borne_by` | character varying | no |  |  |
| `method` | character varying | no |  |  |
| `proof_file_name` | character varying | sí |  |  |
| `requested_by` | uuid | no | FK→users |  |
| `executed_by` | uuid | sí | FK→users |  |
| `provider_ref` | character varying | sí | UK |  |
| `status` | character varying | no |  |  |
| `recovered_at` | timestamp with time zone | sí |  |  |
| `created_at` | timestamp with time zone | no |  |  |

## `sanction_log` — 0 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `user_id` | uuid | no | FK→users |  |
| `kind` | character varying | no |  |  |
| `wait_minutes` | integer | no |  |  |
| `strikes` | integer | sí |  |  |
| `detail` | text | sí |  |  |
| `created_at` | timestamp with time zone | no |  |  |

## `user_blocks` — 0 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `blocker_id` | uuid | no | PK FK→users |  |
| `blocked_id` | uuid | no | PK FK→users |  |
| `order_id` | uuid | sí | FK→orders |  |
| `created_at` | timestamp with time zone | no |  |  |

## `users` — 18 filas

| Columna | Tipo | Nulo | Clave | Comentario |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `email` | character varying | no | UK |  |
| `password_hash` | character varying | no |  |  |
| `first_name` | character varying | no |  |  |
| `last_name` | character varying | no |  |  |
| `phone` | character varying | sí |  |  |
| `role` | character varying | no |  | CLIENT / DRIVER / PLATFORM_ADMIN / MERCHANT (ciclo 44). El rol MERCHANT solo dice que esta persona opera un comercio; CUÁL comercio lo dice merchant_users, porq |
| `created_at` | timestamp without time zone | sí |  |  |
| `public_key` | character varying | sí |  |  |
| `token_version` | integer | no |  |  |
| `vehicle_plate` | character varying | sí |  | Ciclo 34: matrícula del vehículo del repartidor. Visible en su perfil público. |
| `account_status` | character varying | no |  | Ciclo 39. ACTIVE: opera normal. PENDING_REVIEW: le falta un documento o se le venció uno; puede entrar pero no ponerse en línea. SUSPENDED: decisión del admin,  |
| `suspended_reason` | text | sí |  |  |
| `suspended_at` | timestamp with time zone | sí |  |  |
| `suspended_by` | uuid | sí | FK→users |  |
| `suspended_until` | timestamp with time zone | sí |  | Ciclo 43. Cuándo se levanta sola la suspensión. NULL con account_status=SUSPENDED significa INDEFINIDA (solo la quita un admin); NULL con la cuenta activa no si |
| `photo_file_name` | character varying | sí |  | Ciclo 64. Archivo de la foto de perfil en uploads/. NULL = sin foto, y la app pinta la inicial. |
| `deleted_at` | timestamp with time zone | sí |  | Ciclo 66. Cuenta borrada por su dueño: la fila sigue por los registros que la referencian, pero ya no tiene datos personales y no puede iniciar sesión. |
| `terms_accepted_at` | timestamp with time zone | sí |  | Ciclo 71. Cuándo aceptó los términos. NULL en las cuentas anteriores y en las que crea el panel. |
| `terms_version` | character varying | sí |  | Ciclo 71. Qué versión aceptó (TERMS_VERSION de config/legal.ts). Sin esto, cambiar los términos obligaría a repreguntar a todos. |
| `email_verified_at` | timestamp with time zone | sí |  | Ciclo 76. Cuándo demostró el buzón: con el código, al completar un reset de contraseña o (fase C) con Google. |
| `email_verification_required` | boolean | no |  | Ciclo 76. true = no recibe sesión hasta verificar. false = exenta (cuentas previas al ciclo 76 y altas del admin). |
