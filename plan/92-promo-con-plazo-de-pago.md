# Plan 92 — La promoción se reserva 10 minutos para pagar

2026-11-04. **Estado: implementado** (backend probado contra la base local; la app compila, falta verla en el simulador con un comercio con cobro). Falta aplicar la migración 87 al desplegar (la aplica sola el pre-deploy de Railway). Ver también el [plan 91](91-pedidos-independientes.md)
(Courier sin tope de pedidos).

## Qué pidió el dueño

Un pedido de Courier con promoción que no se paga en **10 minutos** pierde la promoción
automáticamente. Mientras corre el plazo, el cliente ve un aviso: *"Paga en los próximos 10 minutos para
mantener la promoción"*. Al vencer, le llega una notificación esté donde esté: *"La promoción venció"*.

## Por qué

Courier no tiene tope de pedidos (plan 91) y un pedido sin pagar **ya quema un cupo**:
`bloquearYCanjearPromo` (`services/merchantOrders.ts`) inserta en `promo_redemptions` al crear el
pedido, y el cupo se cuenta con todo lo que no está `CANCELLED`. Sin plazo, un pedido abandonado retiene el
cupo hasta que vence solo a los 35 min (`SIN_PAGO_TTL_MINUTES`); unos cuantos agotan una promoción
limitada sin comprar nada.

## Cómo funciona hoy (verificado)

- La promo se aplica **por ítem** al crear el pedido (`aplicarPromo`): cada línea guarda su precio con
  descuento y una foto de la promo. El total va a `merchant_charges` (`items_subtotal`,
  `discount_amount`, `charged_amount`).
- **Yape** cobra en el acto con el monto de `merchant_charges`.
- **Checkout Pro** crea una preferencia con el monto fijo y vence a los 30 min
  (`mpConfig.checkoutTtlMinutes`).
- **QR manual**: el cliente paga desde su app de Yape y sube la captura (`awaiting_confirmation`).
- El webhook **compara lo pagado con `charged_amount`**: si es menos, el pago queda `ignored`
  (`cobroComercio.ts`, línea ~129).
- `barrerComerciosSinPagar` (`orderSweep`) pregunta a Mercado Pago una última vez
  (`conciliarPedido({ forzar: true })`) antes de cancelar, y no toca lo que tiene captura subida.

## El riesgo a cerrar

Si a los 10 min se quita la promo y sube `charged_amount`, un pago de **Checkout Pro** con el monto viejo
que se completa justo después llega por debajo de lo esperado y queda `ignored`: **el cliente pagó, el
dinero está en la cuenta del comercio y el pedido vence sin pagar**. Hoy no hay reembolso automático para
ese caso. Cada decisión de abajo existe para que eso no pueda pasar.

## Decisiones

- **D1. El plazo.** `promo_pay_deadline = created_at + PROMO_PAY_MINUTES` (10, variable de entorno), en el
  pedido. Solo en pedidos con al menos una promo aplicada.
- **D2. Pagar a tiempo = empezar a pagar antes del plazo, con 5 min de gracia** (`PROMO_PAY_GRACE_MINUTES`).
  No se puede saber cuándo el navegador *carga* la página de Mercado Pago; el disparador es cuando la app
  **pide** el cobro. La gracia se da **una sola vez, desde el primer intento** (`promo_pay_started_at`): si
  no, reabrir el link alargaría la promo sin fin. Peor caso: 15 min de promo reservada, lejos de los 35.
  - **Checkout Pro (tarjeta)**: pedir el link antes del plazo reserva la promo hasta `inicio + 5 min`, y la
    preferencia **vence exactamente ahí**: Mercado Pago no deja pagar el monto viejo después.
  - **Yape (token)**: cobro en segundos; si el pedido de cobro entra antes del plazo, vale.
  - **QR del comercio**: abrir la pantalla del QR (`GET /payments/config`) antes del plazo da 5 min para
    **subir la captura**. Con captura subida a tiempo la promo se mantiene aunque el comercio confirme
    después. La pantalla del QR actualiza el monto en vivo al vencer, para que nadie yapee el viejo.
- **D3. Al vencer, quitar la promo y seguir, no cancelar.** El pedido sigue vivo con el precio completo: se
  recalculan los ítems sin promo, `discount_amount = 0`, `charged_amount` nuevo, y se borra su fila de
  `promo_redemptions` (el cupo vuelve). El cliente decide si paga el precio completo o cancela; el plazo
  general de 35 min sigue igual.
- **D4. Antes de quitarla, preguntar a Mercado Pago** (igual que el barrido de los 35 min). Si ya está
  aprobado, se marca pagado con la promo y no se toca nada.
- **D5. Red por si igual se cuela un pago viejo.** En el webhook, un pago aprobado por el **monto con
  promo** de un pedido que la perdió hace menos de unos minutos se acepta como pagado con promo (se
  reinstala el canje si hay cupo). Si ya no hay cupo, se acepta igual y el descuento lo absorbe la
  plataforma (`borne_by = 'PLATFORM'`, como un reembolso parcial). La regla de fondo: **un pago aprobado
  nunca queda `ignored` por culpa de nuestro plazo**.
- **D6. Avisos.**
  - Pantalla de pago (`CourierPaymentScreen` / `CheckoutScreen`): franja con cuenta regresiva
    *"Paga en los próximos 9:41 para mantener la promoción"*.
  - Al vencer: push *"La promoción venció. Tu pedido ahora cuesta S/ X"* + evento de socket
    `merchant:order:promo-expired` para que la pantalla de pago actualice el monto en el acto, y el aviso
    in-app por `notify.warning` (ciclo 32) si la app está abierta.
  - **Nunca se cobra el monto nuevo sin que se haya visto**: la pantalla de pago vuelve a leer el monto
    antes de cobrar (Yape) o de abrir Checkout Pro.

## Cambios

### Backend

1. Migración nueva (siguiente número): `orders.promo_pay_deadline timestamptz` y
   `orders.promo_expired_at timestamptz`.
2. `checkoutMerchant`: con promo aplicada, poner `promo_pay_deadline`.
3. `routes/payments.ts`: la preferencia de Checkout Pro vence en `min(TTL, promo_pay_deadline)`.
4. `services/promoPlazo.ts`: `quitarPromoVencida(orderId)` en una transacción (lock del pedido): recalcula
   ítems y `merchant_charges`, borra `promo_redemptions`, pone `promo_expired_at`, audita
   (`PROMO_EXPIRED`) y avisa (push + socket).
5. `orderSweep`: barrido cada 15 s de pedidos con promo, sin pagar, sin captura, con el plazo vencido →
   `conciliarPedido({ forzar: true })` → si sigue sin pagar, `quitarPromoVencida`.
6. `cobroComercio.ts` (webhook): D5.
7. `GET /payments/:orderId/status` y la respuesta del checkout: `promoPayDeadline` y el monto vigente.

### App

1. Pantalla de pago: franja con cuenta regresiva desde `promoPayDeadline`, y al llegar a cero vuelve a leer
   el monto.
2. Escuchar `merchant:order:promo-expired` y la push `promo_expired`: `notify.warning` y, al tocarla, abrir
   la pantalla de pago de ese pedido.
3. Antes de cobrar con Yape o abrir Checkout Pro, releer el monto (D6).

### Pruebas

- Pagar a los 9 min → conserva la promo. Sin pagar a los 10 → pierde la promo, el cupo vuelve, monto
  completo, push enviada.
- Captura de QR subida a los 9 min y confirmada a los 15 → conserva la promo.
- Checkout Pro: la preferencia vence en el plazo. Pago aprobado justo antes del barrido → `conciliar` lo
  ve y no se quita.
- Webhook de un pago viejo por el monto con promo después de quitarla → se acepta (D5), nunca `ignored`.
- Promo agotada: el cupo liberado lo puede usar otro cliente.

## Decidido (2026-11-04)

- 10 min de plazo y 5 de gracia para todos los medios, con el disparador de D2.
- **Solo se quitan las promos con cupo limitado** (`max_redemptions` no nulo): son las que se acaparan.
  Las ilimitadas no le quitan nada a nadie y se quedan.

**Necesita build de la app** (aviso y cuenta regresiva). El backend solo con el barrido ya libera cupos.
