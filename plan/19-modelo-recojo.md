# Ciclo 19 — De "compra por mí" a recojo y traslado

**Depende de:** Ciclo 16 (alta sobre el mapa), Ciclo 17b (métodos de pago), Ciclo 18 (cancelación)

> **ESTADO: IMPLEMENTADO** (fases 1–6 y 8). Decisiones D1–D4 cerradas (ver §7).
>
> Queda fuera, deliberadamente:
>
> - **Fase 7 — HECHA** (ver abajo). Lo que faltaba —cómo viaja una imagen cifrada— lo resolvió el
>   ciclo 41, y con él la foto volvió: opcional, por el chat, y marcada como prueba del encargo.
>   Texto original: foto del encargo dentro del chat (D3). Ciclo aparte: hay que resolver cómo viaja
>   una imagen cifrada por `order_messages`, y va junto con el fix de `/uploads` (hoy sin auth).
> - **`14_drop_columnas_compra.sql`** — diferido a propósito. Sus requisitos están en la cabecera
>   del propio script.
> - **Los `.png` de los diagramas** — los `.mmd` están actualizados; falta regenerar
>   `img/casos_de_uso.png`, `img/modelo_er.png` y el nuevo `img/flujo_mandado.png` (el
>   `flujo_financiamiento.mmd` pasó a llamarse `flujo_mandado.mmd`). No hay `mermaid-cli` en el
>   entorno.
>
> **Orden de despliegue obligatorio:** `12` → `13` → `15`, *después* el backend, *después* el build
> de la app. `15_rename_estados.sql` renombra `PURCHASING → PICKED_UP`; si el backend nuevo sale
> antes, el trigger inserta `PICKED_UP` como fila nueva en `dim_estados_pedido` y parte la serie
> histórica del DW en dos claves.

## Motivo

El modelo actual asume que el repartidor **compra el producto con su propio dinero**: el cliente
fija un presupuesto (máx. S/100), el repartidor adelanta la plata, fotografía el ticket y el cliente
le devuelve producto + tarifa. Eso funciona con comercios afiliados y con repartidores que tengan
liquidez — ninguna de las dos cosas existe todavía.

Modelo nuevo: **el repartidor solo recoge y traslada.** Encargos, recados, o compras que el cliente
ya pagó por su cuenta. **El cliente paga únicamente la tarifa del repartidor.** Nadie adelanta
dinero, no hay ticket que rendir, no hay presupuesto que negociar aparte del precio del servicio.

Efecto secundario importante: la negociación de tarifa del Ciclo 16 pasa de ser un accesorio a **ser
el producto**. El precio que el cliente propone ya no es "el extra sobre la compra": es el mandado.

---

## Bugs preexistentes que este ciclo destapa — ✅ corregidos

Los tres se verificaron en el repo y **no los introduce el cambio**; se arreglaron antes de empezar
el refactor porque este los agrava o los vuelve visibles. Al hacerlo apareció un cuarto, de
seguridad, en el mismo bloque que el primero.

**1. `offline.ts` escribe en una columna que no existe.** `backend/src/routes/offline.ts:54` hace
`UPDATE orders SET status='DELIVERED', delivered_at = now()`, pero `delivered_at` está en
**`deliveries`** (`00_oltp_base.sql:69`), no en `orders`. Esa rama del sync offline falla hoy con
`column "delivered_at" does not exist`: un repartidor que marca la entrega sin señal pierde el
evento al reconectar.

**2. Tres Edge Functions calculan el monto con el presupuesto.**

| Archivo | Línea |
|---|---|
| `supabase/functions/stripe-checkout/index.ts` | 46 |
| `supabase/functions/taypi-checkout/index.ts` | 67 |
| `supabase/functions/taypi-webhook/index.ts` | 94, 99 |

Las tres hacen `Number(order.estimated_budget) + Number(order.delivery_fee)`. **Matiz importante:**
con la columna en `NULL` esto *no* rompe — `Number(null)` es `0`, así que el total queda igual a la
tarifa por accidente. Rompe (`NaN`) recién cuando la columna se **borre**. Igual hay que corregirlas
en la fase 1: dejar un cálculo que funciona por coincidencia es exactamente el tipo de cosa que
explota tres ciclos después. Y no las cubre `tsc` — son Deno, no compilan con el monorepo.

**3. `orders.payment_status` existe en la base pero no en `backend/src/schema/`.** Lo verifiqué vía
MCP en una sesión anterior: la tabla real tiene `payment_status text DEFAULT 'pending'`. Ningún
script del esquema la crea, así que **la base y el esquema versionado están desincronizados**: un
`psql -f` sobre una base limpia produce una tabla sin esa columna, y `mapOrder` la lee. Falta un
script que la declare.

**4. IDOR en el sync offline** *(encontrado al arreglar el 1)*. En el mismo bloque `STATUS_CHANGE`,
el `UPDATE deliveries` filtraba por `driver_id`, pero los tres `UPDATE orders` que lo seguían **no
verificaban nada**: un repartidor autenticado podía enviar un evento offline con el `orderId` de
otro y mover ese pedido —incluso marcarlo como entregado—. Es el mismo patrón que ya se cerró en
`GET /orders/:id` (ciclo 14) y en las rooms del socket (ciclo 15).

### Qué se cambió

| Archivo | Cambio |
|---|---|
| `backend/src/routes/offline.ts` | `picked_up_at`/`delivered_at` pasan a `deliveries`, que es donde viven; se valida que el repartidor esté asignado antes de tocar el pedido; el `if/else` encadenado pasa a una tabla de mapeo con validación del valor recibido |
| `backend/src/config/deliveryStatus.ts` *(nuevo)* | `DELIVERY_TO_ORDER_STATUS` como fuente única. Estaba duplicado entre `PUT /orders/:id/delivery-status` y el sync offline, y este último ni siquiera validaba el estado entrante |
| `backend/src/routes/orders.ts` | Usa el mapeo compartido en vez de su copia local |
| `backend/src/schema/11_payment_status.sql` *(nuevo)* | Declara `orders.payment_status` para que una base creada desde cero sea igual a la real |
| Las 3 Edge Functions | `Number(order.delivery_fee)` a secas: el cobro ya no incluye el presupuesto |

---

## 1. Modelo de datos

### Qué pasa con cada columna

| Columna | Destino | Motivo |
|---|---|---|
| `orders.estimated_budget` | Obsoleta ahora, `DROP` después | Borrarla de golpe obliga a tocar 3 Edge Functions, `mapOrder` y los tipos del mobile en el mismo despliegue |
| `orders.actual_product_cost` | Obsoleta ahora, `DROP` después | Ídem |
| `orders.receipt_image_url` | Se conserva, queda dormida | Ver §4 |
| `orders.delivery_fee` | **Se conserva y asciende**: pasa a ser el precio total y la única obligación del cliente. `NOT NULL` con rango | Es el único monto del modelo |
| `orders.item_description` | Se conserva, cambia el significado: "qué comprar" → "qué recoger" | Solo copy |
| `orders.pickup_*` | Se conservan: "dirección de compra" → "punto de recojo" | Solo copy |
| `deliveries.picked_up_at` | Se conserva y **por fin es literal**: hoy se llena al llegar a la tienda, no al recoger | |

### Migración — `backend/src/schema/12_modelo_recojo.sql`

Aditiva y reversible: no borra columnas todavía.

```sql
BEGIN;

-- La tarifa pasa a ser el precio total del servicio.
UPDATE orders SET delivery_fee = 5.00 WHERE delivery_fee IS NULL OR delivery_fee <= 0;
ALTER TABLE orders ALTER COLUMN delivery_fee SET DEFAULT 5.00;
ALTER TABLE orders ALTER COLUMN delivery_fee SET NOT NULL;

-- NOT VALID + VALIDATE: si algún histórico quedó fuera de rango, falla en el
-- VALIDATE y no a mitad de la migración.
ALTER TABLE orders
  ADD CONSTRAINT orders_delivery_fee_range
  CHECK (delivery_fee >= 3.00) NOT VALID;
ALTER TABLE orders VALIDATE CONSTRAINT orders_delivery_fee_range;

-- Deuda declarada, no silenciosa.
COMMENT ON COLUMN orders.estimated_budget IS
  'OBSOLETA (ciclo 19). Presupuesto del modelo "compra por mí". NULL en pedidos nuevos.';
COMMENT ON COLUMN orders.actual_product_cost IS
  'OBSOLETA (ciclo 19). Costo real del producto en el modelo "compra por mí".';
COMMENT ON COLUMN orders.delivery_fee IS
  'Ciclo 19: precio TOTAL del mandado, lo único que paga el cliente. Negociable mientras esté en PENDING_ASSIGNMENT.';
COMMENT ON COLUMN orders.item_description IS
  'Ciclo 19: qué hay que recoger, no qué hay que comprar.';

COMMIT;
```

Y el script faltante del bug 3 — **`backend/src/schema/11_payment_status.sql`**, para que el
esquema versionado deje de mentir:

```sql
-- La columna ya existe en la base; esto sincroniza el esquema versionado.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status TEXT DEFAULT 'pending';
```

Limpieza diferida, **`14_drop_columnas_compra.sql`**, solo cuando
`SELECT count(*) FROM orders WHERE estimated_budget IS NOT NULL` sea 0 y las Edge Functions ya no
las lean:

```sql
BEGIN;
ALTER TABLE orders DROP COLUMN estimated_budget;
ALTER TABLE orders DROP COLUMN actual_product_cost;
COMMIT;
```

`order_audit.snapshot` es `JSONB`, así que los snapshots viejos conservan los campos aunque la
columna desaparezca. Ninguna vista cuelga de `orders` (todas las de `04_vistas_reportes.sql` salen
de `fact_pedidos`), así que el `DROP` no arrastra nada.

### Data warehouse — `backend/src/schema/13_dw_modelo_recojo.sql`

Cuatro problemas concretos:

1. `fact_pedidos.presupuesto_estimado` es `NOT NULL` y el trigger escribe
   `COALESCE(NEW.estimated_budget, 0)`. Sin migrar, **todos los pedidos nuevos entran con
   presupuesto 0** y las vistas reportan ceros como si fueran datos reales.
2. El trigger **recalcula los montos por su cuenta** con la fórmula vieja hardcodeada. Si solo se
   cambia el backend, `payments` y `fact_pedidos` discrepan en cada pedido.
3. `tiempo_compra_min` mantiene su cálculo, pero el nombre miente.
4. `tiene_foto_ticket` nunca se pobló: trigger y seed escriben el literal `false`.

Principio de diseño: **una sola fuente por número.** `fn_sincronizar_pedido` deja de derivar montos
financieros y solo copia la tarifa; `fn_sincronizar_pago` —que ya se dispara con cada INSERT/UPDATE
de `payments`— pasa a escribir `monto_total`, `comision_plataforma` y `ganancia_conductor` desde la
fila de pago. El orden actual ya lo permite: `POST /orders` inserta la orden (crea el hecho) y luego
el pago (lo completa).

```sql
BEGIN;

ALTER TABLE fact_pedidos ALTER COLUMN presupuesto_estimado DROP NOT NULL;

COMMENT ON COLUMN fact_pedidos.presupuesto_estimado IS 'OBSOLETA (ciclo 19). NULL en el modelo de recojo.';
COMMENT ON COLUMN fact_pedidos.costo_real_producto  IS 'OBSOLETA (ciclo 19). NULL en el modelo de recojo.';
COMMENT ON COLUMN fact_pedidos.tarifa_delivery      IS 'Ciclo 19: precio total del mandado; ingreso bruto de la operación.';
COMMENT ON COLUMN fact_pedidos.monto_total          IS 'Ciclo 19: igual a tarifa_delivery. Se copia desde payments.total_amount.';
COMMENT ON COLUMN fact_pedidos.tiempo_compra_min    IS 'Ciclo 19: minutos de asignación a RECOJO del encargo.';

UPDATE dim_estados_pedido
   SET nombre_estado = 'Recogido',
       descripcion   = 'El repartidor recogió el encargo en el punto de origen'
 WHERE codigo_estado = 'PURCHASING';

COMMIT;
```

Más el reemplazo de las dos funciones: en `fn_sincronizar_pedido`, `presupuesto_estimado` y
`costo_real_producto` pasan a escribir `NEW.estimated_budget`/`NEW.actual_product_cost` tal cual (sin
`COALESCE`, para que queden `NULL`), `monto_total` toma `COALESCE(NEW.delivery_fee, 0)`,
`comision_plataforma` y `ganancia_conductor` pasan a `NULL` (los escribe el otro trigger), y
`tiene_foto_ticket` pasa a `NEW.receipt_image_url IS NOT NULL`. En el `ON CONFLICT DO UPDATE` hay que
**sacar** `comision_plataforma` y `ganancia_conductor` de la lista —hoy los pisa con valores
recalculados— y agregar `tarifa_delivery`.

Vistas: no rompen, pero `v_resumen_diario.total_presupuesto` y `total_costo_real` quedan en `NULL`
para los pedidos nuevos. Conviene agregar `SUM(tarifa_delivery) AS total_tarifas`.
`v_flujo_financiero.ingresos_brutos = SUM(monto_total)` pasa a ser la suma de tarifas sin tocar nada.

Corregir también el seed: `05_migracion_datos.sql:53` (`'PURCHASING','Comprando'…`) y la orden demo
de `00_oltp_base.sql:103-104` (presupuesto 45 / costo real 38.50).

---

## 2. Montos y comisión

Hoy (`orders.ts:182-184` y `:401-403`):

```
total_amount        = estimatedBudget + deliveryFee
platform_commission = (estimatedBudget + deliveryFee) * 0.15
driver_earnings     = deliveryFee
```

Nótese que **no cuadra**: `comisión + ganancia ≠ total`. El reembolso del producto al repartidor
nunca se modeló. La fórmula está duplicada en cuatro sitios (`orders.ts` ×2, `03_triggers.sql`,
`05_migracion_datos.sql`).

Con solo tarifa hay tres opciones coherentes. **Es decisión de negocio (D1).**

| | **A — comisión descontada** | **B — comisión encima** | **C — comisión 0** |
|---|---|---|---|
| Fórmula | `total = fee`<br>`comisión = fee·r`<br>`repartidor = fee·(1−r)` | `repartidor = fee`<br>`comisión = fee·r`<br>`total = fee·(1+r)` | `total = fee`<br>`comisión = 0`<br>`repartidor = fee` |
| Ve el cliente | La tarifa que movió con el stepper | Tarifa + cargo de servicio (hay que desglosarlo o el stepper miente) | La tarifa |
| Cobra el repartidor | `fee`, y **debe** `fee·r` a la plataforma | `fee` limpio | `fee` |
| Con `r=15%`, `fee=S/5` | Repartidor S/4.25 | Cliente S/5.75 | Repartidor S/5 |
| Cobrabilidad hoy | Mala: cuenta por cobrar al repartidor | Mala: y el cliente paga más | Trivial |

**Recomendación: C ahora, con la fórmula de A parametrizada.** Con TAYPI en standby y
`gatewayForMethod()` devolviendo `null` para Yape/Plin/Efectivo, el cobro es 100% externo: la
plataforma **no puede retener nada**. Hoy ya pasa de facto — se escribe una comisión que nadie cobra.
Registrar 0 y decirlo es más honesto que anotar una deuda inexistente.

```ts
// backend/src/config/pricing.ts (nuevo) — fuente única
export const PLATFORM_COMMISSION_RATE = Number(process.env.PLATFORM_COMMISSION_RATE ?? 0)
export const MIN_FEE = Number(process.env.MIN_FEE ?? 3)
// Sin tope: el cliente puede ofrecer más por un encargo urgente o pesado.

export function priceOrder(deliveryFee: number) {
  const commission = Math.round(deliveryFee * PLATFORM_COMMISSION_RATE * 100) / 100
  return { totalAmount: deliveryFee, platformCommission: commission, driverEarnings: deliveryFee - commission }
}
```

Consumido por `POST /orders` y `PUT /orders/:id/fee`. Activar la comisión luego es una variable de
entorno, sin tocar SQL ni UI.

**Rango de tarifa (D2).** Hoy `MIN_FEE = 1`, `MAX_FEE = 50`, `DEFAULT_FEE = 5` en
`errandDraftStore.ts:29-32`, y el backend valida `.min(1).max(50)` **hardcodeado** en
`orders.ts:386`. Cuando la tarifa era el extra sobre un producto, S/1 tenía sentido; como precio
total de un servicio de mensajería no lo tiene. Propuesta: **MIN 3 / DEFAULT 5 / MAX 30**, y que el
backend lea de `pricing.ts` en vez del literal — hoy el rango está duplicado y desincronizarlos
produce el mismo tipo de bug de contrato que ya documentó el ciclo 18.

---

## 3. Estados: qué se hace con `PURCHASING` / `ARRIVED_TO_STORE`

27 referencias en código, 8 más en documentación. **No hay `CHECK` que migrar**: `orders.status` es
`VARCHAR(30)` y `deliveries.status` `VARCHAR(20)`, ambos sin restricción (verificado en
`00_oltp_base.sql:29,64`). El costo real está en dos sitios que no aparecen en un grep:

1. **`dim_estados_pedido.codigo_estado` es `UNIQUE`** y `fn_sincronizar_pedido` inserta cualquier
   código desconocido con `categoria='DESCONOCIDO'`. Renombrar sin actualizar la dimensión **parte la
   serie histórica en dos filas** y ensucia `v_resumen_diario`, que agrupa por categoría.
2. **Pedidos en vuelo**: el `UPDATE` de estados tendría que ser atómico con el despliegue de backend
   **y** de la app. Un cliente viejo con `STATUS_ORDER['PICKED_UP'] === undefined` deja la barra de
   progreso congelada — el mismo bug que ya documentó `plan/07-websocket-tracking.md`.

**Colapsar el estado no.** El evento "ya tengo el encargo" sigue existiendo y es lo que marca
`deliveries.picked_up_at`, que alimenta el DW y el `DeliveryStepIndicator` de cuatro pasos.

**Renombrar sí en el fondo, pero no en esta tanda.** No cambia una sola pantalla para el usuario: es
deuda de nomenclatura, y es el único punto del ciclo que exige coordinar migración de datos con dos
artefactos desplegados. Va como **fase 6 aislada y opcional**.

Mientras tanto: se conservan los códigos, **cambian todas las etiquetas visibles**, y el desfase se
documenta en la definición del tipo (`mobile/src/types/index.ts`) y en `AGENTS.md`:

> `PURCHASING` = el repartidor recogió el encargo. El nombre viene del modelo anterior; se conserva
> para no partir la serie del DW.

**Contraargumento a pesar (D4):** `informe.tex` y `modelo_er.mmd` documentan los estados
literalmente. Si el informe se evalúa por coherencia entre modelo documentado e implementado, tener
`PURCHASING` significando "recogido" es una inconsistencia visible. Si eso pesa más que el riesgo de
despliegue, hacer el rename completo en la fase 6.

---

## 4. El ticket

**El concepto desaparece**: no hay compra, no hay dinero adelantado, no hay costo que rendir.
`actual_product_cost` sale del payload de `POST /orders/:id/receipt` y de `RECEIPT_UPLOAD` en
`offline.ts`.

**La foto podría sobrevivir** como prueba de recojo: el pipeline ya existe entero (multer con límite
de 5 MB y filtro MIME, estático en `/uploads`, evento offline, componente con permisos de cámara), y
en mensajería la disputa típica pasa de "¿cuánto costó?" a "¿entregaste lo que recogiste, entero?".

Pero **`/uploads` se servía sin autenticación** (`express.static` sin `requireAuth`). Un ticket de
bodega no dice mucho; la foto del paquete de alguien, con URL adivinable, sí. Convertirla en prueba
de recojo **subía la sensibilidad del dato sin subir la protección**.

> **Resuelto en el ciclo 28**: ya no hay URL pública. La foto se pide por
> `GET /orders/:id/receipt`, con sesión y comprobando que sea el cliente dueño o el repartidor
> asignado, y el nombre del archivo son 16 bytes aleatorios. Esto deja de bloquear la fase 7. Además hoy es bloqueante en la UI (`needsPhoto`), y un repartidor con las manos
ocupadas no debería quedar frenado por una cámara.

**Decisión (D3): en dos tiempos.** Fase 1, la foto sale del flujo obligatorio —`ReceiptCapture` deja
de renderizarse, endpoint y columna quedan dormidos—. Fase 7 opcional: se reintroduce como *"Foto del
encargo (opcional)"* renombrada a `PickupProofCapture`, **junto con** el fix de `/uploads` (servirlo
tras `requireAuth` + la misma regla de ownership que ya aplica `GET /orders/:id/contact`). No
introducir la prueba de recojo sin el fix de auth.

---

## 5. Interfaz

### Alta del pedido

**`errandDraftStore.ts`** — fuera `budget` y `setBudget`; `MIN_FEE`/`DEFAULT_FEE`/`MAX_FEE` según D2.

**`ErrandDetailsSheet.tsx`** — el archivo con más cambios. Fuera `MAX_BUDGET`, `budgetNum`,
`hasBudget`, las dos validaciones de presupuesto, el campo de presupuesto con su hint, el bloque
"Total a autorizar" y `estimatedBudget` de la llamada a `createOrder`.

| Antes | Después |
|---|---|
| `¿Qué necesitas comprar?` | `¿Qué hay que recoger?` |
| `Ej: 1 kg de arroz, 2 latas de leche...` | `Ej: sobre con documentos, encargo de la tienda, medicinas ya pagadas` |
| `Describe el producto que necesitas` | `Describe el encargo que hay que recoger` |
| `Falta la dirección de compra` | `Falta el punto de recojo` |
| `Tarifa de envío (S/)` | `¿Cuánto pagas por el mandado?` |
| — | `Total a pagar: {fee}` siempre visible (donde estaba "Total a autorizar") |

**`HomeScreen.tsx` (cliente)** — `STEP_COPY`:

| Clave | Antes | Después |
|---|---|---|
| `pickup.title` | `¿Dónde compramos?` | `¿Dónde recogemos?` |
| `pickup.subtitle` | `Mueve el mapa para poner el punto en la tienda` | `Mueve el mapa hasta el punto de recojo` |
| `pickup.cta` | `Confirmar punto de compra` | `Confirmar punto de recojo` |
| `pickup.icon` | `storefront-outline` | `cube-outline` |
| `details.subtitle` | `Cuéntanos qué comprar y cuánto gastar` | `Cuéntanos qué recoger y cuánto pagas` |

### Seguimiento del cliente — `TrackingScreen.tsx`

- `infoCard`: la fila "Presupuesto" pasa a **"Tarifa del repartidor"** con `order.deliveryFee`; se
  elimina el bloque "Costo real".
- Leyenda del mapa: `Compra` → **`Recojo`**.
- `feeCard`: `Tarifa de envío` → **`Precio del mandado`**.
- Modal de cancelación: *"El pago se reembolsará"* **es falso desde el ciclo 18** (no hay pasarela
  activa, no hay nada que devolver) → *"No se te cobrará nada. Esta acción no se puede deshacer."*
- `STATUS_ORDER`/`STEP_LABELS` no se tocan: el cliente ya ve `PURCHASING` colapsado en "Asignado".

### Listado e historial

`MyErrandsScreen.tsx`: `styles.amount` y la fila "Presupuesto" pasan a `item.deliveryFee` →
**"Tarifa"**. `ProfileScreen.tsx` (cliente): `historyAmount` a `order.deliveryFee`.

### Repartidor

**`OrderCard.tsx`** (lo primero que ve de un pedido nuevo): badge `Compra en tienda` +
`storefront-outline` → **`Recojo y entrega`** + `cube-outline`; `Pago estimado` → **`Ganas`** (el
valor ya es `deliveryFee`, correcto bajo la opción C).

**`ActiveDeliveryScreen.tsx`**:
- `NEXT_ACTIONS`: `Llegué a la tienda` → **`Llegué al punto de recojo`**; `Producto comprado, en
  camino` → **`Encargo recogido, en camino`**; `Producto entregado` → **`Encargo entregado`**.
- `receiptCard` es el cambio más importante de este lado: hoy muestra
  `formatCurrency(actualProductCost || estimatedBudget)` bajo "Ticket de compra" —el costo del
  producto—. Pasa a **"A cobrar al entregar"** con `order.deliveryFee`. La fila de método de pago se
  mantiene: es lo que le dice cómo cobrar.
- Fuera `ReceiptCapture`, `needsPhoto` y `handleReceiptCaptured`.
- `headingToStore` → `headingToPickup`; label `Compra` del `addressCard` → **`Recojo`**.

**`DeliveryStepIndicator.tsx`**: `En tienda` → `Recogido`, icono `storefront-outline` →
`cube-outline`. **`OrderStatusBadge.tsx`**: `PURCHASING: 'Comprando'` → `'Recogido'`.

### Ganancias — `EarningsScreen.tsx`

El `infoCard` dice *"El pago se realiza a través de Stripe Connect"*: **falso hoy**. Reescribir a
*"Cobras la tarifa directamente al cliente cuando entregas."* `GET /orders/driver/earnings` devuelve
`driver_earnings`, que bajo la opción C es la tarifa completa: sin cambios de código.

`mobile/src/components/EarningsSummary.tsx` es **código muerto** (cero imports): borrarlo o cablearlo
acá, que ya calcula `totalEarnings` y `deliveryCount`.

### Backend

| Archivo:línea | Cambio |
|---|---|
| `orders.ts:154` | `estimatedBudget` pasa a `.optional()` **e ignorado** (que un cliente viejo no reciba 400) |
| `orders.ts:155` | `deliveryFee` pasa a requerido con rango de `pricing.ts` |
| `orders.ts:164-171` | El `INSERT` deja de escribir `estimated_budget` |
| `orders.ts:179-185`, `:398-404` | `payments` con `priceOrder(deliveryFee)` |
| `orders.ts:195` | Push: `— S/. {budget}` → `— Tarifa S/ {fee}` |
| `orders.ts:270` | `El conductor llegó a la tienda` → `El repartidor llegó al punto de recojo` |
| `orders.ts:442-487` | `POST /orders/:id/receipt` sin `actualProductCost` |
| `orders.ts:502-503` | `mapOrder`: `Number(null)` da **0**, no `undefined` → devolver `null` explícito |
| `offline.ts:44-68` | `RECEIPT_UPLOAD` sin `actual_product_cost`, **y el fix del bug 1** (dos sentencias: `orders.status` y `deliveries.delivered_at`) |
| `types/db.ts:30-32` | `estimated_budget` y `actual_product_cost` marcados `@deprecated` |
| Las 3 Edge Functions | `Number(order.delivery_fee)` a secas |

---

## 6. Fases

| Fase | Alcance | Verificación |
|---|---|---|
| **0** | Cerrar D1–D4 | Valores escritos acá antes de tocar código |
| **1** | Backend + las 3 Edge Functions + fix de `delivered_at` | `tsc` limpio. `POST /orders` sin `estimatedBudget` → 201, y `comisión + ganancia = total = delivery_fee`. Un pedido con TARJETA abre Stripe con monto = tarifa |
| **2** | `11_payment_status.sql` (ya aplicado) + `12_modelo_recojo.sql` | `\d orders` muestra `delivery_fee NOT NULL` y el `CHECK` válido. Un pedido nuevo deja `estimated_budget` en `NULL` |
| **3** | Mobile — alta (`types`, `orderService`, `orderStore`, `errandDraftStore`, `ErrandDetailsSheet`, `HomeScreen`) | `tsc` limpio. Flujo `pickup → delivery → details` sin campo de presupuesto; el total mostrado es la tarifa |
| **4** | Mobile — seguimiento, repartidor, ganancias | Recorrido con dos dispositivos: crear → aceptar → recoger → en camino → entregar → confirmar. **Ningún texto dice "comprar", "tienda", "presupuesto" ni "producto"** |
| **5** | DW (`13_dw_modelo_recojo.sql` + las dos funciones) | `fact_pedidos`: `presupuesto_estimado IS NULL`, `tarifa_delivery = monto_total = delivery_fee`, `comisión + ganancia = monto_total`. `v_flujo_financiero` cuadra con `SUM(delivery_fee)` |
| **6** *(opcional)* | Rename de estados | `grep -rn "PURCHASING\|ARRIVED_TO_STORE"` sin resultados. La dimensión no muestra `DESCONOCIDO` ni códigos duplicados |
| **7** *(opcional)* | Prueba de recojo + `/uploads` autenticado | Un tercero con la URL recibe 403; dueño y repartidor asignado la ven |
| **8** | Documentación | `_index.md`, `AGENTS.md`, `informe.tex`, los tres `.mmd` |

Las fases 1–2 y 3–4 pueden solaparse: el backend acepta `estimatedBudget` opcional durante la
transición, así que una app vieja sigue funcionando contra un backend nuevo. Las fases 5 y 6 son
independientes entre sí.

---

## 7. Decisiones tomadas

| # | Decisión | Resuelto |
|---|---|---|
| **D1** | Comisión | **Fuera de la app.** Se acuerda y se cobra por otro canal. `PLATFORM_COMMISSION_RATE = 0`, con la fórmula parametrizada para el día que se cobre dentro |
| **D2** | Rango de tarifa | **Mínimo S/3, sin tope duro.** El cliente puede subir cuanto quiera, nunca bajar de 3 |
| **D3** | Foto del encargo | **Sí, pero dentro del chat**, no como endpoint aparte. Ver nota abajo |
| **D4** | Rename de estados | **Sí.** Se hace, y se documenta la migración de `dim_estados_pedido` |

### D2 — mínimo sin tope

El tope de S/50 existía porque la tarifa era un accesorio; como precio del servicio, poner un techo
solo impide que alguien pague más por un encargo urgente o pesado. Queda **`MIN_FEE = 3`** y
`DEFAULT_FEE = 5`; `MAX_FEE` desaparece del backend y en el stepper solo limita el botón de bajar.

Consecuencia para la migración: el `CHECK` de `12_modelo_recojo.sql` pierde el límite superior y
queda `CHECK (delivery_fee >= 3.00)`.

### D3 — la foto va por el chat

> **CERRADA en el ciclo 41.** El "trabajo que el plan original no tenía" —decidir cómo viaja una
> imagen cifrada— se resolvió con el patrón de Signal: clave de un solo uso por archivo, blob cifrado
> en `order_attachments`, y la clave dentro del mensaje cifrado. La foto vuelve como
> `usePickupProof`: **opcional**, se toma con la cámara (no de la galería — es prueba de que el
> encargo está delante ahora), y llega al chat con la etiqueta "Foto del encargo". El servidor no
> sabe cuál de las fotos es la prueba: esa marca viaja dentro del sobre.

Cambia el diseño de §4: en vez de reactivar `POST /orders/:id/receipt`, la foto se envía como
mensaje. Ventajas: queda en la conversación, con autor y hora, y **hereda el cifrado de punta a
punta** del ciclo 15. (El agujero de `/uploads` se cerró en el ciclo 28, así que ya no es el motivo
para elegir el chat; el cifrado y el rastro en la conversación sí lo siguen siendo.)

Implica trabajo que el plan original no tenía: `order_messages` guarda `ciphertext` de texto, así
que hay que decidir cómo viaja una imagen cifrada (cifrar el binario y subirlo a Storage guardando
solo la referencia, o un tipo de mensaje nuevo). **Va en un ciclo aparte**, no en éste — acá la foto
simplemente sale del flujo obligatorio y `ReceiptCapture` deja de renderizarse.

### D4 — rename de estados

Se ejecuta la fase 6. Los dos puntos que hay que respetar sí o sí:

- **`dim_estados_pedido` se renombra en su sitio** (`UPDATE`, no `DELETE` + `INSERT`): conserva
  `estado_key` y con él toda la serie histórica de `fact_pedidos`. Un `INSERT` nuevo partiría la
  serie en dos filas y ensuciaría `v_resumen_diario`, que agrupa por categoría.
- **El `UPDATE` de datos y el despliegue de la app tienen que ir juntos.** Un cliente viejo con
  `STATUS_ORDER['PICKED_UP'] === undefined` deja la barra de progreso congelada — el mismo bug que
  documentó `plan/07-websocket-tracking.md`. Como la app se distribuye por dev-client, conviene
  hacerlo antes de repartir el build.

Nomenclatura: `PURCHASING → PICKED_UP` y `ARRIVED_TO_STORE → ARRIVED_TO_PICKUP`. Ambas columnas
tienen holgura (`VARCHAR(30)` y `VARCHAR(20)`) y **no hay `CHECK` que migrar**.

## Riesgos

- **Las Edge Functions son el fallo más probable**: no las cubre el `tsc` del monorepo (son Deno).
  Van en la fase 1, no después.
- **El rango de tarifa está duplicado** entre `errandDraftStore.ts` y un literal en `orders.ts:386`.
  Unificar en `pricing.ts` o se desincronizan.
- **El DW se desincroniza en silencio** si la fase 5 se posterga tras la 1: la fórmula vieja sobre
  `estimated_budget = NULL` da `COALESCE(...,0)` → todo a cero, sin error.
- **RLS**: nada de esto necesita políticas. Todo el acceso sigue pasando por el pool `pg` del backend
  y las Edge Functions usan la service role key. **No agregar políticas.**
- **`informe.tex`**: la sección 5 completa (*Estrategia de Financiamiento de Compras para
  Repartidores* — tarjetas de débito dinámicas, "Vacío de Liquidez", captura parcial anti-fraude)
  **describe un problema que este modelo elimina de raíz**. También quedan desactualizados RF-02,
  RF-08, la sección de Modelo de Datos, y los diagramas `modelo_er.mmd`, `casos_de_uso.mmd` (`UC6:
  Registrar Compra y Subir Recibo`) y `flujo_financiamiento.mmd` entero. Es una reescritura
  sustancial, no un retoque.
