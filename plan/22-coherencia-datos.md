# Ciclo 22 — Coherencia del flujo de datos

> **ESTADO: en curso.** Auditoría de contradicciones entre lo que el código dice
> y lo que la base guarda, hecha contra la base real de producción.
>
> Se corrigen de uno en uno, cada uno con su commit. Esta es la lista y su
> estado.

**Depende de:** Ciclo 18 (cancelación borra la orden), Ciclo 19 (modelo de
recojo), Ciclo 21 (standby de tarjeta).

## Cómo salió esta lista

Revisando por qué el pago con tarjeta no llegaba al repartidor apareció un
patrón: hay varios sitios donde el nombre de un campo, o su valor, no describe
lo que realmente pasó. La auditoría se hizo consultando la base real, no
leyendo el código: cada punto de abajo tiene evidencia en datos.

| # | Problema | Estado |
|---|---|---|
| 1 | `PUT /orders/:id/delivery-status` sin autorización | ✅ Corregido |
| 2 | No se validan las transiciones de estado | ✅ Corregido |
| 3 | `payments.status` no refleja lo que hace Stripe | ✅ Corregido |
| 4 | `orders.payment_status` y `payments.status` se contradicen | ✅ Corregido |
| 5 | `deliveries` nunca avanza de `ASSIGNED` | ✅ Corregido (con el punto 2) |
| 6 | `picked_up_at` mide llegar, no recoger | ✅ Corregido |

### Lo que está bien y no hay que tocar

El **data warehouse**. Tiene 35 filas en `fact_pedidos` contra 10 pedidos vivos
en `orders`, lo que a primera vista parece duplicación. No lo es: las 25 de
diferencia son pedidos borrados por la cancelación del ciclo 18, y **todas están
marcadas `fue_cancelado = true`**. El DW conserva la historia que el OLTP borra
y la etiqueta correctamente, que es exactamente lo que debe hacer.

---

## 1 — `PUT /orders/:id/delivery-status` sin autorización ✅

**El problema.** La ruta llevaba solo `requireAuth`:

```ts
router.put('/orders/:id/delivery-status', requireAuth, async (req, res) => {
  const { status } = z.object({ status: z.string().min(1) }).parse(req.body)
  await query('UPDATE orders SET status = $1 WHERE id = $2', [orderStatus, req.params.id])
  await query('UPDATE deliveries SET status = $1 WHERE order_id = $2', [status, req.params.id])
```

Ni comprobaba que quien llamaba fuera el repartidor asignado, ni que fuera
repartidor siquiera. Con un id de pedido, cualquier usuario con sesión —incluido
un cliente— podía marcar como entregado el mandado de otra persona, o
retrocederlo a `ASSIGNED`.

**Lo que lo delata como olvido y no como decisión:** `POST /offline/sync` hace
exactamente lo contrario. Ese camino sí valida, y lleva escrito por qué:

> Solo el repartidor asignado puede mover el pedido. El UPDATE de `deliveries`
> ya filtraba por `driver_id`, pero los de `orders` no: un evento offline con un
> orderId ajeno cambiaba el pedido de otro.

O sea: el agujero ya se había encontrado y cerrado en el camino offline, y el
online se quedó sin la corrección. Dos rutas que hacen lo mismo, una arreglada y
la otra no.

**La corrección.** Se replica el patrón de `offline.ts`: `requireRole('DRIVER')`
en la ruta, comprobación de que la entrega es suya antes de tocar nada, y
`AND driver_id = $n` en cada UPDATE como segunda barrera.

```ts
const assigned = await query(
  'SELECT 1 FROM deliveries WHERE order_id = $1 AND driver_id = $2',
  [req.params.id, req.user!.userId]
)
if (assigned.length === 0) {
  res.status(403).json({ error: 'Not your delivery' })
  return
}
```

**De paso, `GET /orders/available`.** El mismo tipo de olvido: sin
`requireRole`, cualquier cliente con sesión podía listar los pedidos pendientes
de todos los demás, con sus direcciones de recojo y entrega. Es la bolsa de
trabajo de los repartidores y solo su pantalla la consume, así que restringirla
no cambia nada del funcionamiento.

**Lo que se revisó y está bien:**

- `GET /orders/:id` — valida dueño, repartidor asignado, pedido sin asignar o
  admin.
- `POST /orders/:id/driver-location` — escribe con `req.user.userId` como
  `driver_id` e ignora el `:id` de la ruta, así que no hay forma de escribir
  posición ajena. El `:id` en la URL es decorativo y confunde, pero no es un
  agujero.
- `PUT /orders/:id/status` y `PUT /orders/:id/fee` — ambas comprueban
  `client_id`.

---

## 2 — Sin validación de transiciones ✅

**El problema, en dos partes.**

Primero, el body no se validaba: `z.object({ status: z.string().min(1) })`.
Cualquier texto entraba y quedaba guardado como estado del pedido.

Segundo, ninguna de las dos rutas que mueven el estado leía el estado actual
antes de escribir el nuevo. Un pedido podía saltar de `ASSIGNED` a
`COMPLETED_CONFIRMED` —capturando el pago— sin que nadie lo recogiera ni lo
entregara. Y pasó: el pedido `ad5c538a` de la base quedó así.

| orden | entrega | delivered_at |
|---|---|---|
| `COMPLETED_CONFIRMED` | `ASSIGNED` | `NULL` |

**La causa de que nunca hubiera un `DELIVERED`.** Al validar apareció por qué el
punto 5 pasaba: en `ActiveDeliveryScreen`, cada botón del repartidor reportaba
el estado **en el que ya estaba**, no al que pasaba. La lista estaba corrida una
posición:

```ts
// antes — el estado va corrido; ningún botón avanza nada
{ status: 'ASSIGNED',          label: 'Llegué al punto de recojo' },
{ status: 'ARRIVED_TO_PICKUP', label: 'Encargo recogido, en camino' },
{ status: 'IN_TRANSIT',        label: 'Encargo entregado' },
```

"Llegué al punto de recojo" mandaba `ASSIGNED`, que es donde el pedido ya
estaba. Ninguno de los tres botones hacía avanzar nada, y **`DELIVERED` no se
enviaba nunca**. De ahí los datos del punto 5: las cuatro entregas de la base en
`ASSIGNED`, con `picked_up_at` y `delivered_at` en NULL.

Las etiquetas siempre describieron bien la acción; el estado que viajaba era el
equivocado. Corregirlo era condición para poder validar: exigir `DELIVERED`
antes de `COMPLETED_CONFIRMED` sobre el flujo roto habría dejado los pedidos sin
forma de cerrarse.

**La corrección.** `backend/src/config/orderStatus.ts`, fuente única de qué
puede seguir a qué:

```
PENDING_ASSIGNMENT → ASSIGNED | CANCELLED
ASSIGNED           → PICKED_UP | CANCELLED
PICKED_UP          → IN_TRANSIT
IN_TRANSIT         → DELIVERED
DELIVERED          → COMPLETED_CONFIRMED
COMPLETED_CONFIRMED, CANCELLED → (terminales)
```

Dos decisiones que conviene no revertir sin pensarlo:

- **Repetir el estado actual se acepta.** La cola offline reenvía eventos que
  pudieron aplicarse ya; si marcar `DELIVERED` dos veces diera error, el evento
  se quedaría reintentando algo que en realidad está hecho.
- **Cancelar solo hasta `ASSIGNED`.** De `PICKED_UP` en adelante el repartidor
  ya invirtió el viaje: anularlo ahí es una disputa, no un cambio de estado.

Se aplica en los tres caminos que mueven el estado —`PUT /orders/:id/status`,
`PUT /orders/:id/delivery-status` y `POST /offline/sync`—. Los dos primeros
responden `409`; el offline descarta en silencio, porque son eventos viejos de
una cola drenándose y el pedido pudo avanzar por otro lado mientras el
repartidor estaba sin señal.

`PUT /orders/:id/status` además pasa a aceptar solo lo que el cliente decide de
verdad: `COMPLETED_CONFIRMED` y `CANCELLED`.

**El pedido `ad5c538a` se deja como está.** Corregirlo a mano borraría la
evidencia de que esto ocurrió, y es un dato histórico útil.

---

## 3 — `payments.status` describía un ciclo que no existe ✅

**El problema.** Los tres valores venían del ciclo de vida de un pago con
tarjeta en Stripe —autorizar, capturar, reembolsar—, y ninguno de los tres pasos
ocurre acá:

- **`AUTHORIZED`** — Stripe Checkout se crea con `mode: "payment"`, que cobra de
  una. Nunca hubo una autorización pendiente de captura. En la práctica el valor
  significaba "pedido creado y todavía sin pagar", y se quedaba ahí aunque el
  webhook ya hubiera confirmado el cobro: el pedido `32f8bc6c` tenía
  `orders.payment_status = 'paid'` y `payments.status = 'AUTHORIZED'` a la vez.
- **`CAPTURED`** — se escribe al confirmar la entrega y no captura nada en
  Stripe. Marca local con nombre de una operación que no ocurre.
- **`REFUNDED`** — no lo escribe ninguna ruta del backend; `git log -S` lo sitúa
  en una versión anterior. Había dos filas con ese valor y nadie devolvió dinero
  jamás.

Con la tarjeta en standby (ciclo 21), el 100% de los cobros son en mano. Lo
único que hace falta registrar es si el mandado se cobró.

**La corrección.** `17_estados_pago_reales.sql`:

| Antes | Ahora | Significa |
|---|---|---|
| `AUTHORIZED` | `PENDING` | El mandado existe y todavía no se pagó |
| `CAPTURED` | `PAID` | El cliente pagó: en mano al entregar, o por pasarela |
| `REFUNDED` | `VOIDED` | El mandado se canceló sin que hubiera cobro |

Mismo procedimiento que `15_rename_estados.sql`, y tres cuidados que importan:

1. **Las filas nuevas de `dim_estados_pago` se insertan antes que la migración
   de datos.** Si los datos migraran primero, `fn_sincronizar_pago` insertaría
   los códigos por su cuenta con categoría `DESCONOCIDO` y las métricas del DW
   quedarían fuera de toda categoría.
2. **Los códigos viejos se conservan en la dimensión.** `fact_pedidos` los
   referencia por clave; borrarlos partiría la serie histórica. Quedan con cero
   hechos y descripción "Histórico — modelo Stripe, previo al ciclo 22".
3. **El `CASE` del trigger mantiene los siete códigos.** Si una fila vieja
   reaparece desde un respaldo, tiene que seguir cayendo en su categoría.

Verificado después de aplicar: `PENDING` 7, `PAID` 1, `VOIDED` 2, y los hechos
del DW reasignados a los códigos nuevos conservando `PENDIENTE` / `PROCESADO` /
`RECHAZADO`.

**No toca el móvil.** La app nunca leyó `payments.status`; usa
`orders.payment_status`, que es la otra bandera — el punto 4.

**Deuda menor que queda:** la columna se sigue llamando `captured_at` aunque ya
no capture nada. Renombrarla obliga a tocar los sitios que la consultan y no
aporta lo suficiente para hacerlo ahora.

---

## 6 — `picked_up_at` medía llegar, no recoger ✅

**El problema.** El repartidor reporta dos momentos distintos —"Llegué al punto
de recojo" y "Encargo recogido, en camino"— pero `picked_up_at` se escribía en
el **primero**. Entre uno y otro está la espera en el punto: que le atiendan,
que le entreguen el paquete. Esa espera terminaba contada como tiempo de
entrega.

Dos métricas del DW quedaban corridas:

| Métrica | Fórmula | Medía en realidad |
|---|---|---|
| `tiempo_compra_min` | `picked_up_at − assigned_at` | asignación → **llegada** |
| `tiempo_entrega_min` | `delivered_at − picked_up_at` | **espera en el punto** + trayecto |

Y `tiempo_compra_min` ya llevaba un comentario del ciclo 19 afirmando que medía
"de asignación a RECOJO del encargo", que era justamente lo que no hacía.

**La corrección.** `18_llegada_vs_recojo.sql` agrega `deliveries.arrived_at`:

- `ARRIVED_TO_PICKUP` escribe `arrived_at` — llegó, todavía no tiene nada.
- `IN_TRANSIT` escribe `picked_up_at` — tiene el encargo y sale.

Con eso los dos cálculos del trigger pasan a medir lo que sus nombres afirman,
**sin tocar el trigger**: solo cambia cuándo se escribe cada marca. Y queda
registrada la espera en el punto (`picked_up_at − arrived_at`), que hasta ahora
no se medía en ninguna parte.

Se aplica en los dos caminos, online y `offline/sync`.

En la app, el paso `ARRIVED_TO_PICKUP` del indicador se etiquetaba "Recogido",
que describía el paso siguiente. Pasa a "En el punto".

**Los datos existentes no se reinterpretan.** Las cuatro entregas de la base
tienen `picked_up_at` en NULL —ninguna avanzó nunca, ver el punto 5—, así que no
hay histórico ambiguo que arreglar.

### Lo que se decidió NO hacer

`ARRIVED_TO_PICKUP` sigue mapeando al estado `PICKED_UP` de `orders`, así que el
pedido dice "recogido" cuando el repartidor recién llegó. Renombrarlo a
`AT_PICKUP` obligaría a otra migración de datos, tocar `dim_estados_pedido`, la
máquina de `orderStatus.ts`, los tipos del móvil y tres pantallas — y volvería a
partir la serie histórica como ya pasó en el ciclo 19.

El beneficio sería solo de nombre: el estado del pedido indica en qué etapa va,
no es una medición. Lo que sí se medía mal —los timestamps— ya quedó corregido.
Si algún día se renombra, va junto con el resto de estados, no suelto.

---

## 4 — Dos banderas de pago que se contradicen ✅

**El problema.** El mismo hecho —si el mandado está pagado— vivía en dos sitios
con dos escritores que no se ven entre sí:

| Columna | Quién la escribe | Quién la lee |
|---|---|---|
| `orders.payment_status` | Los webhooks de las pasarelas, **directo contra Supabase**, sin pasar por Express | La app, en cuatro sitios |
| `payments.status` | El backend Express, al confirmar la entrega | Nadie en la app |

Medido antes de corregir: **4 de 10 pedidos en desacuerdo**, y en las dos
direcciones.

| Pedido | `orders` | `payments` | Qué pasó |
|---|---|---|---|
| `32f8bc6c` | `paid` | `PENDING` | El webhook cobró; el backend nunca se enteró |
| `ad5c538a` | `pending` | `PAID` | El backend dio por cobrado; el webhook nunca dijo paid |
| `da47ca53`, `622c5fdd` | `pending` | `VOIDED` | Cancelados; `orders` se quedó diciendo "pendiente" |

**Por qué no se unificó en una sola columna.** Sería lo más limpio, pero obliga
a tocar las Edge Functions ya desplegadas y los cuatro sitios de la app que leen
`paymentStatus`. El problema real no es que haya dos columnas: es que nadie las
reconcilia y hay un escritor fuera del backend.

**La corrección.** Dos triggers en la base —donde ambos escritores confluyen—
que se propagan el valor:

```
PENDING ↔ pending    PAID ↔ paid    VOIDED ↔ failed
```

Da igual quién escriba: quedan coherentes siempre, incluso si mañana aparece
otro escritor. Tres detalles que sostienen esto:

- **`IS DISTINCT FROM` corta la recursión.** El trigger gemelo escribe de vuelta
  el mismo valor, ese UPDATE no cambia nada y no dispara otra vuelta. Probado en
  los dos sentidos sobre el pedido demo.
- **Un pago dado por cobrado no vuelve a "pendiente"** porque un webhook llegue
  tarde con otro valor. El dinero ya se recibió.
- **`VOIDED` cae en `failed`** porque `orders.payment_status` no tiene un valor
  propio para "anulado". No es exacto, pero un mandado cancelado se borra (ciclo
  18), así que esa fila casi nunca sobrevive para que la diferencia importe.

**Los que ya estaban en desacuerdo** se resolvieron con la regla: si cualquiera
de las dos afirma que se pagó, se pagó. Las dos son afirmaciones positivas de
sistemas distintos —el webhook confirma dinero real en la pasarela, el backend
confirma que el cliente dio la entrega por buena— y ninguna se inventa un cobro.
Al revés sí habría riesgo: dar por impago algo cobrado hace que el repartidor lo
cobre dos veces.

Verificado después de aplicar: cero desacuerdos en las 10 filas.

---

## Cierre

Los seis puntos corregidos. Lo que queda anotado como deuda consciente:

- `payments.captured_at` se sigue llamando así aunque ya no capture nada
  (punto 3).
- El estado `PICKED_UP` de `orders` sigue significando "llegó al punto", no
  "tiene el encargo" (punto 6). Si se renombra, va junto con el resto de
  estados, no suelto.
- Unificar las dos banderas de pago en una sola columna (punto 4), cuando toque
  rehacer las Edge Functions.
