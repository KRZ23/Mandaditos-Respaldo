# Ciclo 63 — Pedido rápido: despacho inmediato para comercios sin cocina

## Contexto

En Courier el pedido nace en `PREPARING` y **solo sale a la flota cuando el comercio lo marca
listo** (`marcarListo` pone `orders.status = 'PENDING_ASSIGNMENT'`). El cliente espera dos tramos
en serie: primero la preparación, y recién después empieza la búsqueda de repartidor.

Para un restaurante eso es correcto: la comida se enfría en la moto y publicar antes sería mandar
a alguien a esperar parado en el local.

Para una farmacia, una licorería o una bodega no hay nada que preparar. Se baja el producto de la
estantería y se embolsa. El tramo de "preparación" es una ficción, y encima de esa ficción se le
suma al cliente el tiempo completo de encontrar repartidor. Es el cuello de botella: dos esperas
en serie donde debería haber una.

El esquema ya anticipaba esto. `39_courier_pedidos.sql` dice, sobre `ready_at`:

> Es lo que habilita la v2 (publicar a la flota antes de que esté listo): sin medirlo primero,
> adelantar el despacho sería inventarse los tiempos.

Los datos ya se miden. Falta usarlos.

## Alcance

| Componente | Qué se hace |
|---|---|
| Esquema | Columna `immediate_dispatch` en `merchants`, sembrada según `kind` |
| Backend — checkout | El pedido de un comercio con despacho inmediato nace publicado |
| Backend — `marcarListo` | Tolera que el pedido ya esté publicado; deja de ser quien publica |
| Backend — panel admin/comercio | Exponer y editar el interruptor |
| Mobile — cliente | El checkout y el seguimiento dicen qué va a pasar en cada caso |
| Mobile — repartidor | La tarjeta avisa si el pedido todavía se está preparando |

## 1. Esquema — `64_despacho_inmediato.sql`

```sql
ALTER TABLE merchants
  ADD COLUMN IF NOT EXISTS immediate_dispatch BOOLEAN NOT NULL DEFAULT false;

-- Siembra por rubro: lo que NO tiene cocina despacha de inmediato. Es un punto
-- de partida, no una regla: cada comercio puede corregirlo. Una farmacia que
-- prepara fórmulas magistrales necesita su tiempo, y una sanguchería puede no
-- necesitarlo.
UPDATE merchants SET immediate_dispatch = true WHERE kind <> 'RESTAURANTE';

COMMENT ON COLUMN merchants.immediate_dispatch IS
  'Ciclo 63. El pedido sale a la flota al confirmarse, sin esperar a que el comercio lo marque listo. Para rubros sin preparación real.';
```

**Por qué una columna y no derivarlo de `kind`.** El rubro es un proxy, no el dato. La variable
real es "¿este comercio necesita tiempo antes de entregar?", y hay excepciones en los dos
sentidos. Derivarlo en cada consulta dejaría sin salida a quien no encaje en su rubro.

## 2. Backend — checkout publica de una vez

En `merchantOrders.ts`, el `INSERT INTO orders` fija hoy `'PREPARING'`. Pasa a depender del
comercio:

| `immediate_dispatch` | `orders.status` | `published_at` | `merchant_orders.status` |
|---|---|---|---|
| `false` (restaurante) | `PREPARING` | `now()` | `PREPARING` |
| `true` (pedido rápido) | `PENDING_ASSIGNMENT` | `now()` | `PREPARING` |

**`merchant_orders` sigue naciendo en `PREPARING` en los dos casos.** El comercio tiene que
confirmar que tiene el producto y embolsarlo; lo que cambia es que ahora eso ocurre *mientras* se
busca repartidor, no antes.

`prep_minutes` se mantiene con el valor del comercio: el `CHECK (prep_minutes > 0)` lo exige, y
sigue siendo la promesa contra la que se mide `ready_at`. Para estos comercios será un número
chico, y esa es justamente la medición que el esquema pedía conservar.

## 3. Backend — `marcarListo` deja de ser quien publica

Hoy hace:

```sql
UPDATE orders SET status = 'PENDING_ASSIGNMENT', published_at = now(), announced_at = NULL
 WHERE id = $1 AND status = 'PREPARING'
```

y lanza `CheckoutRechazado` si no actualizó ninguna fila. Con el pedido ya publicado, esa
condición no se cumple y **el comercio no podría marcar listo su propio pedido**.

Pasa a tolerar los dos estados: publica si estaba en `PREPARING`, y si ya estaba en
`PENDING_ASSIGNMENT` solo registra `ready_at` y el código de recojo. El error se reserva para los
estados que de verdad no admiten la marca.

## 4. El código de recojo

Se sigue generando en `marcarListo`, sin cambios. Un repartidor que llega antes de que el comercio
marque listo **no puede llevarse nada**, y eso es correcto: el producto todavía no está embolsado.
Lo que se gana es que ese repartidor ya está en la puerta cuando lo esté, en vez de recién empezar
a buscarse.

La app del repartidor tiene que decirlo, o parecerá un fallo. Ver §6.

## 5. Mobile — cliente

- **Checkout**: la nota al pie explica qué va a pasar. Con despacho inmediato, "buscamos
  repartidor apenas confirmes"; con preparación, lo de hoy.
- **Seguimiento**: el paso "En preparación" no aplica a un pedido rápido — nace en "Buscando
  repartidor". `TIMELINE` en `CourierTrackingScreen` se arma según el pedido en vez de ser una
  constante.

## 6. Mobile — repartidor

La tarjeta ya distingue Courier de Mandado (ciclo anterior). Se agrega el estado del comercio:
cuando el pedido está publicado pero `merchant_orders.status = 'PREPARING'`, la etiqueta dice
**"Preparándose"**. Sin eso, el repartidor llega, pide el código y no hay — y lo lee como un
error de la app.

Requiere que `GET /orders/available` devuelva el estado del tramo del comercio, hoy ausente.

## 7. Decisions

| Decisión | Elección | Razón |
|---|---|---|
| ¿Cómo se decide? | Columna por comercio, sembrada por rubro | El rubro es un proxy; hay excepciones en ambos sentidos |
| ¿`merchant_orders` nace en READY? | No, en `PREPARING` | El comercio confirma stock y embolsa igual; lo que cambia es cuándo |
| ¿Código de recojo al confirmar? | No, sigue en `marcarListo` | El plano solo se devuelve una vez; adelantarlo obliga a exponerlo en otra vista |
| ¿`prep_minutes` en 0? | No, se conserva | Lo prohíbe el CHECK, y es la promesa contra la que se mide la puntualidad |
| ¿Se avisa al repartidor? | Sí, etiqueta "Preparándose" | Llegar y no tener código se lee como fallo de la app |
| ¿Se toca el flujo del restaurante? | No | Publicar comida antes de que esté lista es el problema que este diseño evita |

## 8. Testing

- **Backend**: checkout en comercio con `immediate_dispatch` → `orders.status =
  'PENDING_ASSIGNMENT'` y aparece en `/orders/available` sin que nadie marque listo. Checkout en
  restaurante → `PREPARING` y ausente de la bolsa.
- **`marcarListo`**: sobre un pedido ya publicado → `ok`, con `ready_at` y código, sin romper el
  estado. Sobre uno en `PREPARING` → publica, como hoy.
- **E2E**: pedido en farmacia → repartidor lo ve de inmediato → oferta → cliente acepta → comercio
  marca listo → repartidor verifica el código y recoge.
- **Edge cases**: repartidor que acepta antes de que esté listo y pide el código → rechazo
  explicable, no un 500. Comercio que marca listo cuando el pedido ya tiene repartidor asignado.
