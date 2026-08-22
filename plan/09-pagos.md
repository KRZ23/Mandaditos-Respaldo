# Ciclo 09 — Pagos con Culqi

**Depende de:** Ciclo 05 (cliente funcional)
**Ref:** RF-04, Flujo de pago en AGENTS.md

## Estado actual

Culqi reemplazó a Stripe+TAYPI como pasarela de pagos para Perú.

### Métodos soportados

| Método | Flujo | Tokenización |
|--------|-------|--------------|
| `TARJETA` | Visa/Mastercard vía CulqiJS | Frontend → Culqi API → Backend |
| `YAPE` | QR o directo | Culqi Orders API |
| `PLIN` | Solo QR | Culqi Orders API |
| `EFECTIVO` | Sin pasarela | Cobro externo |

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
| `createToken(cardData)` | Tokeniza tarjeta vía Culqi API |
| `processPayment(orderId, method, token)` | Crea cargo vía backend |
| `checkPaymentStatus(orderId)` | Verifica estado del pago |

### `CulqiCardForm` (componente)

Formulario de entrada de datos de tarjeta:
- Número de tarjeta (formato `4111 1111 1111 1111`)
- CVV (3-4 dígitos, oculto)
- Vencimiento (MM/AA)
- Email

Validación local antes de enviar a Culqi.

### `CulqiPayment` (orquestador)

Flujo completo con estados:

```
idle → tokenizing → processing → polling → success/failed
```

Uso:
```tsx
<CulqiPayment
  orderId="abc-123"
  amount={25.50}
  onSuccess={(id) => navigation.goBack()}
  onCancel={() => setVisible(false)}
/>
```

## Backend — Endpoints

### `POST /payments/checkout`

```json
{
  "orderId": "uuid",
  "method": "TARJETA",
  "token": "tkn_test_xxx"
}
```

Response:
```json
{
  "chargeId": "chr_test_xxx",
  "status": "pending"
}
```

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
  "paymentStatus": "paid" | "pending" | "failed"
}
```

## Webhook — Autenticación

Culqi usa **Basic Authentication** (no HMAC):

1. En CulqiPanel → Webhooks → "Activar autenticación"
2. Credenciales configuradas en `.env`:
   ```
   CULQI_WEBHOOK_USER=cristopherspier23@gmail.com
   CULQI_WEBHOOK_PASS=)q2YzZGaD^zz76>?
   ```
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

| Key | Valor |
|-----|-------|
| Public Key | `pk_test_REDACTADO` |
| Secret Key | `sk_test_REDACTADO` |

## Archivos

| Archivo | Descripción |
|---------|-------------|
| `mobile/src/hooks/useCulqi.ts` | Hook de tokenización y pago |
| `mobile/src/components/CulqiCardForm.tsx` | Formulario de tarjeta |
| `mobile/src/components/CulqiPayment.tsx` | Orquestador de pago |
| `mobile/src/context/PaymentContext.tsx` | Context global de pagos |
| `backend/src/config/culqi.ts` | Config Culqi (keys, headers) |
| `backend/src/services/culqiService.ts` | Servicio Culqi (charges, orders, refunds) |
| `backend/src/routes/payments.ts` | Endpoints de pago |
| `flujo_pagos_culqi.mmd` | Diagrama Mermaid del flujo |

## Criterio de aceptación

- [x] Tokenización de tarjeta vía Culqi API
- [x] Creación de cargo vía backend
- [x] Webhook con Basic Auth funcional
- [x] Polling de estado hasta confirmación
- [x] UI de éxito/fallo con reintento
- [x] Tarjetas de prueba documentadas
- [ ] Integración en pantalla de pago del cliente
- [ ] Producción (cuenta Culqi verificada)

**[SKILL]:** react-native-expert
