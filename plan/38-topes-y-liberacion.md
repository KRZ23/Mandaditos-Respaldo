# Ciclo 38 — Ningún mandado se queda en el aire

**Depende de:** Ciclo 18 (cancelar audita y borra), Ciclo 22 (máquina de estados), Ciclo 27 (ofertas),
Ciclo 29 (avisos visibles), Ciclo 30 (purga con `pg_cron`)

> **ESTADO: planificado.** Nada implementado todavía.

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
3. El repartidor puede **soltar un mandado por un percance**, escribiendo qué le pasó.
4. Todo lo anterior alimenta el **DW**, para poder responder *cuánta demanda estamos perdiendo, dónde
   y a qué hora* — que es la pregunta que decide cuándo ampliar la flota.

Fuera de alcance: panel de administración, sanciones automáticas al repartidor, reasignación dirigida
(elegir a quién). Ver §7.

## 3. Modelo de datos

### 3.1 OLTP — `schema/31_liberacion_y_expiracion.sql`

**`orders`**

| columna | tipo | por qué |
|---|---|---|
| `published_at` | `TIMESTAMP NOT NULL DEFAULT now()` | El plazo se mide desde acá, no desde `created_at`: al volver a la bolsa el reloj **se reinicia**, o el mandado reasignado nacería medio vencido. |
| `released_count` | `SMALLINT NOT NULL DEFAULT 0` | Cuántas veces volvió a la bolsa. Corta el bucle (D5) y es una métrica por sí sola. |
| `cancel_reason_code` | `VARCHAR(40)` | Lo escribe la app en el **mismo `UPDATE`** que pone `CANCELLED`, para que el trigger del DW lo vea. Ver D7. |
| `cancel_notes` | `TEXT` | El texto libre del repartidor. `NULL` cuando cancela el sistema o el cliente. |

**`deliveries`** — hoy tiene `UNIQUE (order_id)`, que impide que un segundo repartidor tome un pedido
liberado. Se sustituye por un único **parcial**:

```sql
ALTER TABLE deliveries
  ADD COLUMN released_at    TIMESTAMP,
  ADD COLUMN release_reason VARCHAR(40),
  ADD COLUMN release_notes  TEXT;

ALTER TABLE deliveries DROP CONSTRAINT deliveries_order_id_unico;

CREATE UNIQUE INDEX deliveries_una_activa_por_pedido
    ON deliveries (order_id) WHERE released_at IS NULL;
```

Así se conserva **quién lo tuvo y por qué lo soltó** dentro de la propia tabla, y se sigue garantizando
una sola entrega viva por pedido. Borrar la fila habría perdido justo el dato que queremos auditar.

> **Consecuencia obligatoria:** las dos guardas de `driver_busy` (`services/bids.ts:195` y `:286`)
> deben añadir `AND d.released_at IS NULL`. Sin eso, el repartidor que soltó un mandado queda
> bloqueado igual y no hemos arreglado nada.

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

`es_perdida_de_demanda` es la columna que hace útil la dimensión: separa **"había trabajo y no había
quien lo hiciera"** (contratar) de **"el cliente cambió de idea"** (no contratar). `SIN_ELECCION` no
cuenta como pérdida: hubo repartidores dispuestos, fue el cliente quien no eligió. `DRIVER_INACTIVO`
sí, porque el mandado agotó sus reasignaciones sin que nadie lo llevara a cabo.

**`fact_pedidos`** gana tres columnas:

| columna | por qué |
|---|---|
| `motivo_cancelacion_key INTEGER` | FK a la dimensión. `NULL` si no se canceló. |
| `veces_reasignado SMALLINT DEFAULT 0` | Copia de `released_count`. Un mandado que pasó por tres manos antes de completarse es una señal distinta a uno que salió a la primera. |
| `minutos_hasta_cancelacion INTEGER` | `cancelado_at - published_at`. Con `SIN_OFERTAS`, mide **cuánto aguantó la demanda sin respuesta**. |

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

### Fase 2 — Máquina de estados y servicio de liberación
- `config/orderStatus.ts`: nueva transición `ASSIGNED → PENDING_ASSIGNMENT`, y `PICKED_UP`/
  `IN_TRANSIT → CANCELLED` **solo para el repartidor** (D4). `canTransition` deja de ser suficiente:
  pasa a haber una tabla por actor, o una función `canDriverCancel(status)` aparte.
- `services/orderRelease.ts` nuevo: `releaseDelivery(orderId, reason, notes)` y
  `expireOrder(orderId, reason)`, ambos dentro de `withTransaction`, con el mismo
  `pg_advisory_xact_lock` por repartidor que usa `acceptBid` —liberar y aceptar compiten por la misma
  fila—.
- Las dos guardas `driver_busy` con `AND d.released_at IS NULL`.

### Fase 3 — Barrido `services/orderSweep.ts`
**En Node, no en `pg_cron`**, por el criterio del proyecto: esto tiene que hablar por socket (avisar al
cliente, sacar el mandado de la lista de los repartidores, volver a publicarlo). `pg_cron` sigue siendo
para lo que solo toca datos. Intervalo de 60 s, `.unref()`, junto a `presence` y `bidSweep`.

Cada pasada, tres consultas:

1. **Pendientes vencidos** — `published_at < now() - ORDER_PENDING_TTL_MINUTES`. Motivo `SIN_OFERTAS`
   si no recibió ninguna oferta, `SIN_ELECCION` si las recibió y el cliente no eligió.
2. **Asignados muertos** — `ASSIGNED` sin `picked_up_at` y con `assigned_at` más viejo que
   `ASSIGNED_STALE_MINUTES`, **o** cuyo repartidor lleva `ASSIGNED_OFFLINE_GRACE_MINUTES` sin reportar
   posición (`driver_gps_track.updated_at`). Dos umbrales porque son dos historias distintas: el que
   desapareció se detecta rápido; al que sigue conectado se le da margen porque puede estar yendo.
3. **Agotados** — `released_count >= MAX_ORDER_RELEASES` al liberar: se cancela con
   `DRIVER_INACTIVO` en vez de volver a la bolsa.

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
- Repartidor suelta en `PICKED_UP` → el pedido se cancela, el texto queda en `order_audit`, el cliente
  recibe el aviso.
- Los dos pedidos de 18 días que ya existen quedan barridos en la primera pasada.

## 5. Valores

Todos en `config/orderLifetime.ts`, con `process.env` como en `nearby.ts`.

| constante | propuesto | razón |
|---|---|---|
| `ORDER_PENDING_TTL_MINUTES` | 15 | Con `BID_TTL_SECONDS = 120`, en 15 minutos caben siete rondas completas de oferta. Si en siete rondas nadie ofertó, no hay nadie. |
| `ASSIGNED_STALE_MINUTES` | 12 | Paita se cruza en menos de eso. Doce minutos sin llegar al recojo estando conectado es que no va. |
| `ASSIGNED_OFFLINE_GRACE_MINUTES` | 5 | Igual que `DRIVER_STALE_MINUTES`: si el sistema ya lo da por desconectado, su mandado no puede seguir reservado. |
| `MAX_ORDER_RELEASES` | 3 | A la cuarta, el problema es el mandado (dirección imposible, tarifa baja), no el repartidor. |
| `DRIVER_CANCEL_NOTES_MIN` / `MAX` | 10 / 500 | Ver fase 4. |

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
- **D4 — Después de recoger, el repartidor cancela pero el mandado NO vuelve a la bolsa.** Es la
  decisión menos evidente del ciclo. Un mandado en `PICKED_UP` tiene el paquete **físicamente en la
  moto de esa persona**: otro repartidor que fuera al origen no encontraría nada. Republicarlo sería
  mandar a alguien a un recado imposible. Así que en `ASSIGNED` vuelve a la bolsa, y en `PICKED_UP` o
  `IN_TRANSIT` se cancela con el motivo, se avisa al cliente y la devolución del paquete se coordina
  por fuera —el chat del pedido sigue vivo—. Es peor experiencia que una reasignación automática, pero
  es honesto, y desatasca el agujero §1.3 que hoy no tiene ninguna salida.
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

## 7. Lo que NO entra

- **Panel de administración.** Nada de esto necesita intervención humana para funcionar, pero cuando
  haya que revisar los abandonos de un repartidor concreto hará falta. Los datos quedan listos.
- **Sanciones automáticas.** Con 7 repartidores, apagar a alguien por dos cancelaciones es apagar el
  14% de la flota por un mal día. Se mide ahora, se decide después.
- **Reasignación dirigida** (ofrecérselo primero al que estaba más cerca). Vuelve a la bolsa como
  cualquier mandado nuevo.
- **Compensación al repartidor** que hizo el viaje al origen y se encontró con una cancelación del
  cliente. Depende del ciclo 21, que sigue en standby.
