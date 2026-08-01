# Ciclo 18 — Historial solo completadas: cancelación audita y borra

**Depende de:** Ciclo 17 (método de pago en la orden) y del flujo de estados del backend.

## Motivo

El historial (Mis Mandados + Perfil) mezclaba pedidos cancelados con completados, y el cliente no tenía forma
de distinguir qué pagó. Al cancelar, además, se "reembolsaba" un pago que en realidad nunca existió: sin
gateway (TAYPI en standby, RUC 10 no pasa KYB) el cobro es externo entre repartidor y receptor, así que no hay
nada que devolver.

Regla nueva: **el historial solo muestra pedidos `COMPLETED_CONFIRMED`**. Cancelar una orden la saca de la
vista **y de la base de datos**, dejando un snapshot en una tabla de auditoría para no perder la trazabilidad.

## Cancelación: auditar → avisar → borrar

`PUT /orders/:id/status` con `CANCELLED`:

1. **Audita**: inserta en `order_audit` un snapshot JSONB de la fila completa de la orden, con
   `action = 'ORDER_CANCELLED'` y `cancelled_by` (el usuario que canceló).
2. **Avisa**: notifica al repartidor asignado (push `order_cancelled`) y emite `order:deleted` por socket a la
   room `order:{id}` (contrato nuevo, ver abajo).
3. **Borra**: `DELETE FROM orders` — `payments` y `deliveries` caen por `ON DELETE CASCADE`.

`COMPLETED_CONFIRMED` también archiva snapshot (`action = 'ORDER_COMPLETED'`) y captura el payment: lo que sí
queda en el historial queda auditado.

### Migración `10_cancel_audit.sql`

```sql
CREATE TABLE order_audit (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  order_id UUID NOT NULL,
  client_id UUID NOT NULL,
  driver_id UUID,
  action VARCHAR(30) NOT NULL CHECK (action IN ('ORDER_CANCELLED', 'ORDER_COMPLETED')),
  snapshot JSONB NOT NULL,          -- fila completa de orders al momento del cierre
  cancelled_by UUID,                -- usuario que canceló (solo ORDER_CANCELLED)
  created_at TIMESTAMP DEFAULT now()
);
-- índices por order_id, client_id y created_at
```

Las FKs `payments_order_id_fkey` y `deliveries_order_id_fkey` se recrearon con `ON DELETE CASCADE`
(originalmente no tenían regla y el borrado fallaba con la orden cancelada).

## Contrato socket: `order:deleted`

| Evento | Payload | Para |
|---|---|---|
| `order:deleted` | `{ orderId }` | Room `order:{id}` |

- `backend/src/ws/events.ts` y `mobile/src/ws/types.ts` se mantienen **sincronizados** (mismo evento, misma forma).
- Cliente: `useTrackingSocket({ onOrderDeleted })` — `TrackingScreen` navega a Mis Mandados si su orden
  desaparece; el driver (`ActiveDeliveryScreen`) limpia `activeOrder` y vuelve a Home.

## Cambios en el cliente

| Archivo | Cambio |
|---|---|
| `orderStore.ts` | `updateOrderStatus` remueve la orden si `CANCELLED`; nueva acción `removeOrder` |
| `useTrackingSocket.ts` | opción `onOrderDeleted` |
| `TrackingScreen.tsx` | cancel OK → navega a Mis Mandados; guard si la orden pedida ya no existe |
| `ActiveDeliveryScreen.tsx` | `order:deleted` → limpia orden activa + Home |
| `MyErrandsScreen.tsx` | fuera el badge rojo "Pago pendiente" (sin gateway nunca se paga en app) |
| `ProfileScreen.tsx` | historial = `orders.filter(o => o.status === 'COMPLETED_CONFIRMED')` |

## Ajustes de la misma tanda

- **`PUT /orders/:id/fee`**: la ruta estaba registrada como `PATCH` y la app la llamaba con `PUT` → 404 en
  cada ajuste de tarifa. Se alineó el backend con el verbo que usa toda la app.
- **Tarifa editable a mano** (TrackingScreen): el monto central pasó de texto fijo a `TextInput` — se valida
  rango (1–50), se redondea a múltiplo de 0.50 y se envía al blur/done; si es inválido revierte. El stepper
  sigue, ahora **indicando el incremento** (`−0.50` / `+0.50` bajo el icono).
- **Scroll en TrackingScreen**: la pantalla estaba envuelta en un `View` rígido; ahora es `ScrollView`
  (contenido: mapa + steps + contacto + detalle + tarifa + botones se desbordaba en pantallas chicas).

## Verificación

- `npx tsc --noEmit` limpio en backend y mobile.
- `order_audit` y CASCADE verificados en Supabase (`confdeltype='c'` en ambas FKs).
- Manual: crear pedido → cancelar → desaparece de Mis Mandados, Perfil y BD; `order_audit` guarda
  `ORDER_CANCELLED`; completar uno → queda en historial con `ORDER_COMPLETED` auditado.
