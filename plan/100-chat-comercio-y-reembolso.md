# Plan 100 — Chat cliente ↔ local y estado del reembolso (2026-11-15)

## Problema
El cliente de un pedido de comida cancelado solo recibía un push al crearse la
devolución. No tenía dónde ver si se la hicieron ni con quién hablar: un "¿y mi
plata?" sin respuesta termina en reclamo.

## Decisiones del dueño
- **El chat con el local NO es de punta a punta.** Lo atiende todo el equipo del
  local desde el panel y soporte lo lee si hay un reclamo. La política de
  privacidad lo dice. (El chat con el repartidor sigue siendo E2EE.)
- **Ventana:** abierto mientras el pedido vive; cerrado el pedido, abierto
  mientras haya un reembolso sin terminar, y 24 h después del último reembolso
  terminado (o del cierre, si no hubo). `MERCHANT_CHAT_HOURS_AFTER`.
- **La captura de la devolución va sola al chat** cuando el local la sube por el
  panel (`registrarComprobanteDevolucion` → `publicarComprobanteDevolucion`).

## Backend
- Migración `100_chat_comercio_y_reembolsos.sql`: `orders.closed_at` y
  `refunds.completed_at` (los ponen triggers, sea cual sea el camino) y
  `merchant_chat_messages` (con `refund_id` para la captura).
- `services/chatComercio.ts` (`cierreDelChat` es pura y está probada).
- Rutas (`routes/chatComercio.ts`): `GET/POST /orders/:id/merchant-chat`,
  `PUT …/read`; `GET /merchant/:id/chats`, `GET/POST /merchant/:id/chats/:orderId`, `PUT …/read`.
- Comprobante: `GET /orders/:id/refunds/:refundId/proof` (cliente dueño) y
  `GET /merchant/:id/refunds/:refundId/proof` (local).
- `GET /orders` trae `refundStatus` y `merchantChatUnread`.
- Socket `merchant-chat:message` a `user:<cliente>` y `merchant:<local>`; push
  `merchant_chat_message` (categoría chat, también Web Push del panel).
- Se guarda 2 años (`DIAS_CHAT_COMERCIO`, plazo del Libro de Reclamaciones) y se purga a diario.

## App
- Seguimiento de Courier: tarjeta "Tu reembolso" (monto, medio, estado, fechas,
  comprobante) y botón "Hablar con <local>" con no leídos.
- `ChatLocalScreen` (texto plano, avisa que no es E2EE; muestra la captura).
- El push `refund` abre el seguimiento; `merchant_chat_message`, el chat.

## Panel (spec 012)
Sección "Chat": bandeja con no leídos y devolución pendiente, conversación en
vivo, captura de la devolución.

Pruebas: `test/chatComercio.test.ts`; panel `__tests__/chat-clientes.test.ts`.
