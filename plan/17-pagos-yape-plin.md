# Ciclo 17 — Pagos Yape/Plin con TAYPI (QR interoperable)

> **ESTADO: HISTÓRICO. Reemplazado por Culqi (ciclos 09 y 45).** TAYPI nunca pasó
> el KYB con RUC 10, y Culqi cubre Yape y Plin por QR con la misma idea. En el
> ciclo 45 se borraron del código y del esquema tanto TAYPI como Stripe: las
> Edge Functions `taypi-*`/`stripe-*` ya no existen y
> `payments.stripe_payment_intent_id` pasó a llamarse `provider_payment_id`.
>
> Este documento se conserva por el razonamiento sobre QR interoperable (CCE) y
> el KYB peruano, que sigue siendo válido. Lo vigente está en
> `plan/09-pagos.md` y `plan/45-cobros-en-app.md`.
>
> **Flujo activo (ciclo 17b, corregido en el ciclo 21):** el cliente elige método
> de pago al crear el mandado. Hoy las opciones son `YAPE`, `PLIN` y `EFECTIVO`:
> los tres solo se registran en `orders.payment_method` (migración
> `09_metodo_pago_orden.sql`) y los cobra externamente el repartidor.
>
> **`TARJETA` ya no se ofrece.** Abría Stripe y funcionaba, pero ese dinero se
> quedaba en la cuenta de la plataforma sin forma de llegar al repartidor — ver
> `plan/21-liquidacion-repartidor.md`. Son dos standbys por motivos distintos:
> TAYPI por su KYB, tarjeta por la liquidación.

**Depende de:** Ciclo 09 (Stripe) y, para probar, de una cuenta sandbox en
[sandbox.taypi.pe](https://sandbox.taypi.pe/register). El código de este ciclo no
requiere build de dev-client (el QR se renderiza con `react-native-svg`, que ya
está en el bundle).

## Motivo

Stripe no opera en Perú como país comerciante y no soporta Yape ni Plin: solo
tarjetas y en monedas que excluyen al sol. Para un MVP en Piura, el método de
pago dominante es la billetera QR, y el flujo actual obligaba a tarjeta o a
dejar que el repartidor adelante el dinero.

TAYPI es una pasarela peruana de **QR interoperable**: un solo QR pagable con
Yape, Plin, BIM o cualquier billetera conectada a la Cámara de Compensación
Electrónica (CCE) del BCRP. Confirma el pago directo contra la entidad del
cliente y notifica por webhook — elimina el problema de las capturas falsas.

### Alternativas evaluadas

| Vía | Yape | Plin | Observación |
|---|---|---|---|
| **TAYPI** | ✅ | ✅ | QR CCE interoperable, sandbox gratis, webhook + HMAC, sin contrato |
| Culqi | ✅ | ❌ | API sólida, solo Yape entre billeteras, requiere cuenta comercio |
| Niubiz (BBVA) | ✅ | ✅ | Contrato empresa, plan fijo |
| Izipay | ✅ | ✅ | Contrato empresa |
| Mercado Pago Perú | ✅ | ❌ | Yape oficial pero no Plin |
| Yape Empresas / BCP Open Economy | ✅ | — | API oficial **exclusiva** de clientes BCP Xplore |
| "API Yape" por lector de notificaciones | ✅ | ❌ | Gratis pero frágil y zona gris — descartada |

## Contrato de TAYPI (lo que usa el código)

- **Ambientes:** sandbox `https://sandbox.taypi.pe` · producción `https://app.taypi.pe`.
  Claves `taypi_pk_test_*`/`taypi_sk_test_*` (sandbox) y `taypi_pk_live_*`/`taypi_sk_live_*`.
  Las de un ambiente no funcionan en el otro.
- **Crear pago:** `POST /api/v1/payments` con body `{ amount, currency: "PEN",
  reference, description, metadata }`. Respuesta: `payment_id`, `qr_code`
  (payload CCE que empieza en `000201`, o base64), `checkout_url`, `expires_at`.
  El QR vence a los **15 minutos**.
- **Firma del request (obligatoria):** `Taypi-Signature` =
  `HMAC-SHA256(secret, "{ts}\nPOST\n/api/v1/payments\n{body}")` en hex, más
  `Taypi-Timestamp` (unix, ventana de 5 min) y `Authorization: Bearer {pk}`.
  En `POST` además `Idempotency-Key` (TTL 24 h, retorna cacheada si se repite).
- **Webhook:** headers `Taypi-Signature: sha256={hex}` (HMAC del **body crudo**
  con el *Webhook Secret* del panel), `Taypi-Timestamp`, `Taypi-Webhook-Id`.
  Eventos `payment.completed` / `payment.expired`. Payload incluye `payment_id`,
  `reference`, `amount`, `payer_wallet` (`yape`, `plin`, …). Reintentos:
  10 s → 60 s → 300 s. Responde `200` rápido y verifica el monto contra la orden.

## Arquitectura (aditiva al flujo Stripe)

```
ErrandDetailsSheet: selector Yape/Plin | Tarjeta (default QR)
        │
        ▼
PaymentContext.onConfirm(orderId, method)
   ├─ CARD → supabase.functions.invoke('stripe-checkout') → WebView (igual que antes)
   └─ QR   → supabase.functions.invoke('taypi-checkout') → { qr_code, expires_at }
        │
        ▼
PaymentScreen: QR (payload CCE o base64) + countdown 15 min + retry
        │
        ▼  el cliente escanea con Yape/Plin (en sandbox: sandbox.taypi.pe/simulator)
TAYPI ──webhook payment.completed──► taypi-webhook (Supabase Edge Function)
        │  verifica firma HMAC + monto
        ▼
orders.payment_status='paid'  +  payments: COMPLETED + payer_wallet
        ▲
PaymentScreen poll → paymentStatus === 'paid' → navega a Tracking
```

El **poll** de `PaymentScreen` (cada 2 s contra `GET /orders/:id` del backend
Express) es el mismo para ambos métodos: Stripe y TAYPI escriben la misma
columna `orders.payment_status`.

## Archivos

| Archivo | Acción |
|---|---|
| `backend/src/schema/08_pagos_yape_plin.sql` | nuevo — columnas `payment_method`, `provider`, `provider_payment_id`, `payer_wallet`, `expires_at` en `payments` + índice (idempotente) |
| `supabase/functions/taypi-checkout/index.ts` | nuevo — crea el pago en TAYPI con firma HMAC e idempotencia por `order_id`; registra la fila `PENDING` en `payments` |
| `supabase/functions/taypi-webhook/index.ts` | nuevo — verifica firma (timing-safe), valida monto, marca `paid` / `EXPIRED`, idempotente por `payment_id` |
| `supabase/functions/taypi.env.example` | nuevo — secrets requeridos y URL de webhook a registrar |
| `mobile/src/context/PaymentContext.tsx` | `onConfirm(orderId, method)` con `'CARD' \| 'QR'`; estado `qrPayment`; Stripe intacto |
| `mobile/src/screens/PaymentScreen.tsx` | rama QR: render (payload CCE o base64), countdown de expiración, "Generar nuevo QR" al vencer |
| `mobile/src/components/ErrandDetailsSheet.tsx` | selector de método de pago (default QR) |
| `mobile/package.json` | `react-native-qrcode-svg@^6.3.21` (puro JS + `react-native-svg`) |

### Detalles que hay que respetar si se toca esto

- **El body del webhook se firma crudo.** En `taypi-webhook` se lee con
  `req.text()` y se verifica antes de `JSON.parse` — parsear primero invalida la
  firma.
- **Path de firma del request:** solo `url.pathname` (`/api/v1/payments`), sin
  query string.
- **Idempotencia doble:** `Idempotency-Key` = `order_id` en el request (evita
  pagos duplicados si el cliente reintenta el mismo pedido) y chequeo de
  `provider_payment_id` ya `COMPLETED` en el webhook (reintentos de TAYPI).
- **Monto verificado en el webhook:** si `amount` no coincide con
  `estimated_budget + delivery_fee`, se responde `200` pero no se procesa.
- **`qr_code` puede venir como payload CCE o como base64** — `PaymentScreen`
  lo detecta: base64 (o `data:image`) → `Image`; payload → `QRCode`.
- El QR vence en 15 min: el countdown sale de `expires_at`; al llegar a cero se
  ofrece regenerar (misma `order_id`, nueva firma — TAYPI crea un pago nuevo).

## Configuración (una sola vez, en sandbox)

1. Registrarse en `sandbox.taypi.pe/register` → panel → Configuración > API Keys.
2. Setear secrets en Supabase (proyecto `wdxfknrrsguhlbavdjai`):
   `TAYPI_BASE_URL`, `TAYPI_PUBLIC_KEY`, `TAYPI_SECRET_KEY`, `TAYPI_WEBHOOK_SECRET`.
3. En el panel TAYPI → Configuración > Webhooks, registrar
   `https://<ngrok>.ngrok-free.dev/functions/v1/taypi-webhook` y guardar el
   Webhook Secret generado.
4. Probar con el simulador: `sandbox.taypi.pe/simulator` desde el celular
   escanea el QR generado en la app como si fuera Yape/Plin.

## Bug encontrado: tarjeta tampoco llegaba a Stripe

Al migrar el formulario de `CreateErrandScreen` (eliminado en el ciclo 16) a
`ErrandDetailsSheet`, se perdió la llamada a `usePayment()`: la hoja creaba el
pedido y navegaba directo a **Mis Mandados** con cualquier método. Para Yape/Plin
eso coincide con el standby, pero **tarjeta también quedó sin pasarela**, y ahí
Stripe sí está operativo.

Debajo había una segunda causa que lo mantenía invisible: **dos tipos distintos
llamados `PaymentMethod`**.

| Dónde | Valores | Significado |
|---|---|---|
| `types/index.ts` | `YAPE`, `PLIN`, `TARJETA`, `EFECTIVO` | lo que elige el usuario |
| `context/PaymentContext.tsx` | `CARD`, `QR` | qué pasarela se usa |

Nadie traducía entre ambos, así que `method === 'QR'` **nunca podía ser cierto**
con los valores reales del pedido. TypeScript no lo veía porque cada archivo
importaba su propio tipo.

El del contexto pasó a llamarse `PaymentGateway` y la traducción es explícita en
`gatewayForMethod(method)`: `TARJETA → 'CARD'`, y `null` para el resto mientras
TAYPI siga en standby — reactivarlo es devolver `'QR'` en ese `switch`. El botón
de la hoja se bloquea con `isLoading || paying`: sin eso volvía a quedar activo
entre crear el pedido y abrir el cobro, y se podía pedir dos veces.

## Criterio de aceptación

- Elegir "Yape / Plin" en el alta de pedido abre la pantalla de pago con el QR
  y el countdown; "Tarjeta" sigue abriendo el Checkout de Stripe como antes.
- Escanear el QR con el simulador marca la orden como pagada en ≤ 5 s (webhook
  + poll) y la app navega a Seguimiento.
- Un webhook repetido (mismo `payment_id`) no procesa dos veces.
- Un webhook con firma inválida o monto distinto se rechaza/loggea sin tocar la
  DB.
- `npx tsc --noEmit` sin errores.
