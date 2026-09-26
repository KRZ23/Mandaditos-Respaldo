# Ciclo 45 — El cliente compra en el comercio y paga en la app

**Depende de:** Ciclo 44 (Courier: comercios, carta, pedidos), Ciclo 09 (Culqi)
**Ref:** `plan/09-pagos.md`, `plan/17-integracion-ui-marketplace.md`, `flujo_pagos_culqi.mmd`

El ciclo 44 dejó el backend de comercios en pie y las pantallas del módulo
Courier dibujadas con datos inventados. Este ciclo las conecta: lo que se ve en
la app es lo que el restaurante cargó en su panel, el carrito sobrevive a cerrar
la aplicación, y el pedido se paga con Culqi sin salir del módulo.

Y fija una regla que estaba difusa:

> **Se cobra dentro de la app solo en Courier.** Un mandado se acuerda y se
> cobra con el repartidor. La pasarela existe para la compra en el comercio.

---

## 1. Qué se paga y qué no

| Módulo | Qué se paga | Cómo |
|---|---|---|
| **Courier** | **Solo la comida.** La tarifa de reparto se paga en la puerta | Tarjeta, Yape o Plin dentro de la app, vía Culqi. O todo en efectivo al recibir |
| **Mandaditos** | El servicio de traslado | Fuera de la app, entre cliente y repartidor. El pedido solo **registra** el método elegido |

Consecuencias en el código:

- `POST /payments/checkout` responde **409 `pago_externo`** si la orden no es
  `order_kind = 'MERCHANT'`. Una app vieja que intente pagar un mandado se
  encuentra con una puerta cerrada, no con un cobro que el negocio no contempla.
- Se borraron `PaymentScreen` y `PaymentContext`, la ruta `Payment` del stack
  raíz y el `PaymentProvider` de `App.tsx`. Crear un mandado ya no abre pasarela:
  pasa directo a buscar repartidor.
- La UI de QR que vivía en `PaymentScreen` no se perdió: está en `CulqiPayment`,
  dentro del checkout de Courier, que es donde se usa. La anterior terminaba
  navegando a `ClientTabs → Home` y habría sacado al cliente del módulo.

---

## 2. El recorrido del cliente

```
CourierHome → Category → Merchant → Product → Cart → Checkout → [Culqi] → OrderSuccess
                  └──────── catálogo real ────────┘   └── carrito ──┘   └─ cobro ─┘
```

### Catálogo (`CategoryScreen`, `MerchantScreen`, `ProductScreen`)

Todo sale de la API. `ProductScreen` pide dos cosas en paralelo: la carta
(`GET /merchants/:id/menu`, que trae el precio ya promocionado, el precio de
lista tachado y `requiresAgeCheck`) y los grupos de opciones
(`GET /menu-items/:id/options`, que no viajan con la carta entera).

Los grupos se pintan según `minSelect`/`maxSelect` tal como el comercio los
cargó: `maxSelect === 1` es elección única, el resto multiselección con tope, y
`minSelect >= 1` marca el grupo obligatorio y preselecciona la primera opción.
La misma regla se valida antes de agregar al carrito, así el 409
`opcion_invalida` del backend se ve en la pantalla del producto y no al pagar.

### Carrito (`cartStore`)

Zustand con `persist` sobre AsyncStorage: cerrar la app no borra lo elegido. La
rehidratación es asíncrona, así que quien dependa del carrito tolera el instante
en que arranca vacío.

Decisiones que vale la pena recordar:

- **La línea se identifica por `cartItemKey`, no por el `id` del producto.** La
  clave mezcla producto + opciones + nota. "Hamburguesa sin cebolla" no es la
  misma línea que "hamburguesa", y borrar por `id` se llevaba las dos.
- **`price` es el unitario BASE.** Los recargos de las opciones los suma el
  store al calcular el subtotal. Mandar el precio ya sumado los cobraba dos veces.
- **El carrito es de un solo comercio.** Agregar algo de otro lo vacía.
- **Guarda `menuVersion`**, la versión de carta que vio. El checkout la manda y
  el servidor responde 409 `menu_changed` si los precios cambiaron mientras el
  cliente elegía. Si falta, el checkout lee la actual — pierde la protección,
  así que conviene que el catálogo siempre la informe.
- El reparto que muestra el carrito (`ESTIMATED_DELIVERY_FEE`) es una
  **referencia visual**, no algo que se cobre: el servidor lo estima al crear el
  pedido y el precio final sale de la oferta que el cliente acepte.

### Checkout (`CheckoutScreen`)

1. Dirección: se prellena con geocodificación inversa de la ubicación del
   dispositivo y queda editable; las coordenadas van del GPS. Si el permiso
   falló, avisa que el punto es aproximado.
2. `POST /merchants/:id/checkout` con `{itemId, quantity, note, options}` y
   **ningún importe**: los precios los pone el servidor.
3. Creado el pedido, se vacía el carrito — el pedido ya existe y no puede
   reenviarse.
4. Con tarjeta, Yape o Plin, la pantalla pasa a `CulqiPayment` **por el importe
   de la comida**. Con efectivo, directo a `OrderSuccess`: se paga todo en la puerta.

El resumen dice dos cosas y no una: *"Pagas ahora S/ 32.00"* y *"Reparto, al
recibir ~S/ 5.00"*. Es el split del ciclo 44 dicho en la pantalla.

Los rechazos de negocio se traducen por `code`, no por texto, y salen en ámbar
(advertencia), no en rojo:

| `code` | Qué se le dice al cliente |
|---|---|
| `menu_changed` | La carta cambió |
| `no_disponible` | El comercio ya no acepta pedidos |
| `fuera_de_radio` | Fuera del radio de reparto |
| `linea_no_vendible` | Un producto ya no está disponible |
| `opcion_invalida` | Revisa las opciones elegidas |
| `promo_agotada` | La promoción se agotó |

El backend no tiene nota de pedido, solo por línea. La nota del producto viaja
en su línea; la indicación general del checkout se cuelga de la primera, para
que la cocina la lea una vez y no repetida en cada plato.

---

## 3. El cobro

Detalle completo en `plan/09-pagos.md`. Lo que cambió acá:

- **El pedido de comercio nace `payment_status = 'pending'`.** Nacía `'paid'`
  antes de cobrar nada, así que `POST /payments/checkout` respondía 409 "La orden
  ya fue pagada" y ningún pedido llegaba nunca a cobrarse. Lo pasa a `'paid'` el
  webhook de Culqi. El efectivo también nace `'pending'`: se cobra en mano.
- **Se cobra la comida y solo la comida** (`merchant_charges.charged_amount`).
  Ver la sección siguiente.
- **Yape sin token cae al QR.** El cargo directo de Culqi exige un token de la
  SDK de Yape que la app no genera —solo tokenizamos tarjetas—, así que
  respondía 400 siempre.
- `CulqiPayment` recibe `method` y cubre los tres: formulario con tarjeta, QR
  con billetera.

### El pago partido en dos

El ciclo 44 lo fija y este ciclo lo implementa:

| Concepto | Dónde se registra | Quién cobra | Cuándo |
|---|---|---|---|
| **La comida** | `merchant_charges` | El comercio, por split | Prepago en la app, antes de encender la plancha |
| **La tarifa de reparto** | `payments` | El repartidor | En la puerta, efectivo o Yape directo |

Cobrar las dos cosas juntas haría que la plataforma le debiera dinero al
repartidor — que es justo lo que el ciclo 44 evita para no necesitar el ledger
del ciclo 21.

Cómo queda el ciclo de vida de `merchant_charges`:

1. `checkoutMerchant` la crea en `PENDING` con `items_subtotal`,
   `discount_amount`, `charged_amount`, la comisión del comercio
   (`merchants.commission_rate`) y `paid_to_merchant`. Sin `provider_ref`:
   todavía no existe nada en la pasarela. La migración 59 hizo esa columna
   opcional precisamente para esto.
2. `POST /payments/checkout` lee `charged_amount` como el importe a cobrar y,
   creado el cargo o la orden QR, escribe `provider_ref`.
3. El webhook la pasa a `PAID` con `paid_at`, o a `FAILED` si el cobro se cayó
   o el QR expiró.

`payments` sigue siendo lo que siempre fue: el registro de la tarifa, calculado
con `priceOrder(fee)` igual que en un mandado. La tarifa que guarda al crear el
pedido es la estimación de `estimarFeeDelivery`; cuando el pedido se publica a
la flota al marcar LISTO y el cliente acepta una oferta, `acceptBid` la corrige.

---

## 4. Stripe fuera

Stripe nunca llegó a producción —el ciclo 09 lo dejó en standby y el 44 cableó
Culqi— pero dejó el nombre puesto en la columna que guarda el identificador del
cargo, y un nombre equivocado en una tabla de pagos es de las cosas que se leen
mal a las tres de la mañana.

`58_solo_culqi.sql`:

- Mueve `payments.stripe_payment_intent_id` a `provider_payment_id` —columna que
  la migración 08 ya había creado exactamente para eso— y hace `DROP COLUMN`.
- `payments.provider` pasa a `DEFAULT 'CULQI'`; las filas `'STRIPE'` se reescriben.

Aplicada el 22-08-2026 sobre la base remota: 7 filas, ninguna con identificador
de cargo, así que la columna se fue vacía. `scripts/sincronizar_migraciones.sh`
quedó al día (57 archivos, 57 filas registradas).

---

## 5. Fallos que aparecieron al conectar

Ninguno era visible mientras las pantallas eran mock.

| Dónde | Qué pasaba |
|---|---|
| `CartScreen` | Usaba `deliveryFee`, que no existía: la pantalla reventaba al pintar el resumen |
| `CartScreen` | `updateQuantity` recibía un delta (−1 / +1) donde la firma pide cantidad absoluta: "−" borraba la línea y "+" la dejaba en 1 |
| `useCulqi` | Leía el token de AsyncStorage con la clave `auth_token`; el authStore guarda en `mandaditos_token`. Mandaba `Bearer null` |
| `useCulqi` | `checkPaymentStatus` leía `data.status` y el backend responde `paymentStatus`: el polling moría siempre por timeout |
| `culqiService` | `registrarPago` insertaba una SEGUNDA fila de `payments`, que duplicaba la entrega en el `LEFT JOIN` de `/orders/driver/earnings` |
| `bids.ts`, `PUT /orders/:id/fee` | Corregían el importe con `WHERE status = 'PENDING'`, pero la fila nace con el `DEFAULT 'AUTHORIZED'`: ese WHERE no acertaba nunca y el pago se quedaba con la tarifa publicada |
| `client/HomeScreen` | Importaba `gatewayForMethod`, que el refactor a Culqi había eliminado |
| `PaymentScreen` | Comparaba con un método `'QR'` que no existe en el union `PaymentMethod` |
| `ModuleSelectorScreen` | Subía dos niveles para importar el tema y los tipos, viviendo en `src/screens/` |

---

## 6. Archivos

| Archivo | Qué es |
|---|---|
| `mobile/src/store/cartStore.ts` | Carrito persistido + `cartItemKey` |
| `mobile/src/services/merchantService.ts` | Catálogo, opciones de un producto y checkout |
| `mobile/src/screens/courier/ProductScreen.tsx` | Producto y opciones de la carta real |
| `mobile/src/screens/courier/CartScreen.tsx` | Carrito |
| `mobile/src/screens/courier/CheckoutScreen.tsx` | Dirección, método y creación del pedido |
| `mobile/src/components/CulqiPayment.tsx` | Cobro: tarjeta y QR |
| `backend/src/services/merchantOrders.ts` | `checkoutMerchant` — precios, promos, radio, carta |
| `backend/src/routes/payments.ts` | Cobro, webhook y estado |
| `backend/src/schema/58_solo_culqi.sql` | Fin de Stripe en el esquema |

---

## Criterio de aceptación

- [x] El catálogo, el producto y sus opciones salen de la API
- [x] El carrito persiste y distingue líneas por opciones y nota
- [x] El checkout crea el pedido con dirección y coordenadas reales
- [x] Tarjeta, Yape y Plin se cobran dentro del módulo Courier
- [x] Se cobra solo la comida; la tarifa de reparto se paga en la puerta (ciclo 44)
- [x] Los mandados no abren pasarela
- [x] Stripe eliminado del código y del esquema
- [ ] Probado de punta a punta contra Culqi con un pedido real de prueba
- [ ] Decidir cuándo avisar a la cocina (ver pendientes)

## Pendientes

1. **El split no llega hasta la pasarela.** `merchant_charges` ya guarda la
   comisión y `paid_to_merchant`, pero el cargo en Culqi se hace contra la
   cuenta de la plataforma: falta el split real (`split_ref`,
   `merchants.payout_ref`). Hasta que exista, el dinero de la comida pasa por la
   plataforma y el "float cero" del ciclo 44 no se cumple.

2. **La cocina recibe el pedido antes de que el pago se confirme.** El aviso
   sale al crear el pedido; si la tarjeta falla, hay comida preparándose sin
   pagar. Se arregla avisando recién con el webhook, o con un barrido que
   cancele los `pending` viejos. Es decisión de negocio.
3. **Cambiar la tarifa después de un cobro.** Hoy el importe cobrado ya no se
   reescribe (bien), pero queda distinto del pactado. Falta política: bloquear
   el cambio con un 409, o cobrar/devolver la diferencia.
4. **Cuenta Culqi de producción.** Las llaves son `pk_test_`/`sk_test_`.

**[SKILL]:** react-native-expert
