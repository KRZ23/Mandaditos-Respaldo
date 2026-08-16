# Ciclo 38 — Ningún mandado se queda en el aire

**Depende de:** Ciclo 18 (cancelar audita y borra), Ciclo 22 (máquina de estados), Ciclo 27 (ofertas),
Ciclo 29 (avisos visibles), Ciclo 30 (purga con `pg_cron`)

> **ESTADO: IMPLEMENTADO Y VERIFICADO** (fases 1 a 7).
>
> 22 comprobaciones en verde contra la base real —`backend/scripts/verificar-ciclo-38.sh`—,
> con los datos de prueba borrados después. Los dos pendientes de 18,5 días que motivaron el
> ciclo quedaron barridos en la primera pasada del barrido, con su motivo cada uno.
>
> **Queda pendiente lo legal (§9)**: sin las cláusulas firmadas, la fase 4c —el repartidor
> puede quedarse con el encargo si el cliente cancela tarde— es una decisión de la app, no un
> derecho. Y **D12 sigue sin cerrar** para la categoría `DOCUMENTOS`.

## 1. Qué está roto

Tres agujeros, verificados contra el código y contra la base de producción.

### 1.1 El pedido que nadie toma vive para siempre

Nada expira un `PENDING_ASSIGNMENT`. Comprobado por los tres caminos posibles:

- `cron.job` tiene **un solo trabajo**, `purge-gps-history`. Ninguno mira `orders`.
- `bidSweep.ts` expira **ofertas** (`BID_TTL_SECONDS = 120`), nunca pedidos.
- `presence.ts` apaga repartidores y retira sus ofertas; no toca `orders` ni `deliveries`.

En la base ahora mismo hay **2 pedidos en `PENDING_ASSIGNMENT`, el más viejo de hace 444 horas
(18,5 días)**. Y siguen circulando: `GET /orders/available` es

```sql
WHERE o.status = 'PENDING_ASSIGNMENT'
ORDER BY o.created_at DESC
```

sin filtro de antigüedad ni `LIMIT`. Esos dos mandados aparecen hoy en la pantalla de los repartidores
con su tarifa y su distancia, como si fueran de esta mañana.

### 1.2 El repartidor que acepta y no se mueve bloquea el pedido y se bloquea a sí mismo

`acceptBid` y `placeBid` comparten la guarda:

```ts
const ACTIVE_ORDER_STATUSES = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED']
if (busy) return { ok: false, error: 'driver_busy' }
```

Con un pedido pegado en `ASSIGNED`, ese repartidor **no puede ofertar en nada más ni ser elegido por
nadie, para siempre**. Con una flota de 7, uno atascado es el 14% fuera de circulación.

Y no puede soltarlo: `PUT /orders/:id/status` responde 403 si quien llama no es el cliente, y no hay
ruta alternativa —`routes/drivers.ts` no cancela y `routes/admin.ts` son seis `GET` de reportes—. El
bloque `cancelledByDriver` de esa ruta es **código inalcanzable**: ningún repartidor pasa el 403.

El único escape es que el cliente cancele, que sí puede (`canCancel` cubre `PENDING_ASSIGNMENT` y
`ASSIGNED`). Si el cliente cerró la app y se olvidó, no hay escape.

### 1.3 `PICKED_UP` no tiene salida — atasco irreversible

```ts
PICKED_UP:  ['IN_TRANSIT'],   // ← sin CANCELLED
IN_TRANSIT: ['DELIVERED'],    // ← sin CANCELLED
```

Si el repartidor recoge el encargo y desaparece —batería, accidente, se fue a su casa— **nadie puede
mover ese pedido**: ni el cliente (la transición no existe), ni el repartidor (el 403), ni el admin
(no hay ruta de escritura), ni ningún barrido. Queda vivo para siempre y el repartidor bloqueado para
siempre. La única salida hoy es un `UPDATE` a mano en Supabase.

La decisión de no dejar cancelar después de recoger está documentada y tiene sentido —"el repartidor
ya invirtió el viaje, y anularlo ahí es una disputa"—. El problema es que **nunca se construyó el
mecanismo que resuelve esa disputa**.

## 2. Alcance

1. Un mandado que nadie toma **se cancela solo** al vencer su plazo, y queda registrado con el motivo.
2. Un mandado asignado a alguien que no avanza **vuelve a la bolsa**, avisando al cliente.
3. El repartidor puede **soltar un mandado por un percance**, escribiendo qué le pasó — también
   después de haber recogido el encargo, y entonces el mandado vuelve a la bolsa **como un relevo**:
   otro repartidor va a buscar el paquete donde quedó el primero.
4. Todo lo anterior alimenta el **DW**, para poder responder *cuánta demanda estamos perdiendo, dónde
   y a qué hora* — que es la pregunta que decide cuándo ampliar la flota.

Fuera de alcance: panel de administración, sanciones automáticas al repartidor, reasignación dirigida
(elegir a quién). Ver §7.

## 3. Modelo de datos

### 3.1 OLTP — `schema/31_liberacion_y_expiracion.sql`

**`orders`**

| columna | tipo | por qué |
|---|---|---|
| `published_at` | `TIMESTAMP NOT NULL DEFAULT now()` | Cuándo es (o fue) visible para la flota. El plazo se mide desde acá y no desde `created_at`, por dos razones: al volver a la bolsa el reloj **se reinicia** —o el mandado reasignado nacería medio vencido— y al crearse se pone unos segundos en el futuro, que es la ventana de gracia de §8.2. |
| `announced_at` | `TIMESTAMP` | Cuándo se emitió el `order:new` y la push. Evita anunciar dos veces el mismo mandado desde el barrido. |
| `released_count` | `SMALLINT NOT NULL DEFAULT 0` | Cuántas veces volvió a la bolsa. Corta el bucle (D5) y es una métrica por sí sola. |
| `cancel_reason_code` | `VARCHAR(40)` | Lo escribe la app en el **mismo `UPDATE`** que pone `CANCELLED`, para que el trigger del DW lo vea. Ver D7. |
| `cancel_notes` | `TEXT` | El texto libre del repartidor. `NULL` cuando cancela el sistema o el cliente. |

**`deliveries`** — hoy tiene `UNIQUE (order_id)`, que impide que un segundo repartidor tome un pedido
liberado. Se sustituye por un único **parcial**:

```sql
ALTER TABLE deliveries
  ADD COLUMN released_at    TIMESTAMP,
  ADD COLUMN release_reason VARCHAR(40),
  ADD COLUMN release_notes  TEXT,
  -- NONE: entrega normal. PENDING_HANDOFF: la soltó con el encargo encima y
  -- sigue teniéndolo. HANDED_OFF: ya se lo pasó a otro repartidor.
  ADD COLUMN custody_state  VARCHAR(20) NOT NULL DEFAULT 'NONE',
  ADD COLUMN handoff_code_hash       VARCHAR(255),
  ADD COLUMN handoff_code_expires_at TIMESTAMPTZ,
  ADD COLUMN handoff_confirmed_at    TIMESTAMPTZ;

ALTER TABLE deliveries DROP CONSTRAINT deliveries_order_id_unico;

CREATE UNIQUE INDEX deliveries_una_activa_por_pedido
    ON deliveries (order_id) WHERE released_at IS NULL;
```

Así se conserva **quién lo tuvo y por qué lo soltó** dentro de la propia tabla, y se sigue garantizando
una sola entrega viva por pedido. Borrar la fila habría perdido justo el dato que queremos auditar.

`released_at` se marca **también** en el relevo, aunque el repartidor siga con el paquete: es lo que
libera el índice parcial para que otro pueda tomar el mandado. Quien recuerda que el encargo sigue en
su poder es `custody_state`, no `released_at`. Son dos cosas distintas y por eso son dos columnas.

> **Consecuencia obligatoria:** las dos guardas de `driver_busy` (`services/bids.ts:195` y `:286`)
> pasan a ser **`AND (d.released_at IS NULL OR d.custody_state = 'PENDING_HANDOFF')`**. Sin la primera
> mitad, el repartidor que soltó un mandado queda bloqueado igual y no hemos arreglado nada; sin la
> segunda, el que tiene un paquete ajeno en la moto podría aceptar otro encargo (D11).

**Traspaso en `orders`** — el punto donde ir a buscar el encargo:

| columna | tipo | por qué |
|---|---|---|
| `handoff_lat` / `handoff_lng` | `NUMERIC` | Dónde está el paquete. **No se pisa `pickup_lat/lng`**: el origen real del mandado es un dato del negocio y el DW lo necesita intacto. |
| `handoff_address` | `TEXT` | Resuelta por geocodificación inversa al congelarla, editable después. |
| `handoff_from_driver_id` | `UUID` | Quién lo tiene. Alimenta la métrica de abandonos y el chat del relevo. |
| `handoff_updated_at` | `TIMESTAMPTZ` | Cada corrección del punto avisa al repartidor asignado (D9). |

El pedido **no estrena estado**: vuelve a `PENDING_ASSIGNMENT` como cualquier otro. Que sea un relevo
lo dice `handoff_from_driver_id IS NOT NULL`. Así `GET /orders/available`, la lista, las ofertas y la
máquina de estados siguen funcionando sin tocarlas.

**`order_bids`** — el `CHECK` actual admite `PENDING | ACCEPTED | REJECTED | WITHDRAWN | EXPIRED`. Se
añade `ABANDONED` para la oferta ganadora cuya entrega se liberó: distinguirla de `WITHDRAWN` es lo
que permite contar abandonos por repartidor sin confundirlos con retiradas normales.

**`order_audit`** — `reason_code VARCHAR(40)` y `reason_notes TEXT`, más dos acciones nuevas:
`ORDER_EXPIRED` y `DELIVERY_RELEASED`. La tabla ya guarda `snapshot jsonb` y `cancelled_by`.

### 3.2 DW — `schema/32_dw_motivos_cancelacion.sql`

El fact **ya sobrevive al borrado**: hay 46 filas en `fact_pedidos` y solo 9 en `orders`; 37 pedidos
viven únicamente en el DW y 34 están marcados `fue_cancelado`. El trigger es `AFTER INSERT OR UPDATE`
y no hay trigger de `DELETE`, así que el `UPDATE ... CANCELLED` seguido del `DELETE` deja el hecho
intacto. Esa mecánica no se toca; lo que falta es **por qué** se canceló.

**Dimensión nueva `dim_motivos_cancelacion`**

```sql
CREATE TABLE dim_motivos_cancelacion (
    motivo_key            SERIAL PRIMARY KEY,
    codigo_motivo         VARCHAR(40)  NOT NULL UNIQUE,
    nombre_motivo         VARCHAR(80)  NOT NULL,
    responsable           VARCHAR(20)  NOT NULL,  -- CLIENTE | REPARTIDOR | SISTEMA
    categoria             VARCHAR(30)  NOT NULL,
    es_perdida_de_demanda BOOLEAN      NOT NULL,
    descripcion           TEXT,
    fecha_carga           TIMESTAMP DEFAULT now()
);
```

Semilla:

| key | código | responsable | categoría | ¿demanda perdida? |
|---|---|---|---|---|
| 1 | `SIN_OFERTAS` | SISTEMA | SIN_OFERTA | **sí** |
| 2 | `SIN_ELECCION` | CLIENTE | ABANDONO_CLIENTE | no |
| 3 | `DRIVER_INACTIVO` | SISTEMA | ABANDONO_DRIVER | **sí** |
| 4 | `DRIVER_PERCANCE` | REPARTIDOR | PERCANCE | no |
| 5 | `CLIENTE_DESISTIO` | CLIENTE | DECISION_CLIENTE | no |
| 6 | `ADMIN` | SISTEMA | OPERATIVO | no |
| 7 | `RELEVO_FALLIDO` | SISTEMA | ABANDONO_DRIVER | **sí** |
| 8 | `CLIENTE_DESISTIO_CON_ENCARGO` | CLIENTE | DECISION_CLIENTE | no |

`es_perdida_de_demanda` es la columna que hace útil la dimensión: separa **"había trabajo y no había
quien lo hiciera"** (contratar) de **"el cliente cambió de idea"** (no contratar). `SIN_ELECCION` no
cuenta como pérdida: hubo repartidores dispuestos, fue el cliente quien no eligió. `DRIVER_INACTIVO`
sí, porque el mandado agotó sus reasignaciones sin que nadie lo llevara a cabo.

`RELEVO_FALLIDO` y `CLIENTE_DESISTIO_CON_ENCARGO` son los dos cierres feos: el primero es un paquete
que nadie fue a buscar, el segundo un cliente que se echó atrás con el encargo ya en la moto. Van
separados de sus parientes (`DRIVER_INACTIVO`, `CLIENTE_DESISTIO`) justamente porque son los que
generan una pérdida material para alguien, y hay que poder contarlos aparte desde el primer día.

**`fact_pedidos`** gana tres columnas:

| columna | por qué |
|---|---|
| `motivo_cancelacion_key INTEGER` | FK a la dimensión. `NULL` si no se canceló. |
| `veces_reasignado SMALLINT DEFAULT 0` | Copia de `released_count`. Un mandado que pasó por tres manos antes de completarse es una señal distinta a uno que salió a la primera. |
| `minutos_hasta_cancelacion INTEGER` | `cancelado_at - published_at`. Con `SIN_OFERTAS`, mide **cuánto aguantó la demanda sin respuesta**. |
| `traspasos_con_encargo SMALLINT DEFAULT 0` | Relevos con el paquete ya recogido. Es la cifra que hay que vigilar: cada uno es un encargo que cambió de manos en la calle, con todo lo que eso puede salir mal. |

**Vista `v_demanda_perdida`** — la que responde la pregunta del negocio:

```sql
SELECT t.fecha_completa, t.hora, u.distrito,
       count(*)                                        AS publicados,
       count(*) FILTER (WHERE m.es_perdida_de_demanda)  AS perdidos,
       round(100.0 * count(*) FILTER (WHERE m.es_perdida_de_demanda) / count(*), 1) AS pct_perdido,
       avg(f.segundos_primera_oferta)                   AS seg_primera_oferta,
       avg(f.ofertas_recibidas)                         AS ofertas_promedio
FROM fact_pedidos f
JOIN dim_tiempo t      ON t.tiempo_key = f.tiempo_creacion_key
LEFT JOIN dim_ubicaciones u ON u.ubicacion_key = f.ubicacion_origen_key
LEFT JOIN dim_motivos_cancelacion m ON m.motivo_key = f.motivo_cancelacion_key
GROUP BY 1, 2, 3;
```

Cruza lo nuevo con lo que el ciclo 27 ya guardaba (`ofertas_recibidas`, `segundos_primera_oferta`) y
da la respuesta operativa: *los martes a las 13 h en el centro perdemos el 40% de los mandados porque
nadie oferta en menos de X* → ahí falta flota, ese día y a esa hora.

## 4. Fases

### Fase 1 — Base de datos
`schema/31_liberacion_y_expiracion.sql`. Columnas, índice parcial, `CHECK` de `order_bids`. Verificar
antes de aplicar que ningún pedido tiene dos entregas vivas.

### Fase 1b — Frenos de abuso (§8)
Va **antes** que la fase 4c, no después: abrir la cancelación tardía sin frenos deja el sistema peor de
como está hoy. Tope de un mandado activo, ventana de gracia sobre `published_at`, cooldown escalonado
y `orderCreateLimiter`. Todo en `POST /orders` salvo el cooldown, que lee de `order_audit`.

### Fase 2 — Máquina de estados y servicio de liberación
- `config/orderStatus.ts`: nueva transición `ASSIGNED → PENDING_ASSIGNMENT`, y `PICKED_UP`/
  `IN_TRANSIT → CANCELLED` **por actor** — el repartidor con motivo (D4), el cliente con aviso previo
  (D12) —. `canTransition` deja de ser suficiente: pasa a haber una tabla por actor, o funciones
  `canDriverCancel(status)` / `canClientCancel(status)` aparte.
- `services/orderRelease.ts` nuevo: `releaseDelivery(orderId, reason, notes)` y
  `expireOrder(orderId, reason)`, ambos dentro de `withTransaction`, con el mismo
  `pg_advisory_xact_lock` por repartidor que usa `acceptBid` —liberar y aceptar compiten por la misma
  fila—.
- Las dos guardas `driver_busy`, con `released_at` y `custody_state` (§3.1).

### Fase 3 — Barrido `services/orderSweep.ts`
**En Node, no en `pg_cron`**, por el criterio del proyecto: esto tiene que hablar por socket (avisar al
cliente, sacar el mandado de la lista de los repartidores, volver a publicarlo). `pg_cron` sigue siendo
para lo que solo toca datos. Intervalo de **15 s**, `.unref()`, junto a `presence` y `bidSweep`. Más
corto que los otros dos porque de este cuelga la publicación diferida: con 60 s, la ventana de gracia
de 30 s se convertiría en hasta 90.

Cada pasada, cuatro consultas:

1. **Recién publicados** — `published_at <= now()` y todavía sin anunciar. Emite `order:new` a
   `DRIVERS_ROOM` y la push a los repartidores en línea, que hoy salen del propio `POST /orders`
   (§8.2). Una columna `announced_at` evita anunciarlos dos veces.
2. **Pendientes vencidos** — `published_at < now() - ORDER_PENDING_TTL_MINUTES`. Motivo `SIN_OFERTAS`
   si no recibió ninguna oferta, `SIN_ELECCION` si las recibió y el cliente no eligió.
3. **Asignados muertos** — `ASSIGNED` sin `picked_up_at` y con `assigned_at` más viejo que
   `ASSIGNED_STALE_MINUTES`, **o** cuyo repartidor lleva `ASSIGNED_OFFLINE_GRACE_MINUTES` sin reportar
   posición (`driver_gps_track.updated_at`). Dos umbrales porque son dos historias distintas: el que
   desapareció se detecta rápido; al que sigue conectado se le da margen porque puede estar yendo.
4. **Agotados** — `released_count >= MAX_ORDER_RELEASES` al liberar, o custodia más vieja que
   `HANDOFF_TTL_MINUTES`: se cancela con `DRIVER_INACTIVO` o `RELEVO_FALLIDO` en vez de volver a la
   bolsa.

### Fase 4 — El repartidor suelta un mandado
`POST /orders/:id/release`, `requireAuth` + `requireRole('DRIVER')`, y comprobando que la entrega viva
de ese pedido es suya.

```ts
z.object({
  reason: z.enum(['AVERIA', 'ACCIDENTE', 'SALUD', 'CLIENTE_NO_RESPONDE', 'OTRO']),
  notes: z.string().trim().min(10).max(500),
})
```

`notes` obligatorio: sin texto esto es un botón de escape sin coste, y el registro que queda en
auditoría no sirve para nada. Diez caracteres es poco pero descarta el "x".

UI en `ActiveDeliveryScreen`: acción secundaria, nunca junto al botón de avanzar estado. Hoja con los
motivos, campo de texto con contador, y confirmación en dos pasos con el estilo propio de la app —**sin
`Alert.alert`**, como todo desde el ciclo 24.

Si suelta **antes** de recoger, ahí acaba: vuelve a la bolsa limpio y él queda libre.

### Fase 4b — El relevo: soltar con el encargo encima

Cuando el percance ocurre en `PICKED_UP` o `IN_TRANSIT`, el paquete está físicamente en su moto. El
mandado vuelve a la bolsa igual, pero **como relevo**: el siguiente no va al origen —ahí ya no hay
nada— sino a donde quedó el primero.

**Al soltarlo**, en la misma transacción: se congela su última posición conocida en
`handoff_lat/lng`, se resuelve la dirección, se marca `custody_state = 'PENDING_HANDOFF'` y el pedido
vuelve a `PENDING_ASSIGNMENT` conservando `delivery_fee` (D3).

**Pantalla de custodia** para él. Su mandado no desaparece de la app: queda una pantalla que dice que
el encargo sigue siendo su responsabilidad hasta el relevo, con:

- El **chat del pedido vivo**, para coordinar con el cliente y con quien venga a buscarlo.
- Un mapa para **corregir el punto** si se mueve —"lo dejé en el taller de la esquina"— (D9).
- El botón para **generar el código de traspaso** cuando el relevo llegue.
- No puede aceptar otros mandados hasta entregarlo (D11).

**Lo que ve la flota en la lista de disponibles.** El mandado aparece con una leyenda que explica la
situación —*"El encargo ya fue recogido. Tendrás que ir a buscarlo donde está el repartidor anterior,
no a la dirección de origen"*— y el punto de traspaso **difuminado**, con `blurCoordinate` de
`config/nearby.ts`, el mismo desplazamiento de ~275 m que protege a los repartidores durante la
espera. Alcanza para decidir si vale la pena el viaje; no señala a una persona concreta en la calle.

**La dirección exacta solo para quien lo acepta.** Va por `mapOrder(row, viewer?)`, con la misma regla
de PII que ya rige los teléfonos: `canSeeContacts` manda. Antes de aceptar, punto difuminado; después,
coordenada y dirección reales.

**El traspaso se confirma con código** (D10), reusando `config/deliveryCode.ts` del ciclo 28: el que
tiene el paquete genera un código de 15 minutos, se lo dicta al que llega, y este lo introduce para
marcar el recojo. Recién ahí `custody_state` pasa a `HANDED_OFF`, el primero queda libre y el pedido
sigue su curso normal hacia la entrega.

**Si nadie va a buscarlo**, el paquete no puede quedarse con él para siempre: a los
`HANDOFF_TTL_MINUTES` el mandado se cancela con `RELEVO_FALLIDO`, se le libera, y el chat queda vivo
para que devuelva el encargo. Es el único caso en que el sistema admite que no supo resolverlo.

### Fase 4c — El cliente se echa atrás con el encargo ya recogido

> **Esto no existe hoy y hay que abrirlo a propósito.** `TRANSICIONES` no permite `PICKED_UP →
> CANCELLED`, y `canCancel` en `TrackingScreen` solo cubre `PENDING_ASSIGNMENT` y `ASSIGNED`. El
> cliente **no** puede cancelar en cualquier momento; que pueda es un cambio de esta fase, no algo que
> ya esté funcionando.

Se abre `PICKED_UP`/`IN_TRANSIT → CANCELLED` **solo para el cliente**, con motivo
`CLIENTE_DESISTIO_CON_ENCARGO`, y con dos consecuencias que hay que dejar dichas antes de que pulse:

**Aviso previo al cliente**, en la propia confirmación: si cancela ahora, **pierde el encargo** —el
repartidor ya lo tiene y no está obligado a devolverlo— y **la tarifa se considera devengada**. No es
letra pequeña: es la pantalla que decide la cancelación, y sin esa frase el cliente descubre lo que
perdió después de perderlo.

**Aviso al repartidor**, push y modal: el mandado se canceló con el encargo en su poder y **puede
disponer de él**. Con el motivo, la hora y el pedido enmascarado.

Excepción que hay que resolver antes de implementar: `item_category = 'DOCUMENTOS'`. Un DNI, un
contrato o una historia clínica no son un premio de consolación —quedárselos es inútil para el
repartidor y sensible para el cliente y para terceros—. Ver D12.

Y va a los **T&C de las dos partes** (§9): sin la cláusula firmada, "puede quedárselo" es una promesa
de la app, no un derecho.

### Fase 5 — El cliente se entera
Evento nuevo en `ws/events.ts` **y** `mobile/src/ws/types.ts`, en el mismo commit (regla R4):

```ts
'order:released': (data: OrderReleasedEvent) => void   // volvió a la bolsa
'order:cancelled': (data: OrderCancelledEvent) => void // se acabó, con motivo
```

`order:deleted` se queda como está —lo consume la lista de disponibles del repartidor, que no tiene por
qué recibir el texto del percance—.

- **En la app:** modal con el sistema de avisos del ciclo 29. Si el pedido volvió a la bolsa,
  `TrackingScreen` devuelve al cliente a la pantalla de espera con las ondas, conservando el borrador.
- **Fuera de la app:** push con `notifyUser`, que ya funciona a nivel de dispositivo desde el ciclo 36.

El texto le dice al cliente **qué pasó y qué sigue**: "Tu repartidor tuvo un percance. Estamos buscando
a otro, tu mandado sigue en pie." Nunca se le muestra el texto crudo que escribió el repartidor —es
para la auditoría, no para el cliente—; sí el motivo de la lista cerrada.

### Fase 6 — DW
`schema/32_dw_motivos_cancelacion.sql`: dimensión + semilla + columnas del fact + FK + la vista.
Ampliar `fn_sincronizar_pedido` para resolver `cancel_reason_code` contra la dimensión y copiar
`released_count`. El trigger sigue siendo la **única** vía al DW.

### Fase 7 — Verificación
Contra la base real, con `BEGIN`/`ROLLBACK` y borrando los datos de prueba después:

- Pedido pendiente que vence → cancelado, `SIN_OFERTAS`, fila en `order_audit`, hecho en el DW con su
  motivo, fuera de `GET /orders/available`.
- Asignado cuyo repartidor se va offline → vuelve a la bolsa, `released_count = 1`, el repartidor deja
  de estar `driver_busy` y puede ofertar en otro, el pedido reaparece en la lista.
- Tres liberaciones → a la cuarta se cancela con `DRIVER_INACTIVO`.
- Repartidor suelta en `PICKED_UP` → el pedido vuelve a la bolsa con `handoff_*` puestos, la leyenda
  aparece en la lista, el punto llega difuminado antes de aceptar y exacto después, el primero queda
  en custodia y **no puede** ofertar en otro mandado.
- Traspaso con código → `custody_state = 'HANDED_OFF'`, el primero queda libre, el pedido sigue a
  `IN_TRANSIT` con el repartidor nuevo.
- Nadie toma el relevo en `HANDOFF_TTL_MINUTES` → cancelado con `RELEVO_FALLIDO`, repartidor liberado,
  chat vivo.
- Cliente cancela en `PICKED_UP` → aviso previo mostrado, repartidor notificado de que puede disponer
  del encargo, motivo `CLIENTE_DESISTIO_CON_ENCARGO` en el DW.
- **Anti-abuso**: segundo mandado simultáneo rechazado con 409; crear y cancelar dentro de los 30 s no
  emite ni un `order:new` ni una sola push —comprobado en los logs del socket, no solo en la base—; a
  la tercera cancelación cara del día, `POST /orders` responde con el tiempo de espera restante.
- Los dos pedidos de 18 días que ya existen quedan barridos en la primera pasada.

## 5. Valores

Todos en `config/orderLifetime.ts`, con `process.env` como en `nearby.ts`.

| constante | propuesto | razón |
|---|---|---|
| `ORDER_PENDING_TTL_MINUTES` | 10 | Con `BID_TTL_SECONDS = 120` caben cinco rondas completas de oferta. Si en cinco rondas nadie ofertó, no hay nadie, y quince minutos mirando una pantalla que gira son demasiados. |
| `ASSIGNED_STALE_MINUTES` | 12 | Paita se cruza en menos de eso. Doce minutos sin llegar al recojo estando conectado es que no va. |
| `ASSIGNED_OFFLINE_GRACE_MINUTES` | 5 | Igual que `DRIVER_STALE_MINUTES`: si el sistema ya lo da por desconectado, su mandado no puede seguir reservado. |
| `MAX_ORDER_RELEASES` | 3 | A la cuarta, el problema es el mandado (dirección imposible, tarifa baja), no el repartidor. |
| `DRIVER_CANCEL_NOTES_MIN` / `MAX` | 10 / 500 | Ver fase 4. |
| `HANDOFF_TTL_MINUTES` | 60 | Tiempo máximo que un repartidor se queda con un paquete ajeno esperando relevo. Una hora es suficiente para que alguien de la flota lo tome y poco para que se convierta en su problema. |
| `HANDOFF_CODE_TTL_MINUTES` | 15 | El mismo que el código de entrega del ciclo 28: se genera cuando el relevo ya está delante, no antes. |
| `MAX_ACTIVE_ORDERS_PER_CLIENT` | 1 | §8.1. |
| `PUBLISH_DELAY_SECONDS` | 30 | §8.2. Con siete repartidores, el tiempo hasta la primera oferta se mide en minutos: media vuelta de reloj no cambia la experiencia y anula el spam rápido. |
| `CANCEL_COOLDOWN_STEPS_MINUTES` | `[0, 10, 60, 1440]` | §8.3. |

## 6. Decisiones

- **D1 — El pedido vencido se cancela y se borra, como cualquier otra cancelación.** No se inventa un
  estado `EXPIRED`: el ciclo 18 ya fijó que el historial son solo mandados completados, y el DW ya
  conserva el hecho. Lo que cambia es que ahora se guarda **por qué**.
- **D2 — El asignado que muere vuelve a la bolsa; no se cancela.** El cliente sigue queriendo su
  mandado; lo que falló fue el repartidor. Cancelarlo lo obligaría a rehacer todo el alta.
- **D3 — Al volver a la bolsa se conserva `delivery_fee`.** Es el precio que el cliente aceptó pagar,
  y bajarlo o devolverlo a la tarifa publicada original sería cambiarle el trato sin preguntar. La
  oferta ganadora pasa a `ABANDONED` y las demás ya estaban `REJECTED`, así que la ronda arranca
  limpia sobre ese precio.
- **D4 — Después de recoger, el mandado vuelve a la bolsa como relevo, no se cancela.** Un mandado en
  `PICKED_UP` tiene el paquete **físicamente en la moto de esa persona**, así que republicarlo tal cual
  mandaría al siguiente a un origen donde ya no hay nada. La salida no es cancelar —eso deja al cliente
  sin su encargo por un percance ajeno— sino **cambiar el punto de recojo al lugar donde quedó el
  paquete** y decirlo con todas las letras en la lista. El mandado sobrevive al percance, que es lo que
  el cliente quiere, y el encargo cambia de manos una sola vez y con prueba (D10).
- **D5 — Tope de tres reasignaciones.** Sin tope, un mandado con una dirección que nadie encuentra
  rebota indefinidamente entre repartidores, gastando la paciencia de toda la flota.
- **D6 — El barrido va en Node, no en `pg_cron`.** Mismo criterio del ciclo 30: si tiene que hablar por
  socket, Node. Este avisa al cliente y republica el mandado a los repartidores conectados.
- **D7 — El motivo viaja por `orders.cancel_reason_code`, no por un parámetro del trigger.** El trigger
  del DW solo ve `NEW`. Escribir el código en la misma sentencia que pone `CANCELLED` es lo que permite
  que el DW se entere sin abrir una segunda vía de escritura al fact —que es la regla que sostiene todo
  el modelo—.
- **D8 — El texto del percance no se le muestra al cliente.** Va a `order_audit` y al DW. Al cliente se
  le dice el motivo de la lista cerrada. Un repartidor no debería tener que elegir entre explicarse
  bien y quedar bien delante del cliente.
- **D9 — El punto de traspaso se congela al soltar, pero el repartidor puede corregirlo.** Congelarlo
  y ya sería mentira en cuanto se moviera —una avería termina en un taller, no en la esquina donde
  ocurrió—. Seguirlo por GPS en vivo sería peor: alguien que ya canceló seguiría emitiendo su posición
  exacta a un desconocido, justo lo que el ciclo 37 evita. Congelado y editable deja el control en
  quien tiene el paquete, que es el único que sabe dónde va a estar. Cada corrección emite
  `order:handoff-moved` al repartidor asignado, si ya lo hay.
- **D10 — El traspaso se confirma con código, como la entrega.** Sin verificación, "se lo di a otro
  repartidor" es la palabra de uno contra la de otro el día que un paquete desaparezca. Reusa
  `config/deliveryCode.ts` entero: mismo hash, mismo TTL, misma pantalla de introducir dígitos. El
  encargo pasa de mano en mano con la misma prueba con que llega al cliente.
- **D11 — Quien tiene un paquete ajeno no puede aceptar otro mandado.** Por eso la guarda de
  `driver_busy` mira `custody_state` además de `released_at`. Es una restricción real —lo deja sin
  trabajar hasta que aparezca el relevo— y aun así es la correcta: dos encargos de dos clientes
  distintos en la misma moto, uno de ellos ya sin dueño asignado, es exactamente el escenario donde se
  pierden paquetes.
- **D12 — Con el encargo ya recogido, cancelar cuesta el encargo.** Si el cliente se echa atrás cuando
  el repartidor ya lo tiene, el repartidor puede quedárselo y la tarifa se da por devengada. Sin eso,
  cancelar tarde sale gratis para quien cancela y le cuesta el viaje entero a quien ya lo hizo. Va
  avisado **antes** de confirmar, no después. **Pendiente de decidir: `DOCUMENTOS`.** Un DNI o un
  contrato no compensan a nadie y su pérdida sí perjudica a terceros que no son parte del trato; lo
  razonable es que esa categoría se devuelva al origen y la tarifa igual se cobre, pero hay que
  cerrarlo antes de escribir la cláusula.
- **D13 — El freno al abuso es de disponibilidad, no económico.** Lo natural sería cobrar por cancelar
  tarde, pero sin el ledger del ciclo 21 no hay forma de cobrar nada, y con pago en efectivo tampoco
  habría de dónde. Así que se paga con tiempo: quien cancela mucho espera para volver a pedir. Se puede
  aplicar hoy y no depende de nada en standby.
- **D14 — La primera cancelación cara del día es gratis.** Un sistema que castiga desde la primera
  trata de igual manera al que se equivocó y al que ataca, y el honesto es infinitamente más común.
  Escalar rápido a partir de la segunda hace lo mismo contra el atacante sin tocar a nadie más.

## 7. Lo que NO entra

- **Panel de administración.** Nada de esto necesita intervención humana para funcionar, pero cuando
  haya que revisar los abandonos de un repartidor concreto hará falta. Los datos quedan listos.
- **Sanciones automáticas.** Con 7 repartidores, apagar a alguien por dos cancelaciones es apagar el
  14% de la flota por un mal día. Se mide ahora, se decide después.
- **Reasignación dirigida** (ofrecérselo primero al que estaba más cerca). Vuelve a la bolsa como
  cualquier mandado nuevo.
- **Compensación al repartidor** que hizo el viaje al origen y se encontró con una cancelación del
  cliente. Depende del ciclo 21, que sigue en standby. Por eso D12 lo compensa con el encargo y no con
  dinero: es lo único que la plataforma puede darle hoy.

## 8. Que cancelar no se convierta en un arma

Abrir la cancelación sin límites regala un vector: crear mandados y cancelarlos en cadena. Hoy **no hay
absolutamente nada** que lo impida, verificado:

- `POST /orders` **no tiene rate limit**. Ninguno.
- **No hay tope de mandados activos** por cliente. Se pueden abrir veinte a la vez.
- `writeLimiter` está escrito en `middleware/rateLimit.ts` y **no se aplica en ninguna ruta**: se
  exporta y nadie lo importa.
- **La cuenta no se verifica**. El registro es email + contraseña, y el email tampoco se comprueba, así
  que cualquier límite por usuario se evade creando otra cuenta en veinte segundos.

Y cada `POST /orders` dispara, **de inmediato**, un `order:new` a `DRIVERS_ROOM` y una push a todos los
repartidores en línea. Un bucle de crear y cancelar es un bucle de hacer sonar siete teléfonos.

El daño real, por orden: repartidores que ofertan y se desplazan para nada; un repartidor concreto
bloqueado por `driver_busy` si el atacante deja que acepte antes de cancelar; y las métricas de §3.2
envenenadas —justo las que deben decidir cuándo contratar—.

### 8.1 Un mandado activo por cliente

`MAX_ACTIVE_ORDERS_PER_CLIENT = 1`. Una consulta antes del `INSERT`; si ya tiene uno vivo, 409. Mata el
spam en paralelo de raíz y no molesta a nadie: en un piloto de siete repartidores, nadie necesita dos
mandados simultáneos. Es la medida más barata y la que más corta.

### 8.2 Ventana de gracia antes de publicar

El mandado se crea con `published_at = now() + PUBLISH_DELAY_SECONDS`, y **no se emite `order:new` ni
push hasta que llega esa hora**. `GET /orders/available` filtra `published_at <= now()`; el barrido de
la fase 3 se encarga de anunciarlos al cruzar el umbral.

Si el cliente cancela dentro de la ventana, **nadie se enteró jamás**: cero pushes, cero ofertas, cero
desplazamientos. El spam rápido —el barato de ejecutar— deja de tener efecto.

Y de paso cubre al cliente honesto que se da cuenta de que puso mal la dirección: hoy eso ya despertó a
toda la flota.

El retardo va en `published_at` y no en un `setTimeout`, para que sobreviva a un reinicio del servidor.
Sirve además para el TTL de §5: el plazo de 10 minutos cuenta desde que el mandado fue visible, no
desde que se creó.

### 8.3 Cooldown escalonado por cancelaciones caras

No todas las cancelaciones son iguales. **Barata**: dentro de la ventana de gracia, o sin haber
recibido ninguna oferta — nadie perdió nada, no cuenta. **Cara**: con ofertas recibidas o ya asignado —
alguien invirtió tiempo o kilómetros.

Caras en las últimas 24 h, contadas sobre `order_audit` (que ya guarda `ORDER_CANCELLED` con
`cancelled_by` y `created_at`, sin tabla nueva):

| nº | consecuencia |
|---|---|
| 1ª | ninguna |
| 2ª | 10 minutos sin poder crear |
| 3ª | 1 hora |
| 4ª y siguientes | 24 horas |

La primera es gratis a propósito: cancelar una vez al día es vida normal, no abuso.

### 8.4 `orderCreateLimiter`

Aplicar por fin un limiter a `POST /orders`: 5 por hora y usuario, con `keyGenerator: userOrIp` como
los demás. `writeLimiter` (120/min) es demasiado holgado para esto — está pensado para que un bucle de
la app no tumbe el servidor, no para frenar a una persona.

### 8.5 La raíz, que no se cierra en este ciclo

Todo lo anterior es por cuenta, y **las cuentas son gratis e infinitas**. Un atacante con un rato de
sobra se registra otra vez. Cerrar eso de verdad es **verificar el teléfono con un código**, y es un
ciclo aparte: cuesta dinero por mensaje y hay que elegir proveedor.

Mitigación intermedia mientras tanto: **verificar el email**, que no cuesta nada porque Resend ya está
configurado para la recuperación de contraseña del ciclo 31. No frena a nadie decidido, pero sube el
precio de las cuentas desechables de veinte segundos a algo más.

Queda anotado como dependencia, no como parte de este ciclo.

## 9. Lo que hay que escribir en los T&C

Nada de la fase 4c funciona sin respaldo contractual: "el repartidor puede quedarse con el encargo" es
una decisión de la app hasta que las dos partes lo hayan aceptado por escrito.

**T&C del repartidor** (`legal/Terminos_y_Condiciones_Repartidor.docx`, ya firmado por el piloto —
requiere addenda o nueva versión):

- **Custodia.** Desde que recoge hasta que entrega o traspasa, el encargo es su responsabilidad. Un
  percance no lo libera: lo obliga a reportarlo por la app y conservarlo hasta el relevo.
- **Traspaso.** Solo se entiende hecho con el código confirmado en la app. Entregar un paquete sin
  código no traslada la responsabilidad.
- **Cancelación tardía del cliente.** Queda autorizado a disponer del contenido, con la excepción de
  la categoría que se decida en D12.
- **Abuso del botón de percance.** Las cancelaciones quedan registradas con su descripción y se
  revisan; el piloto no aplica sanciones automáticas, pero el registro existe desde el primer día.

**T&C del cliente** — **no existen todavía**. Hoy solo hay documento para el repartidor. Esto los hace
necesarios, y como mínimo deben cubrir:

- **Renuncia al encargo por cancelación tardía.** Redactada como una cesión voluntaria, aceptada en el
  momento de cancelar y con registro de esa aceptación —no basta con que esté en un PDF que nadie abre.
- **Tarifa devengada** desde el recojo.
- **Qué no se puede mandar.** Lo prohibido, lo peligroso y lo ilícito. Una cláusula que permite al
  repartidor quedarse con el contenido obliga a cerrar antes qué puede haber dentro.
- **Aceptación registrada**, con fecha y versión del documento, en la cuenta del cliente.

Ninguna de estas cláusulas es opcional para poder implementar la fase 4c.
