# Plan 99 — Notificaciones push completas (2026-11-15)

Pedido del dueño: todas las notificaciones propuestas, también las promocionales,
**prendidas por defecto** y con forma de apagarlas.

## Categorías

| Categoría | Se puede apagar | Canal Android | Ejemplos |
|---|---|---|---|
| `pedidos` | No (pedido o cuenta) | `mandaditos` | ofertas, asignación, cancelación, sesión, turno iniciado |
| `chat` | Sí | `mandaditos-chat` | mensaje nuevo |
| `recordatorios` | Sí | `mandaditos-recordatorios` | calificar, pagar, poner destino, subir tarifa, resumen de ganancias, turno por vencer |
| `promociones` | Sí | `mandaditos-promociones` (sin sonido) | promo nueva, promo del día, último uso, carrito abandonado |

`categoriaDe(type)` decide la categoría. Sin fila en `notification_preferences`
todo está prendido. Ley 29733 y Play recomiendan opt-in para marketing; el dueño
eligió opt-out con interruptor visible en el perfil.

**Canales:** un push a un canal que el teléfono no creó no se muestra. La app
manda en `/push/register` los canales que creó (`push_tokens.channels`) y el
servidor cae a `mandaditos` si falta el nuevo. Por eso funciona con builds viejas.

## Frenos de las promocionales
- Una por persona cada 24 h (`PUSH_PROMO_PER_DAY`).
- Solo de 9 a 21 h de Lima (`PUSH_PROMO_FROM_HOUR` / `PUSH_PROMO_TO_HOUR`).
- Deduplicación por clave (`OpcionesPush.clave` + `cadaMinutos`) en `notification_log`, purgada a los 45 días.

## Avisos nuevos
- Cliente: `review_reminder` (1–6 h tras entregar), `courier_destination_reminder`
  (7 min sin destino), `payment_reminder`, `fee_raise_reminder` (mitad del TTL sin
  ofertas), `merchant_delay`, `promo_new`, `promo_today`, `promo_last_use`,
  `cart_reminder` (local en el teléfono, 2 h).
- Repartidor: `driver_offline`, `bid_expired`, `fee_changed`, `shift_started`,
  `shift_ending` (30 min antes), `shift_expired`, `earnings_summary` (22 h).
- Comercio (app + Web Push del panel): `merchant_review`, `merchant_order_delivered`,
  `merchant_ready_unpicked` (15 min), `merchant_payment_disconnected`,
  `merchant_promo_sold_out`, `merchant_promo_ending`.
- Admin: `admin_claim_new`, `admin_account_deletion`, `admin_merchant_payment_disconnected`.

Barrido: `services/recordatorios.ts` (cada 60 s). Promos: `services/promoAvisos.ts`.

## Calificar al local
La ruta vieja `POST /merchant/:merchantId/orders/:orderId/review` estaba detrás de
`requireMerchantMember`: ningún cliente podía usarla. La reemplazan
`POST /orders/:id/merchant-review` (solo el dueño, pedido entregado, 409 si repite)
y `GET /orders/:id/reviews-status`. `GET /merchants/:id` trae `ratingAvg` y `ratingCount`.

## Web Push del panel
Claves VAPID en Railway: `WEB_PUSH_VAPID_PUBLIC_KEY`, `WEB_PUSH_VAPID_PRIVATE_KEY`,
`WEB_PUSH_SUBJECT` (`mailto:` o URL). Sin ellas queda apagado y el panel sigue con
el aviso de la pestaña abierta (spec 008). Generarlas: `npx web-push generate-vapid-keys`.
Panel: spec 010, `public/sw-avisos.js`, `lib/web-push.ts`.

## Migración
`99_notificaciones.sql`. Pruebas: `test/notificaciones.test.ts`.
