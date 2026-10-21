# Ciclo 81 — Cobro de Courier con Mercado Pago Split de Pagos 1:1

## Por qué

La comida de Courier se cobraba con **una sola cuenta Culqi**: la de Mandaditos.
Un asesor de Culqi respondió por escrito el 2026-10-17:

1. Culqi **no tiene split** ni marketplace: todo se abona a una cuenta.
2. Cobrar ventas de otros negocios con esa cuenta **está prohibido**: el titular
   del RUC responde por todas las ventas, e intermediar fondos ajenos incumple el
   contrato y las normas de SUNAT.
3. La única vía multi-comercio sería que cada comercio entregue su llave secreta.

La política del negocio, además, es que **el dinero llegue directo al comercio**.
Izipay tampoco sirve: su "Dispersión de fondos" es un retiro desde un saldo de la
plataforma, no un split.

## Qué se hizo

Mercado Pago Split 1:1: cada comercio conecta **su** cuenta por OAuth desde el
panel y el cobro se crea con **su** access token. El dinero entra a su cuenta;
Mandaditos no lo recibe, no lo reparte y no guarda llaves secretas ajenas (solo
tokens revocables, cifrados).

| Pieza | Dónde |
|---|---|
| Tablas | `76_mercadopago_split.sql`: `merchant_payment_accounts`, `mp_oauth_states` |
| Cifrado de tokens | `services/secretBox.ts` (AES-256-GCM, `PAYMENT_TOKEN_KEY`) |
| Cliente HTTP | `services/mercadoPago.ts` (sin SDK) |
| Conectar / renovar / revocar | `services/merchantPaymentAccounts.ts`, `routes/mercadoPagoConnect.ts` |
| Cobro, estado, webhook, retorno | `routes/payments.ts` |
| Regla "sin cuenta no hay pedidos" | `services/merchantAvailability.ts`, motivo `sin_cobro` |
| App | `hooks/useMercadoPago.ts`, `components/MercadoPagoPayment.tsx` |
| Panel | repo `Restaurante-mandaditos`, spec 002: tarjeta "Cobros" en Configuración |

**Medios:** Yape (Checkout API: celular + código de aprobación, respuesta en el
acto) y tarjeta (Checkout Pro en el navegador del sistema con
`expo-web-browser`; la tarjeta nunca toca la app → fuera de PCI). **Plin no
existe** en Mercado Pago Perú y salió del checkout.

**Confirmación del pago, tres caminos** que pueden llegar en cualquier orden: la
respuesta del cobro (Yape), el webhook y la conciliación del polling (búsqueda
por `external_reference`). Ninguno se cree a sí mismo: siempre se lee el pago de
la API con el token del comercio y se comprueba pedido, `collector_id` e importe.
El aviso a la cocina sale una sola vez.

**Cabos cerrados en el mismo ciclo**

| Qué | Cómo |
|---|---|
| La flota veía comida sin pagar (despacho inmediato publica al crear) | `sqlVisibleParaFlota` en la bolsa, el anuncio y las ofertas |
| Lo no pagado vivía para siempre | `barrerComerciosSinPagar`: a los 35 min, tras consultar a MP, cancela con `SIN_PAGO` |
| Pago que llega tras esa cancelación | Se reembolsa solo (`PAGO_TARDIO`) |
| El cliente no podía cancelar ni retomar el pago | Pantalla `CourierPayment` (pagar o cancelar) desde "Mis pedidos" y desde la confirmación; el servidor deja cancelar lo no pagado |
| La confirmación decía "¡Pedido confirmado!" sin pago | `OrderSuccess` distingue pagado de pendiente |
| `refunds` existía y nada la escribía | `services/reembolsos.ts`: el incidente del local y la cancelación del admin reembolsan por API desde la cuenta del comercio; parciales y reintentos en `/admin/refunds` y en la pestaña Reembolsos |
| `mp-connect` sin formato documentado | Cada aviso verifica los tokens contra `GET /users/me` en vez de confiar en sus campos |
| El código de entrega dejaba de exigirse al vencer | Se exige hasta verificarse; vencido responde `code_expired` |
| Restos de Culqi | Fuera `supabase/functions/culqi-*`, `flujo_pagos_culqi.mmd` y `react-native-qrcode-svg`; nuevo `flujo_pagos_mercadopago.mmd` |
| Sin pruebas permanentes | `backend/test/mercadopago.test.ts` (`npm test`): 15 casos contra la base local y un MP simulado |

**Modo QR de Yape, para quien no se afilia a Mercado Pago**

Uno u otro, por comercio (`merchants.payment_mode`). Con QR: solo Yape/Plin, el
cliente sube la captura —obligatoria, para auditoría— y el comercio confirma en
20 minutos mirando su app de Yape; si no, se cancela (`PAGO_SIN_CONFIRMAR`). Lo
pagado por QR que se cancela lo devuelve el comercio por Yape y sube el
comprobante. Esquema 78, `services/pagoManual.ts`, `routes/pagoManual.ts`; en la
app `PagoQrManual`; en el panel la tarjeta "Cobros" y la bandeja "Pagos por
confirmar" (spec 003).

Se evaluó **Cobrana** (hoy Nagi Payments) para links de pago Yape/Plin y se
descartó: mínimo de S/ 5 por venta, mensualidad por comercio, API solo en plan a
medida y sin multi-comercio.

**Diálogos propios:** cero `Alert.alert` en la app. `confirmar()`/`avisar()` y
`elegirImagen()`, montados una vez en la raíz.

**Lo que se descartó a propósito**

- `application_fee`: no se manda. La comisión de la plataforma se cobra fuera de
  la app. Cuando se quiera cobrar por dentro, es un campo del cobro.

## Pendiente para salir a producción

1. Cuenta **negocio** de Mercado Pago (verificación de identidad incluida) y
   aplicación con el modelo **Marketplace** en "Tus integraciones".
2. En la aplicación: activar PKCE, Redirect URL
   `https://api.mandaditos.codigma.pe/mercadopago/oauth/callback`, webhook
   `https://api.mandaditos.codigma.pe/webhooks/mercadopago` con tópicos Pagos y
   `mp-connect`.
3. Variables en Railway (ver `backend/.env.example`). `PAYMENT_TOKEN_KEY` se
   genera con `openssl rand -base64 32` y se respalda.
4. Aplicar `76_mercadopago_split.sql`, `77_cobro_courier_cierre.sql` y
   `78_cobro_qr_manual.sql` en producción **antes** de desplegar.
5. Probar en sandbox (`MP_TEST_MODE=true`, cuentas de prueba): Yape con
   `111111111` / OTP `123456` aprueba; `111111113` rechaza por saldo.
6. Rebuild de la app: `expo-web-browser` es nativo.
7. Revisión legal de los textos cambiados (términos, addenda del comercio,
   política de privacidad) y decidir si eso sube `TERMS_VERSION`.

## Cuando Mandaditos pase a SAC

La cuenta de Mercado Pago queda atada al RUC. Con la SAC habrá otra aplicación
(otro `MP_CLIENT_ID`). `merchant_payment_accounts.mp_client_id` registra con cuál
se conectó cada comercio y el panel marca `needsReconnect` a quien quedó en la
vieja: cada dueño vuelve a tocar "Conectar". Hacerlo pronto, con pocos comercios.

## Cómo se probó

`cd backend && npm test` — contra un Mercado Pago **simulado** (no hay cuenta
todavía) y la base local, nunca una remota. Cubre OAuth con PKCE, `state` de un
solo uso, tokens cifrados, flota sin comida impaga, Yape aprobado y rechazado, no
cobrar dos veces, Checkout Pro con conciliación, pago por menos del importe,
firma válida e inválida, cancelación del cliente, barrido con rescate de lo
pagado, reembolso del pago tardío, reembolso total, parcial y reintento del
admin, renovación automática y revocación verificada.
