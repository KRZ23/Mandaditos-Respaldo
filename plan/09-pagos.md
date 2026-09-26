# Ciclo 09 — Pagos con Culqi

**Depende de:** Ciclo 05 (cliente funcional)
**Ref:** RF-04, Flujo de pago en AGENTS.md

## Estado actual

Culqi es la **única** pasarela: Stripe y TAYPI se eliminaron en el ciclo 45,
código y columna incluidos.

**Se cobra en la app solo en el módulo Courier**, donde lo que se paga es la
compra en el comercio. Un mandado se acuerda y se cobra fuera de la app: su
pedido registra el método elegido y su fila de `payments` es el registro
contable de lo que el repartidor cobró en mano. `POST /payments/checkout`
rechaza con 409 `pago_externo` cualquier orden que no sea `MERCHANT`.

### Métodos soportados (pedidos de comercio)

| Método | Flujo | Quién lo cobra |
|--------|-------|----------------|
| `TARJETA` | Se tokeniza en la app contra Culqi y el backend crea el cargo | Culqi |
| `YAPE` | QR de la Orders API. El cargo directo existe en Culqi pero exige un token de la SDK de Yape que la app no genera, así que sin token se cae al QR | Culqi |
| `PLIN` | Solo QR | Culqi |
| `EFECTIVO` | Sin pasarela | Se paga al repartidor al recibir |

Topes de billetera (Yape/Plin por QR): de **S/ 6 a S/ 500**. Fuera de ese rango
el backend responde 409 `monto_fuera_de_rango` y sugiere pagar con tarjeta.

### De dónde sale el importe

De **`merchant_charges.charged_amount`**: la comida, ya con descuentos. Nada más.

El pago va partido en dos (ciclo 44): la comida se prepaga acá y **la tarifa de
reparto se paga en la puerta**, al repartidor. Cobrar las dos juntas haría que la
plataforma le debiera dinero al repartidor, que es lo que ese diseño evita.

`payments` es la otra mitad: el registro de la tarifa, calculado con
`priceOrder(fee)` igual que en un mandado, y nunca se cobra por la pasarela. La
fila la crea quien crea el pedido, y un cobro la **adopta** en vez de insertar
otra: dos filas por pedido duplicaban la entrega en el `LEFT JOIN` de las
ganancias del repartidor.

`provider_payment_id IS NULL` es la marca de "todavía no se emitió ningún
cargo". Es el permiso para corregir el importe (cambio de tarifa, oferta
aceptada por otro monto) y para adoptar la fila.

## Arquitectura de pagos

```
┌─────────────────────────────────────────────────────────────┐
│                      Mobile App                             │
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────┐ │
│  │ CulqiPayment    │  │ CulqiCardForm   │  │ useCulqi    │ │
│  │ (orquestador)   │──│ (formulario)    │──│ (hook)      │ │
│  └─────────────────┘  └─────────────────┘  └─────────────┘ │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                    Backend Express                          │
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────┐ │
│  │ POST /checkout  │  │ POST /webhooks  │  │ GET /status │ │
│  │ (crear cargo)   │  │ (confirmar)     │  │ (polling)   │ │
│  └─────────────────┘  └─────────────────┘  └─────────────┘ │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                      Culqi API                              │
│  • POST /v2/tokens (tokenización)                          │
│  • POST /v2/charges (cargos)                               │
│  • POST /v2/orders (QR Yape/Plin)                          │
│  • Webhook: Basic Auth (user:pass)                         │
└─────────────────────────────────────────────────────────────┘
```

## Componentes Frontend

### `useCulqi` (hook)

```typescript
const { createToken, processPayment, checkPaymentStatus, loading, error } = useCulqi()
```

| Método | Descripción |
|--------|-------------|
| `createToken(cardData)` | Tokeniza tarjeta contra la API de Culqi (llamada directa, con la llave pública) |
| `processPayment(orderId, method, token?)` | Inicia el cobro en el backend. Devuelve el cuerpo de la respuesta (`chargeId`, `qrCode`, `expiresAt`…), no un booleano: con Yape/Plin ahí viene el QR. `token` solo con tarjeta |
| `checkPaymentStatus(orderId)` | Lee `paymentStatus` de `GET /payments/:orderId/status` |

> Todo lo que va contra NUESTRO backend pasa por `apiService`, que tiene el JWT
> vivo y lo renueva con el refresh. Nunca `fetch` a pelo: la versión anterior
> leía el token de una clave de AsyncStorage que no existe y mandaba
> `Bearer null` en cada llamada.

### `CulqiCardForm` (componente)

Formulario de entrada de datos de tarjeta:
- Número de tarjeta (formato `4111 1111 1111 1111`)
- CVV (3-4 dígitos, oculto)
- Vencimiento (MM/AA)
- Email

Validación local antes de enviar a Culqi.

### `CulqiPayment` (orquestador)

Cubre los tres métodos que se cobran dentro de la app. Estados:

```
idle → tokenizing → processing → polling → success/failed     (TARJETA)
idle → processing → polling → success/failed                  (YAPE / PLIN)
```

Con `YAPE` o `PLIN` no hay formulario: pide la orden de pago al montar y pinta
el QR —imagen base64 o payload CCE, según lo que devuelva Culqi— con su cuenta
atrás de expiración. La espera del QR es de **5 minutos**; la del cargo con
tarjeta, de 20 segundos. La diferencia no es cosmética: el QR lo paga una
persona desde otra aplicación.

Uso:
```tsx
<CulqiPayment
  orderId="abc-123"
  method="YAPE"        // 'TARJETA' | 'YAPE' | 'PLIN'
  amount={25.50}
  onSuccess={(id) => navigation.replace('OrderSuccess', { orderId: id })}
  onCancel={() => goToSuccess(orderId)}
/>
```

> Los callbacks van memoizados (`useCallback`). Están entre las dependencias del
> efecto de polling: sin memoizar, cada render lo reinicia y el pago no cierra
> nunca.

## Backend — Endpoints

### `POST /payments/checkout`

Solo para `order_kind = 'MERCHANT'`.

```json
{
  "orderId": "uuid",
  "method": "TARJETA",
  "token": "tkn_test_xxx"
}
```

Respuesta con tarjeta (o Yape directo):
```json
{ "chargeId": "chr_test_xxx", "status": "pending", "paymentId": "uuid" }
```

Respuesta con QR (Yape sin token, Plin):
```json
{
  "orderId": "ord_test_xxx",
  "qrCode": "000201...",
  "checkoutUrl": "https://...",
  "expiresAt": "2026-08-22T18:30:00.000Z",
  "paymentId": "uuid",
  "status": "pending"
}
```

Rechazos:

| Código | Cuándo |
|--------|--------|
| 409 `pago_externo` | La orden no es de comercio: los mandados se pagan fuera |
| 409 `monto_fuera_de_rango` | Yape/Plin por QR fuera de S/ 6 – S/ 500 |
| 409 | La orden ya estaba pagada, o no tiene importe que cobrar |
| 503 | Culqi sin configurar (`CULQI_PUBLIC_KEY` / `CULQI_SECRET_KEY`) |

### `POST /webhooks/culqi`

**Autenticación:** Basic Auth

```
Authorization: Basic base64(user:pass)
```

Eventos manejados:
- `charge.creation.succeeded` → pago exitoso
- `charge.creation.failed` → pago fallido
- `order.status.changed` → cambio de estado QR

### `GET /payments/:orderId/status`

```json
{
  "orderId": "uuid",
  "paymentStatus": "paid",
  "payment": { "id": "uuid", "status": "COMPLETED", "amount": 25.5, "providerId": "chr_test_xxx" }
}
```

El campo es `paymentStatus`, no `status`. Leerlo mal deja el polling girando
hasta el timeout — fue exactamente el bug del ciclo 45.

## Webhook — Autenticación

Culqi usa **Basic Authentication** (no HMAC):

1. En CulqiPanel → Webhooks → "Activar autenticación"
2. Credenciales en `backend/.env` (no se transcriben acá: son secretos):
   ```
   CULQI_WEBHOOK_USER=…
   CULQI_WEBHOOK_PASS='…'
   ```
   > Las comillas simples no son adorno. La contraseña empieza con `)` y sin
   > entrecomillar rompe cualquier `. ./.env` con `parse error near ')'`, que es
   > lo que abortaba `scripts/sincronizar_migraciones.sh`.
3. Las Edge Functions reciben el header `Authorization: Basic ...`

## Tarjetas de Prueba

### Compras exitosas

| Tarjeta | Marca | Tipo | CVV | Vence | Resultado |
|---------|-------|------|-----|-------|-----------|
| `4111 1111 1111 1111` | Visa | Débito | `123` | `09/30` | ✅ Venta exitosa |
| `4111 1111 1010 1113` | Visa | Crédito | `123` | `09/30` | ✅ Venta exitosa |
| `5111 1111 1111 1118` | MC | Crédito | `039` | `12/30` | ✅ Venta exitosa |
| `3712 1212 1212 122` | Amex | Crédito | `2841` | `12/30` | ✅ Venta exitosa |
| `360012 1212 1210` | Diners | Crédito | `964` | `12/30` | ✅ Venta exitosa |

### Yape

- Nro celular: `900 000 001`
- Código verificación: 6 dígitos (cualquier número)

### Errores de tarjeta

| Tarjeta | Error | Descripción |
|---------|-------|-------------|
| `4000 0200 0000 0000` | `stolen_card` | Tarjeta robada |
| `4000 0300 0000 0009` | `lost_card` | Tarjeta perdida |
| `4000 0400 0000 0008` | `insufficient_funds` | Fondos insuficientes |
| `5400 0200 0000 0003` | `incorrect_cvv` | CVV incorrecto |

### Errores de comercio (Culqi)

| Código | Significado |
|--------|-------------|
| `CULQ0001` | Monto supera el límite configurado (PEN) |
| `CULQ0002` | Monto supera el límite configurado (USD) |
| `CULQ0003` | Monto debajo del mínimo configurado |

> **Nota:** `CULQ0001` no es error de tarjeta, sino del comercio. Ajustar límites en CulqiPanel → Desarrollo → Configuración.

## Configuración de CulqiPanel

### Webhooks

| Evento | URL | Auth |
|--------|-----|------|
| `charge/creation/succeeded` | `https://.../culqi-webhook` | Basic |
| `charge/creation/failed` | `https://.../culqi-webhook` | Basic |
| `order/status/changed` | `https://.../culqi-webhook` | Basic |

### API Keys

| Key | Dónde vive |
|-----|------------|
| Public Key (`pk_test_…`) | `CULQI_PUBLIC_KEY` en `backend/.env`; la app la tiene en `useCulqi.ts` para tokenizar |
| Secret Key (`sk_test_…`) | `CULQI_SECRET_KEY` en `backend/.env`. **Solo backend** |

> Las llaves son de prueba. Pasar a producción exige la cuenta Culqi verificada
> y cambiar las dos, más el webhook del panel.

## Archivos

| Archivo | Descripción |
|---------|-------------|
| `mobile/src/hooks/useCulqi.ts` | Hook de tokenización y pago |
| `mobile/src/components/CulqiCardForm.tsx` | Formulario de tarjeta |
| `mobile/src/components/CulqiPayment.tsx` | Orquestador de pago |
| `backend/src/config/culqi.ts` | Config Culqi (keys, headers) |
| `backend/src/services/culqiService.ts` | Servicio Culqi (charges, orders, refunds) |
| `backend/src/routes/payments.ts` | Endpoints de pago |
| `mobile/src/screens/courier/CheckoutScreen.tsx` | Único punto de entrada al cobro |
| `backend/src/schema/58_solo_culqi.sql` | Migración que borra el rastro de Stripe |
| `backend/src/schema/59_split_comida.sql` | `merchant_charges.provider_ref` deja de ser obligatorio |
| `flujo_pagos_culqi.mmd` | Diagrama Mermaid del flujo |

## Criterio de aceptación

- [x] Tokenización de tarjeta vía Culqi API
- [x] Creación de cargo vía backend
- [x] Webhook con Basic Auth funcional
- [x] Polling de estado hasta confirmación
- [x] UI de éxito/fallo con reintento
- [x] Tarjetas de prueba documentadas
- [x] QR de Yape/Plin dentro del checkout de Courier (ciclo 45)
- [x] Integrado en el checkout del cliente (`CheckoutScreen`)
- [ ] Producción (cuenta Culqi verificada, llaves `pk_live`/`sk_live`)
- [ ] Decidir si la cocina recibe el pedido antes o después de confirmar el pago

**[SKILL]:** react-native-expert
