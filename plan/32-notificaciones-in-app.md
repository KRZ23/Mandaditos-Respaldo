# Ciclo 32 — Notificaciones in-app de estados, ofertas y chat

**Depende de:** Ciclo 29 (el canal único de avisos ya existe) y los eventos de socket del ciclo 27.

> **ESTADO: IMPLEMENTADO** (solo toasts).

## Qué había

Los errores ya avisaban por el canal único del ciclo 29 (`notify.*` + `FeedbackOverlay`). Pero los
eventos de socket eran **mudos**, y con ellos el usuario se enteraba de lo importante solo si estaba
mirando el lugar correcto:

| Evento | Qué pasaba | Problema |
|---|---|---|
| `bid:accepted` | Navegaba a la entrega sin decir nada | El repartidor no sabía por qué cambió de pantalla |
| `bid:rejected` | Pintaba el resultado en la tarjeta de la lista | Si no estaba en la lista, no se enteraba |
| `order:status` (en camino, entregado) | Solo movía la pantalla de seguimiento | Había que tenerla abierta |
| `bid:new` | La oferta aparecía en la lista de la espera | Silenciosa si no estaba mirando |
| `order:deleted` | Sacaba el pedido de las listas | Silencioso |
| `chat:message` | Solo movía el badge de no leídos | Nadie lo veía con la app en primer plano |

## Lo que se hizo

### 1. `hooks/useAppNotifications.ts` — el socket habla

Escucha global montada en `NotificationGate` (una sola vez, junto a `useChatSocket`). Traduce los
eventos a `notify.*`, siempre por el canal claymorphism del ciclo 29:

| Evento | Rol | Aviso |
|---|---|---|
| `order:status` → `ASSIGNED` | cliente | Repartidor asignado |
| `order:status` → `IN_TRANSIT` | cliente | Repartidor en camino |
| `order:status` → `DELIVERED` | cliente | Mandado entregado — confirmar |
| `bid:new` | cliente | Nueva oferta (con el monto) |
| `order:deleted` | cliente | Mandado cancelado |
| `bid:accepted` | repartidor | ¡Te eligieron! |
| `bid:rejected` | repartidor | Motivo: otro elegido / venció / ocupado |
| `order:deleted` | repartidor | **Solo** si es la entrega en curso |

El repartidor **no** recibe `order:status`: no entra en la room del pedido, así que no hay avisos de
estado que montar de su lado.

### 2. Toast de chat en `useChatSocket`

El mensaje entrante avisa, pero solo cuando el aviso tiene sentido:

- **Nunca un eco propio** (burbuja optimista → canónica).
- **Con el chat abierto no**: el mensaje ya se está viendo.
- **En segundo plano no**: ahí manda el push; el toast se quedaría para cuando la app vuelva.
- **Reentregas del socket no**: si el mensaje ya está en el store, no hay noticia que dar.
- **El texto nunca se descifra para un aviso** (E2EE): el toast dice "Nuevo mensaje" + el id corto
  del mandado, que es lo único que se necesita para decidir si abrir.

### 3. Por qué toasts y no un centro

Decisión de alcance: **solo toasts**. El `FeedbackOverlay` ya tiene el estilo, la cola, el límite de
tres a la vez y la deduplicación. Un centro de notificaciones con campana e historial sería UI y
persistencia nuevas para algo que la franja resuelve. Si un día se quiere, `feedbackStore` ya guarda
la lista; solo faltaría la pantalla y el badge.

## Lo que sigue en silencio, a propósito

| Evento | Por qué no avisa |
|---|---|
| `order:new` (repartidor) | La lista de disponibles lo muestra; un toast por mandado nuevo sería ruido constante |
| `order:taken` (repartidor) | Los disponibles salen solos de la lista |
| `order:fee` | Cambio de tarifa durante la espera; la pantalla ya lo refleja |
| `driver:offline` | Ya avisa en `HomeScreen` del repartidor (ciclo 24); duplicarlo apilaría |
| `bid:gone` (cliente) | La lista de la espera ya quita la fila |
| `ARRIVED_TO_PICKUP` / `PICKED_UP` | Estados intermedios; el seguimiento los muestra por pasos |

## Pendiente

- Centro de notificaciones con historial persistido (descartado en el alcance; ver arriba).
- Los toasts anuncian el texto por accesibilidad (`AccessibilityInfo`), pero no tienen acción de
  navegar al tocarlos: abrir el pedido desde el aviso requeriría que la franja sepa a dónde ir.
