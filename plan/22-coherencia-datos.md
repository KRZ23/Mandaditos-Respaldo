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
| 2 | No se validan las transiciones de estado | 📋 Pendiente |
| 3 | `payments.status` no refleja lo que hace Stripe | 📋 Pendiente |
| 4 | `orders.payment_status` y `payments.status` se contradicen | 📋 Pendiente |
| 5 | `deliveries` nunca avanza de `ASSIGNED` | 📋 Pendiente |
| 6 | `picked_up_at` mide llegar, no recoger | 📋 Pendiente |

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
