# Ciclo 27 — Ofertas: el cliente elige repartidor, el repartidor propone precio

**Depende de:** Ciclo 16 (UNIQUE en `deliveries`), Ciclo 20 (espera en el mapa), Ciclo 23 (detalles
de la solicitud), Ciclo 24 (hojas propias en vez de `Alert` del sistema)

> **ESTADO: IMPLEMENTADO** (fases 1–5). D1, D2 y D3 resueltas con las recomendaciones de §8.
>
> Migraciones 24 y 25 aplicadas. Verificado end-to-end con el servidor levantado y con
> `BEGIN`/`ROLLBACK` sobre la base real; los datos de prueba se borraron.
>
> Dos cosas salieron distintas de lo planeado y están explicadas abajo: la aceptación va en
> **transacción con advisory lock**, no en un solo CTE (§4), y no se añadió el índice único de
> "una entrega activa por repartidor" (§1).

---

## 1. Qué hace hoy Mandaditos cuando dos repartidores aceptan a la vez

Gana el primero, y no hay empate posible. `POST /orders/:id/accept` (`orders.ts:333`) es **una sola
sentencia**, que en Postgres es una transacción:

```sql
WITH tomado AS (
  UPDATE orders SET status = 'ASSIGNED'
   WHERE id = $1 AND status = 'PENDING_ASSIGNMENT'
  RETURNING id, client_id
), asignada AS (
  INSERT INTO deliveries (order_id, driver_id)
  SELECT id, $2 FROM tomado
  RETURNING id, order_id
)
SELECT t.client_id, a.id AS delivery_id FROM tomado t JOIN asignada a ON a.order_id = t.id
```

El estado se comprueba **dentro** del `UPDATE`, no antes. El segundo repartidor no actualiza ninguna
fila, el `INSERT` no llega a correr y la ruta devuelve **409 `Order already taken`**. Debajo hay una
segunda red: `deliveries_order_id_unico UNIQUE (order_id)` (`16_deliveries_unicas.sql`), por si
alguna vez aparece otro camino que inserte una entrega.

Del lado de la app, `AcceptResult` distingue `taken` de `error` y el segundo repartidor lee "Otro
repartidor aceptó este mandado antes que tú". Además, el que gana dispara `order:taken` a la room
`drivers`, así que la tarjeta desaparece de la lista de los demás sin esperar al próximo refresco.

**Conclusión: la carrera está resuelta y bien resuelta.** Lo que no existe es competencia: el precio
lo fija el cliente, el repartidor solo dice sí o no, y quien llega primero se lo lleva aunque esté
más lejos o cobre lo mismo que otro que estaba a la vuelta de la esquina.

### Lo que cambia este ciclo

Aceptar deja de asignar. Pasa a ser **ofertar**, y asignar es una decisión del cliente.

La carrera entre repartidores **desaparece**: dos ofertas conviven sin conflicto, que es justo el
punto. Lo que aparece son tres carreras nuevas, y las tres hay que resolverlas:

| Carrera nueva | Cómo se resuelve |
|---|---|
| El cliente toca "Elegir" en dos ofertas casi a la vez (doble toque, dos dispositivos) | El mismo `UPDATE ... WHERE status = 'PENDING_ASSIGNMENT'` de hoy. El segundo no encuentra fila y devuelve 409 |
| Al repartidor lo eligen dos clientes distintos a la vez | Hoy es imposible: aceptar te deja asignado en el acto. Con ofertas puede tener varias vivas. El `CTE` de aceptación comprueba que **no tenga entrega activa**, y al ganar una se le retiran las demás |
| El repartidor ofertó y cerró la app | TTL en la oferta + barrido que la expira, y al salir de línea sus ofertas vivas se retiran |

> **Lo que no se pudo poner:** un índice único parcial "una entrega activa por repartidor" sería la
> red debajo de la segunda carrera, como `deliveries_order_id_unico` lo es de la primera. No entra:
> `deliveries.status` **no es fiable** —medido en la base, hay una entrega en `ASSIGNED` cuyo pedido
> está en `COMPLETED_CONFIRMED`— y el repartidor de demostración tiene tres entregas activas, así
> que el índice fallaría al crearse. La comprobación vive solo en la aplicación, dentro de la
> transacción y bajo el lock. Cuando `deliveries.status` sea confiable, este índice es lo primero
> que hay que añadir.

Medido en la base hoy: 3 repartidores, 3 clientes, 8 pedidos, 4 entregas, ninguno en línea, y 0.6 s
de promedio entre crear y asignar. Ese 0.6 s es de datos de prueba, no de uso real — **no sirve como
línea base**, y conviene volver a medirlo antes y después del cambio, porque este ciclo introduce a
propósito una espera que hoy no existe: la que el cliente tarda en mirar su teléfono y decidir.

---

## 2. Cómo lo hace inDrive (y qué copiamos)

Tres pantallas, en este orden:

1. **El pasajero publica su precio.** Ya lo tenemos: el stepper de la tarifa.
2. **El conductor ve el viaje con el precio del pasajero y dos salidas:** aceptar ese precio, o
   proponer el suyo. Su tarjeta pasa a "esperando respuesta" con un cronómetro.
3. **El pasajero recibe una lista de ofertas** —foto, nombre, valoración, precio, ETA, distancia— y
   elige. El resto se entera de que ya no van.

Lo que **no** copiamos:

- **La valoración con estrellas.** `users` no tiene rating, y no lo vamos a inventar en este ciclo.
  En su lugar va **mandados completados**, que sale de contar `deliveries` y es un dato real.
- **La foto del repartidor.** Tampoco existe en el esquema. Va el icono de siempre.
- **El regateo de ida y vuelta** (el pasajero contra-ofertando a la contra-oferta). Una vuelta de
  negociación es suficiente para empezar; dos convierten la espera en una conversación.

---

## 3. Base de datos — `24_ofertas.sql`

```sql
CREATE TABLE order_bids (
    id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id       UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    driver_id      UUID NOT NULL REFERENCES users(id),
    amount         DECIMAL(10,2) NOT NULL,
    -- Tarifa publicada en el momento de ofertar. El cliente puede subirla
    -- mientras espera, así que compararse contra `orders.delivery_fee` a
    -- posteriori diría que hubo contraoferta donde no la hubo.
    published_fee  DECIMAL(10,2) NOT NULL,
    status         VARCHAR(12) NOT NULL DEFAULT 'PENDING'
                     CHECK (status IN ('PENDING','ACCEPTED','REJECTED','WITHDRAWN','EXPIRED')),
    created_at     TIMESTAMP NOT NULL DEFAULT now(),
    expires_at     TIMESTAMP NOT NULL
);

-- Una oferta viva por repartidor y pedido. Re-ofertar retira la anterior.
CREATE UNIQUE INDEX order_bids_una_viva
    ON order_bids (order_id, driver_id) WHERE status = 'PENDING';

CREATE INDEX order_bids_pedido ON order_bids (order_id) WHERE status = 'PENDING';
```

Tres cosas que no son obvias:

- **`ON DELETE CASCADE` es obligatorio, no una comodidad.** El ciclo 18 **borra** el pedido al
  cancelarlo. Sin la cascada, cancelar un mandado con ofertas falla por clave foránea, y el cliente
  se queda sin poder cancelar exactamente cuando más gente le está ofertando.
- **Re-ofertar inserta una fila nueva** y marca la anterior `WITHDRAWN`, en vez de actualizar el
  monto. Cuesta lo mismo y regala el historial de regateo al almacén: cuántas veces baja un
  repartidor su precio cuando no le contestan.
- **El índice único es parcial.** Las ofertas resueltas se acumulan sin estorbar; la restricción solo
  aplica a lo que está vivo.

---

## 4. Backend

### `config/bids.ts` (espejo en el móvil — regla R4)

```ts
/** Cuánto vive una oferta. Más allá, el repartidor ya se movió a otra cosa. */
export const BID_TTL_SECONDS = 120
/** Techo de la contraoferta, sobre la tarifa publicada. Corta el troleo sin poner un tope duro. */
export const BID_MAX_MULTIPLIER = 3
/** El stepper del repartidor se mueve igual que el del cliente. */
export const BID_STEP = 0.5
```

El mínimo sigue siendo `MIN_FEE` de `pricing.ts`, que ya es la fuente única del rango.

### Endpoints

| Método y ruta | Quién | Qué hace |
|---|---|---|
| `POST /orders/:id/bids` | DRIVER | Oferta `{ amount }`. Retira la anterior del mismo repartidor si la había |
| `DELETE /orders/:id/bids/mine` | DRIVER | Retira la oferta viva |
| `GET /orders/:id/bids` | CLIENT dueño | Ofertas vivas, con los datos del repartidor |
| `POST /orders/:id/bids/:bidId/accept` | CLIENT dueño | Asigna. Es el nuevo punto único de asignación |

`POST /orders/:id/accept` **se retira**. Con ofertas ya no hay camino de auto-asignación, y dejarlo
vivo es dejar abierta una puerta que se salta la elección del cliente. La cola offline no lo encola
—solo maneja `delivery-status`—, así que no queda nada apuntando a él.

**Validaciones al ofertar** (todas del lado servidor, la app solo las adelanta):

- El pedido existe y está en `PENDING_ASSIGNMENT` → si no, 409.
- El repartidor está en línea y fresco (`DRIVER_STALE_MINUTES`) → si no, 409: ofertar sin GPS deja
  al cliente eligiendo a alguien que no puede calcular ni distancia ni ETA.
- El repartidor **no tiene una entrega activa** → si no, 409.
- `MIN_FEE <= amount <= published_fee * BID_MAX_MULTIPLIER`, pasado por `roundFee`.

**La aceptación va en transacción, no en una sola sentencia.** Es el único sitio del backend donde
se abandona la regla de "una sentencia = una transacción", y por dos motivos concretos: cada motivo
de rechazo necesita su propio mensaje —"esa oferta venció" y "ese repartidor ya tomó otro mandado"
son cosas distintas para quien está eligiendo, y un CTE que no devuelve fila no dice cuál de las dos
pasó—, y hace falta un **advisory lock por repartidor** que ninguna cerradura sobre el pedido puede
dar. De ahí sale `withTransaction` en `db.ts`.

```ts
await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [driverId])
```

El lock es por **repartidor** porque la carrera nueva de este ciclo es que dos clientes distintos
elijan al mismo a la vez. La del mismo pedido la sigue cerrando el `UPDATE ... WHERE status =
'PENDING_ASSIGNMENT'` de siempre. Los pasos, en orden: leer la oferta, tomar el lock, releer bajo el
lock, comprobar que el repartidor sigue libre, `UPDATE` condicional del pedido, `INSERT` en
`deliveries`, marcar la ganadora, rechazar las demás, retirar las del ganador en otros mandados, y
ajustar `payments` al precio final.

El CTE equivalente, por si algún día vuelve a caber en una sentencia:

```sql
WITH oferta AS (
  SELECT b.id, b.driver_id, b.amount
    FROM order_bids b
   WHERE b.id = $2 AND b.order_id = $1
     AND b.status = 'PENDING' AND b.expires_at > now()
     AND NOT EXISTS (
       SELECT 1 FROM deliveries d
         JOIN orders o2 ON o2.id = d.order_id
        WHERE d.driver_id = b.driver_id
          AND o2.status NOT IN ('COMPLETED_CONFIRMED','CANCELLED'))
), tomado AS (
  UPDATE orders SET status = 'ASSIGNED', delivery_fee = (SELECT amount FROM oferta)
   WHERE id = $1 AND status = 'PENDING_ASSIGNMENT' AND EXISTS (SELECT 1 FROM oferta)
  RETURNING id, client_id, delivery_fee
), asignada AS (
  INSERT INTO deliveries (order_id, driver_id)
  SELECT t.id, (SELECT driver_id FROM oferta) FROM tomado t
  RETURNING id, order_id
), ganadora AS (
  UPDATE order_bids SET status = 'ACCEPTED'
   WHERE id = $2 AND EXISTS (SELECT 1 FROM tomado)
), perdedoras AS (
  UPDATE order_bids SET status = 'REJECTED'
   WHERE order_id = $1 AND id <> $2 AND status = 'PENDING' AND EXISTS (SELECT 1 FROM tomado)
  RETURNING driver_id
), sobrantes AS (
  -- Las ofertas del ganador en OTROS pedidos: ya está ocupado.
  UPDATE order_bids SET status = 'WITHDRAWN'
   WHERE driver_id = (SELECT driver_id FROM oferta) AND order_id <> $1
     AND status = 'PENDING' AND EXISTS (SELECT 1 FROM tomado)
  RETURNING order_id
)
SELECT t.client_id, t.delivery_fee, a.id AS delivery_id,
       (SELECT driver_id FROM oferta)            AS driver_id,
       (SELECT array_agg(driver_id) FROM perdedoras) AS perdedores,
       (SELECT array_agg(order_id)  FROM sobrantes)  AS pedidos_afectados
  FROM tomado t JOIN asignada a ON a.order_id = t.id
```

Sin fila devuelta → **409**, con el motivo distinguido por una consulta de diagnóstico posterior
(la oferta venció, el repartidor se ocupó, o el pedido ya está asignado). Son tres mensajes
distintos para el cliente y no se pueden confundir en uno solo.

El pago se mantiene coherente con el precio final, igual que hace `PUT /orders/:id/fee`:
`priceOrder(amount)` sobre la fila `PENDING` de `payments`.

### Eventos de socket (R4 — los dos archivos, mismo commit)

| Evento | Destino | Cuándo |
|---|---|---|
| `bid:new` | `order:${id}` | Oferta nueva. Solo el cliente está en esa room mientras el pedido no tiene dueño |
| `bid:gone` | `order:${id}` | Retirada, vencida o rechazada: sale de la lista del cliente |
| `bid:accepted` | `user:${driverId}` | Te eligieron. La app navega a la entrega |
| `bid:rejected` | `user:${driverId}` | Eligieron a otro. La tarjeta se va con ese texto |
| `order:taken` | `drivers` | Ya existe. Sigue igual |

`bid:new` viaja con lo mismo que devuelve `GET /orders/:id/bids`, para que la lista no tenga que
refrescar. **Sin teléfono del repartidor**: la regla de PII de `mapOrder` se aplica igual acá — el
contacto aparece cuando hay asignación, no antes.

### Barrido de ofertas

Mismo patrón que `services/presence.ts`, cada 60 s:

```sql
UPDATE order_bids SET status = 'EXPIRED'
 WHERE status = 'PENDING' AND expires_at < now()
RETURNING id, order_id, driver_id
```

Y el barrido de presencia que ya existe gana un efecto: al sacar de línea a un repartidor, sus
ofertas vivas pasan a `WITHDRAWN`. Una oferta de alguien que dejó de reportar posición es una oferta
que el cliente no debería poder elegir.

`GET /orders/:id/bids` filtra además por `expires_at > now()`: el barrido limpia, pero la lectura no
depende de que haya corrido. Es el mismo criterio de frescura que `is_online`.

---

## 5. Móvil — repartidor

### La tarjeta (`OrderCard`)

Hoy termina en un botón "Aceptar". Pasa a dos:

```
┌───────────────────────────────────────┐
│ Recojo y entrega              1.2 km  │
│ Sobre con documentos                  │
│ [Documentos] [A la puerta]            │
│ ● Mercado Central                     │
│ ● Calle Los Olivos 456                │
│ ─────────────────────────────────────  │
│ Ganas                                 │
│ S/ 8.00        [Ofertar]  [Aceptar]   │
└───────────────────────────────────────┘
```

- **Aceptar** manda una oferta por la tarifa publicada. Es un caso particular de ofertar, no un
  camino aparte: el backend no los distingue.
- **Ofertar** abre `BidSheet`.

Con oferta enviada, la misma tarjeta cambia de cara —no aparece otra:

```
│ Oferta enviada · S/ 9.50        1:32  │  ← lo que le queda de vida
│              [Retirar oferta]         │
```

### `BidSheet` (componente nuevo)

Hoja propia, con el patrón de `OrderActionsSheet`: `Modal transparent`, claymorphism, nada del
sistema. Ya hubo feedback explícito sobre esto en el ciclo 24 y no se repite.

```
      Tu oferta
   ┌───┐  S/ 9.50  ┌───┐
   │ − │           │ + │
   └───┘           └───┘
  [ El cliente pide S/ 8 ]  [ +S/1 ]  [ +S/2 ]

  El cliente compara las ofertas y elige.
  Tu oferta vence en 2 minutos.

        [ Enviar oferta ]
```

El texto de abajo no es decorativo: sin él, el repartidor que ofertó y no recibe respuesta no tiene
forma de saber si el sistema falló o si simplemente no lo eligieron.

### Resultado

- **Ganó** (`bid:accepted`): push + navega a `ActiveDelivery`, igual que hoy al aceptar.
- **Perdió** (`bid:rejected`): la tarjeta se va con "Eligieron a otro repartidor". Sin `Alert`.
- **Venció**: la tarjeta vuelve al estado inicial con los dos botones. Puede volver a ofertar.

---

## 6. Móvil — cliente

`SearchingSheet` gana un modo. Sin ofertas, es exactamente la de hoy —ondas, "N repartidores cerca",
sugerencia de tarifa— porque esa hoja ya resuelve bien el momento en que no hay nadie. En cuanto
entra la primera oferta, manda la lista:

```
Buscando repartidor                2:14
2 ofertas

┌──────────────────────────────────────┐
│ 👤 Carlos L.              S/ 8.00    │
│    12 mandados · 1.2 km · ~5 min     │
│                        [ Elegir ]    │
├──────────────────────────────────────┤
│ 👤 Jorge M.               S/ 9.50    │
│    3 mandados · 0.6 km · ~3 min      │
│                        [ Elegir ]    │
└──────────────────────────────────────┘

Tu oferta  S/ 8.00              [Subir]
Cancelar mandado
```

Detalles que importan:

- **Orden: precio ascendente, empate por distancia.** Un selector de orden con dos ofertas en
  pantalla es una decisión que el usuario no necesita tomar. Vuelve a discutirse cuando haya
  volumen.
- **La distancia y la ETA salen de `driver_gps_track`**, no de una estimación inventada. Si el
  repartidor no tiene posición fresca no puede ofertar (§4), así que siempre hay dato.
- **Cada fila muestra lo que le queda a esa oferta.** Al vencer sale sola.
- **Nombre abreviado** ("Carlos L."): identifica lo suficiente para elegir sin publicar el apellido
  completo de alguien que todavía no tiene nada que ver con este pedido.
- **El 409 al elegir se muestra como franja en pantalla**, no como `Alert`, con el motivo real:
  "Esa oferta venció", "Ese repartidor ya tomó otro mandado", "El mandado ya está asignado". Y la
  lista se refresca sola.
- **Snap points**: `searching` hoy tiene uno solo. Con lista hacen falta dos. Usar `snapToTop()`,
  que ya calcula `snapPoints.length - 1` — el índice fijo fue exactamente el bug del ciclo 23
  (`'index' was provided but out of the provided snap points range`).

---

## 7. Data Warehouse — `25_dw_ofertas.sql`

```sql
ALTER TABLE fact_pedidos
    ADD COLUMN IF NOT EXISTS ofertas_recibidas   INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS precio_publicado    DECIMAL(10,2),
    ADD COLUMN IF NOT EXISTS fue_contraoferta    BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS segundos_primera_oferta INTEGER;
```

`tarifa_delivery` ya guarda el precio final, así que la prima pagada sale de restar. Todo son
atributos degenerados, como `modalidad_entrega` y `es_para_tercero`: una dimensión de dos valores
solo agrega un JOIN.

`fn_sincronizar_pedido()` se regenera **partiendo de la versión de `23_dw_destinatario.sql`**, que
es la vigente. Partir de cualquier otra revierte los ciclos 23 y 26.

Vista `v_ofertas_resumen`: qué proporción de mandados recibe contraoferta, cuánta prima se paga de
media sobre el precio publicado, cuántas ofertas llegan por mandado y cuánto tarda la primera. Es lo
que dice si la subasta mejora o empeora la asignación, y sin eso el ciclo no se puede evaluar.

---

## 8. Decisiones

- **D4 — El "Aceptar" del repartidor es una oferta al precio publicado, no un camino aparte.** Un
  solo punto de asignación en todo el sistema; el que no existe no se puede saltar.
- **D5 — Una oferta viva por repartidor y pedido, con historial.** Re-ofertar inserta y retira la
  anterior, que es lo que hace medible el regateo.
- **D6 — Ofertar exige estar en línea y con GPS fresco.** Sin posición no hay distancia ni ETA, y
  una fila sin esos dos datos no se puede comparar con las demás.
- **D7 — La lista del cliente no lleva teléfonos.** Misma regla que `mapOrder`: el contacto aparece
  con la asignación.

### Resueltas

- **D1 — Toda aceptación pasa por el cliente.** "Aceptar" es una oferta al precio publicado, no un
  camino aparte: el servidor no los distingue. El coste es real y hay que seguirlo: con un solo
  repartidor en línea, el mandado ahora tarda lo que el cliente tarde en mirar el teléfono, donde
  antes se asignaba solo. `v_ofertas_resumen.minutos_hasta_asignar` es la columna que lo va a
  mostrar; si sube demasiado, la mitigación que no rompe D1 es presentar la única oferta al precio
  publicado como un botón grande de confirmar — se acelera el gesto, no se salta la decisión.
- **D2 — El repartidor puede ofertar por debajo del precio publicado**, con `MIN_FEE = 3` de piso y
  el triple de la tarifa de techo. El riesgo de una carrera a la baja existe; `prima_promedio` en la
  vista lo va a mostrar en negativo antes de que sea un problema.
- **D3 — Ofertas vivas en varios mandados, una sola entrega activa.** Al ganar una, las demás se
  retiran solas y se avisa a los dos lados: al cliente de cada mandado afectado y al propio ganador,
  cuya lista seguiría mostrándolas con el cronómetro corriendo.

---

## 9. Fases

| # | Qué | Estado |
|---|---|---|
| 1 | Migración 24, `config/bids.ts` (R4), los 4 endpoints, retirada de `accept`, eventos en `events.ts` y `types.ts` (R4), barrido | ✅ |
| 2 | Repartidor: `BidSheet`, `OrderCard` con los dos botones y el estado "oferta enviada", eventos | ✅ |
| 3 | Cliente: lista de ofertas en la espera, elegir, manejo del 409, snap points | ✅ |
| 4 | Aviso al ganador de sus ofertas retiradas + verificación end-to-end | ✅ |
| 5 | Migración 25 + `fn_sincronizar_pedido()` + `v_ofertas_resumen` | ✅ |

### Qué se verificó, y cómo

Con el servidor levantado contra la base real, y borrando después los datos de la prueba:

| Caso | Resultado |
|---|---|
| Ofertar sin estar en línea | 409 `driver_offline` |
| Ofertar por encima del triple de la tarifa | 400 `amount_high` |
| Lista del cliente | Ordenada por precio, con nombre abreviado, distancia y ETA reales |
| Otro cliente o un repartidor pidiendo la lista | 403 `Not your order` |
| Elegir dos veces la misma oferta | 409 `bid_gone` |
| Tras elegir | Pedido en `ASSIGNED` con el repartidor y la tarifa ofertada |
| Ofertar teniendo una entrega en curso | 409 `driver_busy` |
| Retirar y volver a ofertar | Sin violar el índice único |
| Salir de línea | Las ofertas vivas se retiran |
| Cancelar un mandado con ofertas | Se borra sin fallar por clave foránea |
| Dos ofertas vivas del mismo repartidor | `duplicate key value violates unique constraint "order_bids_una_viva"` |
| Carga del almacén | 2 repartidores contados (no 3 filas, una era regateo), prima de S/1.50, contraoferta, 20 s hasta la primera |

## 10. Lo que este cambio deja al descubierto

**Que no hay reputación.** Elegir entre dos repartidores por precio y distancia funciona mientras
todos sean igual de fiables. En cuanto uno cancele tres veces, el cliente no tiene forma de saberlo
y el sistema tampoco de reflejarlo. "Mandados completados" es un sustituto pobre: mide antigüedad,
no comportamiento. La subasta hace esa falta visible y bastante urgente.

**Que la tarifa sugerida (ciclo 20) se solapa con esto.** `fee-suggestion` calcula el promedio de lo
que se aceptó en la zona para empujar al cliente a subir. Con ofertas, ese empujón compite con la
información de verdad: las ofertas concretas que tiene delante. Si la lista tiene dos ofertas, la
sugerencia sobra — hay que decidir si se calla en ese caso o si se reformula como "las ofertas están
por encima de lo normal en esta zona".
