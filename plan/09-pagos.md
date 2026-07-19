# Ciclo 09 — Stripe + Pagos

**Depende de:** Ciclo 05 (cliente funcional)
**Ref:** RF-04, Flujo de pago en AGENTS.md

## Nota importante
Este ciclo es **informativo y preparatorio**. La lógica real de Stripe vive en el backend NestJS (que no está implementado). Aquí solo se prepara el frontend para integrarse con él.

## Tareas

### 9.1 Stripe SDK en frontend
- Instalar `@stripe/stripe-react-native`
- Configurar `StripeProvider` con publishable key
- Crear `StripeService` (`src/services/stripe.ts`)

### 9.2 PaymentSheet / Checkout
- Al crear mandado, el frontend solicita al backend un PaymentIntent
- Backend devuelve `clientSecret`
- Frontend presenta PaymentSheet para que el cliente autorice el pago
- Flujo: autorizar antes de que el driver salga a comprar

### 9.3 Captura al confirmar entrega
- Cuando el cliente toca "Confirmar Recibido" (RF-04):
  - Frontend notifica al backend
  - Backend ejecuta `stripe.paymentIntents.capture()`
  - Stripe split automático: comisión plataforma + ganancias driver

### 9.4 Split de comisiones
- El backend debe configurar Stripe Connect con:
  - `application_fee_amount` para comisión de plataforma
  - `transfer_data[destination]` para cuenta del driver
- Stripe libera los fondos: plataforma + driver reciben su parte directo

### 9.5 Estado visual del pago
- En OrderCard: mostrar "Pago autorizado" / "Pago completado" / "Reembolsado"
- En TrackingScreen: paso de pago en el progreso

### Criterio de aceptación
- PaymentSheet se abre y autoriza el pago
- Al confirmar entrega, el pago se captura
- El driver ve sus ganancias actualizadas

**[SKILL]:** react-native-expert
