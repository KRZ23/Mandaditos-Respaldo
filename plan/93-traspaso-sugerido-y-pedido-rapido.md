# 93 — Traspaso con sugerencia, urgencia, asignación del admin y pedido rápido

> Estado: **implementado (2026-11-12)**, fases 0 a 3, sin desplegar. Rama: `feat/tarifa-de-servicio-pasarela`.
> Migraciones 93, 94 y 95. La sugerencia al más cercano va **siempre activa** (decisión del 2026-11-12:
> sin interruptor global). Los urgentes vencen a los 30 min de quedar urgentes (`ORDER_URGENT_TTL_MINUTES`).
> Tres frentes que se tocan entre sí. Orden de trabajo al final.

## Qué hay hoy (leído del código, no supuesto)

**Soltar un mandado (`services/orderRelease.ts`).** `releaseDelivery` libera la entrega, y si el
repartidor tenía el encargo congela su posición (`handoff_lat/lng`, `custody_state = PENDING_HANDOFF`)
y devuelve el pedido a `PENDING_ASSIGNMENT` con `announced_at = NULL`. Hasta `MAX_ORDER_RELEASES` (3)
rebotes; el cuarto lo cancela.

**Cómo vuelve a la flota.** `publicarPendientes` (`orderSweep.ts`) toma todo `PENDING_ASSIGNMENT` sin
anunciar y manda `order:new` + push **a todos los repartidores en línea a la vez**. Después, la
elección es por ofertas: el cliente elige (`acceptBid`, único punto de asignación).

**Repartidores cerca (`services/nearby.ts`).** `findNearbyDrivers` filtra por radio y GPS fresco, pero
ordena por *recencia*, no por distancia, y no descarta ocupados, bloqueados ni en cooldown. Está hecho
para dibujar puntos, no para elegir a alguien.

**Admin.** Puede cancelar (`/admin/orders/:id/cancel`) y quitar el mandado al repartidor
(`/admin/orders/:id/release`). **No existe asignar.** Sí existe `DriverPicker` (se usa en turnos).

**Códigos.** El de **entrega** vive en `orders` (`delivery_code_hash`) y es del pedido, no del
repartidor: un relevo no lo afecta. El de **recojo** vive en `merchant_orders` y también es del pedido,
no de quien lo generó (ver «Hallazgo» abajo). El de **traspaso** (`deliveries.handoff_code_hash`) es el
que ya cambia de manos con el encargo.

**Pedido rápido (ciclo 63).** `merchants.immediate_dispatch` se siembra por rubro: todo lo que no es
`RESTAURANTE`. Pero el checkout nuevo de Courier (2026-11-11) nace **sin destino** y el destino solo se
puede confirmar con la cocina en `READY`. Se exige en tres sitios:
`courierDestination.ts:17`, `utils/courierStages.ts` (`canConfirmDestination`) y
`CourierDeliveryScreen` (`ready`). Resultado: una farmacia espera a que alguien toque «Listo» antes de
que el cliente pueda siquiera poner la dirección. Es la espera en serie que el ciclo 63 quiso quitar.

## Hallazgo (pequeño, va primero)

**Soltar no invalida el código de recojo.** El repartidor A pide su código de recojo (vale 15 min,
hash por pedido), suelta el mandado antes de recoger, entra B. El código de A sigue siendo válido: si
llega al local y lo muestra, `verificarCodigoRecojo` lo acepta y marca `PICKED_UP` sobre la entrega de
B. Arreglo: `releaseDelivery` anula `merchant_orders.pickup_code_*` cuando el pedido es de comercio y
aún no se recogió. Prueba: A genera, suelta, B se asigna, el código de A responde `sin_codigo`.

## Decisiones

> **Decidido (2026-11-12):** aceptar una sugerencia **asigna directo** a la tarifa ya publicada (1).
> Las demás (2–4) van con lo recomendado salvo que se diga otra cosa; los tiempos son variables de
> entorno.

1. **¿Qué significa «aceptar» una sugerencia?** ✅ **Asignación directa a la tarifa ya
   publicada**: el cliente ya la aceptó y ya esperó; hacerle elegir otra vez le suma otra espera. Es el
   primer caso del sistema donde asigna alguien que no es el cliente, así que el cliente recibe aviso y
   `acceptBid` deja de ser el *único* punto de asignación (se extrae una función común, ver Fase 2).
   La alternativa —que la sugerencia sea solo una oferta más y el cliente elija— no resuelve la prisa.
2. **Alcance de la sugerencia.** Recomiendo **solo traspasos** (`released_count > 0`). Los mandados
   nuevos siguen por oferta, como hoy.
3. **Tiempos:** 60 s por candidato y hasta 3 candidatos → ≤ 3 min antes de pasar a urgente.
4. **Pedido rápido:** recomiendo **«listo» automático al confirmarse el pago** para los rubros sin
   cocina, no un atajo en el botón del local. El local conserva el reporte de «sin stock».

## Fase 0 — Preparación (sin cambio de comportamiento)

- Anular el código de recojo al soltar (hallazgo). 
- **Reproducir el pedido rápido con una prueba**: comercio `FARMACIA`, pago confirmado → hoy el destino
  se rechaza con `no_listo`. Esa prueba pasa a verde en la Fase 1.

## Fase 1 — Pedido rápido de verdad

**Idea:** el cliente de una farmacia no debe esperar a que el local toque «Listo».

- Al confirmarse el pago (`anunciarPedidoPagado`), si `merchants.immediate_dispatch` y el pedido espera
  destino: `merchant_orders.status = 'READY'`, `ready_at = now()`, y el mismo aviso que `marcarListo`
  («Confirma la dirección de entrega»). Se extrae `marcarListo` a una función interna que ambos llaman.
- Con eso **no cambian** `courierDestination.ts`, `courierStages` ni `CourierDeliveryScreen`: ya
  funcionan con `READY`.
- Columna `merchant_orders.ready_auto BOOLEAN DEFAULT false`. **Sin ella se rompen las métricas**:
  Finanzas mide «cocina real vs prometida» con `ready_at`, y un `READY` automático dejaría a toda
  farmacia con cocina de 0 minutos y sin alertas de retraso reales.
- Al local le llega el pedido ya como «listo para entregar» con el aviso «Pedido pagado: prepáralo».
  Sigue pudiendo reportar `SIN_STOCK` (cancela y reembolsa).
- App: para estos comercios no mostrar «preparando» ni los minutos de preparación (`prepMinutes`) en
  las tarjetas; la etapa dice «Listo para recoger». `mapOrder` expone `quickOrder` desde
  `immediate_dispatch`.
- `SQL_COMERCIO_PEDIBLE` usa `close_margin_minutes` para no aceptar pedidos que no dan tiempo de
  cocinar: para `immediate_dispatch` el margen debe ser 0.
- Variable `QUICK_ORDER_AUTO_READY` (activa por defecto; apagarla vuelve al comportamiento de hoy).
- Pruebas: farmacia (sin esperar al local), restaurante (igual que hoy), SIN_STOCK tras el `READY`
  automático, y que Finanzas no cuente `ready_auto` como cocina.

## Fase 2 — Urgencia y asignación del admin

Va **antes** que la sugerencia porque es su salida final.

**Datos (migración 93):** `orders.urgent_at TIMESTAMPTZ` + índice parcial `WHERE urgent_at IS NOT NULL
AND status = 'PENDING_ASSIGNMENT'`. Se limpia al asignarse.

**Quién la pone:** un traspaso queda urgente cuando se agotan las sugerencias (Fase 3) o, con las
sugerencias apagadas, **de inmediato al soltar con el encargo encima** (es el caso en que hay un
paquete sin dueño en la calle). Sin encargo encima no es urgente por sí solo.

**Qué cambia:**
- Bolsa del repartidor: `mapOrder` agrega `urgent`; la lista lo ordena primero y `OrderCard` lleva el
  badge «URGENTE». `order:new` y la push cambian el texto («Mandado urgente — tarifa S/ X»).
- `notifyAdmins` cuando un pedido pasa a urgente (hoy el admin no se entera).
- **Asignar:** `POST /admin/orders/:id/assign { driverId, reason }`, con el `reason` de 10–500
  caracteres que ya exige todo lo que escribe el admin, y fila `ORDER_ASSIGNED` en `admin_audit`.
  - Solo sobre `PENDING_ASSIGNMENT`.
  - Valida lo mismo que ofertar: repartidor `ACTIVE`, turno vigente, en línea con GPS fresco, sin
    entrega ni custodia pendiente, sin bloqueo con el cliente, no suspendido.
  - Se extrae de `acceptBid` una `asignarDirecto(orderId, driverId, amount, origen)` (mismo advisory
    lock por repartidor, mismo `UPDATE … WHERE status = 'PENDING_ASSIGNMENT'`, mismo ajuste de
    `payments`). `acceptBid` y el admin la usan. **Es lo más delicado del plan**: cuidar no cambiar la
    garantía de una sola asignación.
  - Avisa al repartidor (push + socket para que la app adopte el pedido, como `bid:accepted`) y al
    cliente.
- Admin (app): `MandadosScreen` gana el chip **Urgentes**, un badge en la fila y la acción «Asignar
  repartidor» con `ReasonSheet` + `DriverPicker` (ya existen). La coordinación previa con el repartidor
  es humana, fuera de la app.
- Pruebas: asignar OK; rechazos (ocupado, sin turno, bloqueado, no pendiente); carrera admin vs oferta
  elegida por el cliente al mismo tiempo (una sola gana); auditoría.

## Fase 3 — Sugerir al repartidor más cercano

**Datos (migración 94):** `order_suggestions` (`order_id` con CASCADE, `driver_id`, `rank`,
`distance_m`, `suggested_at`, `expires_at`, `outcome` en `PENDING | ACCEPTED | DECLINED | EXPIRED |
SUPERSEDED`, `responded_at`), con índice único parcial: **una sugerencia `PENDING` por pedido**. Es
también lo que permite medir cuántas se aceptan y cuánto tardan.

**Ranking (`services/sugerencias.ts`):** Haversine desde la última posición de cada repartidor hasta el
punto de recojo (o el de traspaso si hay encargo en la calle), del más cercano al más lejano. Se
descartan: GPS viejo, fuera de `SUGGEST_RADIUS_KM`, ocupados o en custodia (`DRIVER_OCUPADO_SQL`),
quien soltó este mismo pedido, bloqueados con el cliente, cuentas no `ACTIVE`, sin turno, y en cooldown
cuando `DRIVER_ABANDON_COOLDOWN_ENABLED` está encendido.

**Flujo:**
1. Al soltar, `iniciarSugerencias(orderId)` crea la sugerencia #1 (push `order_suggested` + socket
   `order:suggested` a `user:{id}`). Sin candidatos → urgente en el acto.
2. `publicarPendientes` **no anuncia a la flota mientras haya una sugerencia `PENDING`** (la condición
   es `NOT EXISTS` sobre `order_suggestions`, no una columna nueva).
3. El barrido (`escalarSugerencias`, mismo ciclo de 5 s) vence las expiradas (`EXPIRED`) y pasa a la
   siguiente. Agotados los candidatos: `urgent_at = now()`, `announced_at = NULL` → la anuncia a todos
   como urgente y avisa a los admins (Fase 2).
4. El repartidor responde con `POST /orders/:id/suggestion/accept|decline`. `accept` llama a
   `asignarDirecto` con la tarifa publicada; si ya no está libre o el pedido ya no está pendiente,
   responde 409 con el motivo, igual que ofertar.
5. Al cliente: «Estamos buscando a otro repartidor cercano» durante la ventana (`order:released` ya
   existe; se agrega el texto).

**App del repartidor:** `SugerenciaSheet` (`HojaModal`, mismo esquema que `OfertaEntranteSheet`) con
cuenta regresiva, recojo, destino, tarifa y «Aceptar» / «No puedo». Salta sobre cualquier pantalla; si
la app estaba cerrada, la push abre la hoja.

**Variables:** `SUGGEST_ENABLED` (apagada por defecto, como el cooldown: se enciende cuando convenga),
`SUGGEST_MAX_CANDIDATES=3`, `SUGGEST_WINDOW_SECONDS=60`, `SUGGEST_RADIUS_KM=5`. Apagada, el traspaso se
comporta como hoy salvo por la urgencia de la Fase 2.

**Pruebas:** el ranking respeta cada exclusión; ignora → pasa al siguiente; todos fallan → urgente;
acepta → asignado y sin anuncio a la flota; el anuncio general espera mientras hay una `PENDING`;
carrera entre `accept` y el vencimiento; con `SUGGEST_ENABLED=false` nada cambia.

## Detalle de implementación (archivo por archivo)

Prioridad: **0 → 1 → 2 → 3**. La 0 es un hueco de seguridad; la 1 es un fallo que ya sufren las
farmacias; la 2 es lo que se va a usar con 4 repartidores; la 3 se apoya en la 2.

### Fase 0
| Archivo | Cambio |
|---|---|
| `services/orderRelease.ts` | En la transacción de `releaseDelivery`, para `order_kind = 'MERCHANT'`: `UPDATE merchant_orders SET pickup_code_hash = NULL, pickup_code_expires_at = NULL WHERE order_id = $1 AND pickup_code_verified_at IS NULL`. Respeta el CHECK que exige los dos nulos a la vez |
| `test/traspasoCodigos.test.ts` | Código de recojo anulado al soltar; el de entrega (en `orders`) sigue intacto |

### Fase 1
| Archivo | Cambio |
|---|---|
| `schema/93_pedido_rapido.sql` | `merchant_orders.ready_auto BOOLEAN NOT NULL DEFAULT false` |
| `config/merchants.ts` | `QUICK_ORDER_AUTO_READY` (activa salvo `=false`) |
| `services/merchantOrders.ts` | `anunciarPedidoPagado`: si el comercio es `immediate_dispatch`, el pedido espera destino y la cocina está en `PREPARING` → `READY` con `ready_auto = true`, y el mismo aviso que `marcarListo` (se extrae `avisarPedidoListo`). Al local le llega «Pedido pagado: embólsalo» en vez de «Nuevo pedido» |
| `services/finanzas.ts` | La comparación cocina real vs prometida ignora `ready_auto` |
| `services/merchantAvailability.ts` | Sin cocina, el corte de pedidos usa 0 min de preparación (sigue el margen de cierre) |
| `services/orderMapper.ts` + `ORDER_COLUMNS` | `quickOrder` desde `merchants.immediate_dispatch` |
| App `utils/courierStages.ts`, seguimiento de Courier | Con `quickOrder` la etapa de cocina dice «Listo para recoger» y no muestra «Preparando» |
| `test/pedidoRapido.test.ts` | Farmacia: tras pagar se puede confirmar destino sin tocar «Listo». Restaurante: igual que hoy. Finanzas no cuenta `ready_auto` |

### Fase 2
| Archivo | Cambio |
|---|---|
| `schema/94_traspaso_urgente.sql` | `orders.urgent_at TIMESTAMPTZ` + índice parcial |
| `services/bids.ts` | Se extrae `asignarEnTransaccion(client, …)` del cuerpo de `acceptBid` (lock por repartidor, `UPDATE … WHERE status = 'PENDING_ASSIGNMENT'`, `deliveries`, rechazo de las demás ofertas, retiro de las del ganador, ajuste de `payments`, `urgent_at = NULL`). `acceptBid` la llama igual que antes. Nueva `asignarDirecto(orderId, driverId, origen)` que valida elegibilidad y la llama con la tarifa publicada |
| `services/elegibilidad.ts` | `motivoNoElegible(client, driverId, clientId)`: cuenta `ACTIVE`, en línea con GPS fresco, turno vigente, sin entrega ni custodia, sin bloqueo con el cliente |
| `services/asignacion.ts` | `avisarAsignacion(...)`: los avisos que hoy hace la ruta de aceptar (cliente, flota, comercio, perdedores, retiradas) en un solo sitio; la ruta y el admin la usan. Al repartidor: `bid:accepted` si vino de una oferta, `delivery:assigned` si no |
| `services/orderRelease.ts` | Con el encargo encima y sin sugerencias: `urgent_at = now()` en el mismo UPDATE. `ReleaseResult.urgente` |
| `services/traspaso.ts` | `despuesDeSoltar(resultado)`: avisa a los admins si quedó urgente. Lo llaman los 3 sitios que sueltan (repartidor, barrido, admin) |
| `services/orderSweep.ts` | `publicarPendientes`: texto «Mandado urgente» |
| `routes/orders.ts` | `/orders/available` ordena urgentes primero |
| `routes/adminActions.ts` | `GET /admin/orders` con `urgent_at`; `POST /admin/orders/:id/assign { driverId, reason }` → `asignarDirecto` + `admin_audit ORDER_ASSIGNED` |
| `ws/events.ts` ↔ app `ws/types.ts` | `delivery:assigned { orderId, deliveryId, amount, origin }` |
| App `hooks/useNotifications.ts` | `delivery:assigned` adopta el pedido y abre la entrega, como `bid:accepted` |
| App `components/OrderCard.tsx`, inicio del repartidor | Badge «URGENTE» y primero en la lista |
| App `screens/admin/MandadosScreen.tsx` | Chip «Urgentes», badge en la fila y «Asignar repartidor» con hoja propia (`AsignarRepartidorSheet`: `DriverPicker` + motivo) |
| `test/asignacionAdmin.test.ts` | Asigna; rechaza ocupado, sin turno, bloqueado, no pendiente; carrera admin vs cliente (gana uno); auditoría; urgencia al soltar con encargo |

### Fase 3
| Archivo | Cambio |
|---|---|
| `schema/95_sugerencias.sql` | `order_suggestions` + único parcial `PENDING` por pedido |
| `config/sugerencias.ts` | `SUGGEST_ENABLED` (apagada), `SUGGEST_MAX_CANDIDATES` 3, `SUGGEST_WINDOW_SECONDS` 60, `SUGGEST_RADIUS_KM` 5 |
| `services/sugerencias.ts` | `candidatos(client, orderId)`, `reservarSugerencia(client, orderId)` (inserta la siguiente o pone `urgent_at`), `avisarSugerencia`, `escalarSugerencias` (barrido), `responderSugerencia(orderId, driverId, acepta)` |
| `services/orderRelease.ts` | Con `SUGGEST_ENABLED`, reserva la primera sugerencia **dentro de la misma transacción** que suelta: nunca hay un instante en que el pedido esté libre para todos antes de que exista la sugerencia |
| `services/orderSweep.ts` | `publicarPendientes` no anuncia mientras haya una `PENDING`; `escalarSugerencias` en el ciclo de 5 s |
| `routes/orders.ts` / `services/bids.ts` | `/orders/available` y `placeBid` excluyen el pedido reservado para otro |
| `routes/sugerencias.ts` | `GET /orders/suggestion/mine`, `POST /orders/:id/suggestion/accept`, `POST /orders/:id/suggestion/decline` |
| App `components/SugerenciaSheet.tsx` + host global | Hoja con cuenta regresiva; escucha `order:suggested` y `order:suggestion-gone`; al abrir pregunta por `/suggestion/mine` |
| `test/sugerencias.test.ts` | Ranking y exclusiones; vence → siguiente; agota → urgente; acepta → asignado; retenido para la flota mientras está `PENDING`; apagado = comportamiento de hoy |

## Orden y tamaño

| Fase | Qué | Depende de | Tamaño | Cambia la app |
|---|---|---|---|---|
| 0 | Código de recojo + prueba que reproduce | — | S | No |
| 1 | Pedido rápido | 0 | S–M | Sí (textos de etapa) |
| 2 | Urgencia + asignar del admin | — | M | Sí (repartidor y admin) |
| 3 | Sugerencia del más cercano | 2 | L | Sí (hoja del repartidor) |

Las Fases 1 y 2 son independientes; si hay que priorizar, **la 1 es la más barata y la que más se nota
en farmacias**. La 3 no tiene sentido sin la 2.

## Riesgos

- **Una sola asignación.** `asignarDirecto` toca el corazón de `acceptBid`; se prueba la carrera
  admin/cliente/sugerencia antes de seguir.
- **Flota de 4.** Con tan pocos, el ranking casi siempre devolverá 0–2 candidatos: la urgencia y la
  asignación del admin son lo que de verdad se va a usar. Por eso la Fase 2 va primero.
- **`ready_auto` olvidado** distorsiona Finanzas. Está en la Fase 1 por eso.
- **Privacidad.** El ranking usa la posición exacta, pero nada de eso sale al cliente ni a otros
  repartidores: solo se le dice al candidato «estás cerca», sin distancias de los demás.
- **Todo lo de la app exige build nueva** (EAS). El backend va por delante y es compatible hacia atrás:
  una app vieja no ve la hoja de sugerencia y el pedido pasa a urgente tras la ventana.
