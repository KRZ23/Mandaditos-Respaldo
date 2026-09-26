# Ciclo 13 — Deploy y configuración de entornos

**Depende de:** Ciclo 07 (backend Express), migración a Supabase, Ciclo 09 (pagos vía Supabase Edge Functions)

> **Antes de la primera build de producción**, pasar por
> [`46-antes-de-publicar.md`](46-antes-de-publicar.md): identificadores que no se
> pueden cambiar después, las URLs que hoy son marcadores, los permisos del
> manifiesto y las llaves de Culqi.

## Principio

Ningún componente debe tener URLs de backend hardcodeadas en el código. Todo apunta a variables de entorno, así el mismo build funciona en LAN local, túnel de desarrollo, o un servicio de terceros (Railway, AWS, Render, etc.) sin tocar código.

---

## Mobile (`mobile/.env`)

| Variable | Uso | Ejemplo dev | Ejemplo prod |
|---|---|---|---|
| `EXPO_PUBLIC_API_URL` | Base URL del backend Express (REST + Socket.IO, mismo host) | `http://192.168.1.8:3000` | `https://api.mandaditos.pe` |
| `EXPO_PUBLIC_SUPABASE_URL` | Proyecto Supabase (DB, Edge Functions) | `https://wdxfknrrsguhlbavdjai.supabase.co` | igual (mismo proyecto o uno separado de prod) |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Clave pública anon de Supabase | `sb_publishable_...` | igual |

Ver `mobile/.env.example` como plantilla. `EXPO_PUBLIC_API_URL` se consume en:
- `src/services/index.ts` (`API_BASE_URL`, usado por `apiService`, `authService`, `orderService`, `gpsService`)
- `src/services/orderService.ts` (upload de recibo, define su propia constante local con el mismo fallback para evitar import circular con `services/index.ts`)
- `src/ws/trackingSocket.ts` (Socket.IO usa el mismo host, mismo puerto que REST)
- `src/hooks/useAutoQueueSync.ts` (sync de la cola offline)

**Cambiar de entorno = cambiar `.env`, nunca código.**

### Casos de desarrollo
- **Phone y PC en la misma WiFi:** `EXPO_PUBLIC_API_URL` = IP LAN de la PC (ej. `http://192.168.1.8:3000`). No hace falta túnel.
- **Phone en otra red que la PC:** el backend necesita su propio túnel (ngrok, cloudflared) apuntando al puerto del backend, además del túnel de Metro (`expo start --tunnel`, que solo tunela el bundle JS, no el backend). Poner la URL del túnel del backend en `EXPO_PUBLIC_API_URL` mientras dure la sesión.

---

## Backend (`backend/.env`)

Ver `backend/.env.example`. Variables clave:

| Variable | Uso |
|---|---|
| `PORT` | Puerto del servidor Express + Socket.IO (default 3000) |
| `DATABASE_URL` | Connection string de Supabase (session pooler), prioritaria sobre `DB_*` |
| `DB_HOST`/`DB_PORT`/`DB_NAME`/`DB_USER`/`DB_PASSWORD` | Fallback Postgres local si no hay `DATABASE_URL` |
| `JWT_SECRET` | Firma de tokens de auth — **generar uno random distinto en producción**, nunca usar el default de dev |
| `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` | Opcional, solo si el backend usa `supabase-js` directamente |

CORS actualmente abierto (`origin: '*'`) en `backend/src/index.ts` y `backend/src/ws/tracking.ts` — restringir al dominio real del mobile/admin antes de exponer a producción, si aplica.

### Deploy a Railway / AWS / etc.
1. Setear las env vars de la tabla de arriba en el dashboard del servicio (nunca commitear `.env`).
2. El servicio expone una URL pública (ej. `https://mandaditos-backend.up.railway.app`).
3. Esa URL va en `EXPO_PUBLIC_API_URL` del mobile — vía `eas.json` (build profiles) o `.env` según cómo se compile el build de producción.
4. Socket.IO usa el mismo host/puerto que REST (no requiere config aparte), pero confirmar que el proveedor soporte WebSockets (Railway y la mayoría de PaaS modernos sí; algunos proxies HTTP-only no).

---

## Pagos (Supabase Edge Functions)

**ESTADO: pasarelas en standby — funciones desactivadas en producción** (auditoría de seguridad,
2026-08): `stripe-checkout`, `stripe-webhook`, `payment-redirect`, `taypi-checkout` y `taypi-webhook`
fueron borradas del proyecto `wdxfknrrsguhlbavdjai`. La app no las invoca (los cobros se acuerdan
fuera de la app: `CARD_PAYMENTS_ENABLED = false` y TAYPI en standby por KYB). Los archivos quedan en
`supabase/functions/` como referencia de reactivación.

### Secrets del proyecto (verificar con `supabase secrets list --project-ref wdxfknrrsguhlbavdjai`)

| Secret | Origen | Uso | Estado hoy |
|---|---|---|---|
| `SUPABASE_URL` | Auto-inyectado | Base URL del proyecto para `createClient()` | ✅ presente |
| `SUPABASE_ANON_KEY` | Auto-inyectado | Clave pública del cliente móvil (`EXPO_PUBLIC_SUPABASE_ANON_KEY`) | ✅ presente |
| `SUPABASE_SERVICE_ROLE_KEY` | Auto-inyectado | Acceso privilegiado **solo dentro de Edge Functions** — jamás en el cliente ni en el repo | ✅ presente |
| `SUPABASE_PUBLISHABLE_KEYS` / `SUPABASE_SECRET_KEYS` / `SUPABASE_JWKS` / `SUPABASE_DB_URL` | Auto-inyectado | Infraestructura del nuevo formato de keys de Supabase | ✅ presente |
| `STRIPE_SECRET_KEY` | Custom | Stripe server-side (`new Stripe(...)`) | ✅ presente, en standby con las funciones |
| `STRIPE_WEBHOOK_SECRET` | Custom | Validar `stripe-signature` en el webhook | ✅ presente, en standby |
| `JWT_SECRET` | Custom — **debe ser el MISMO del backend** (`backend/.env`) | Validar el JWT del backend Express dentro de las funciones de checkout (fix de auth de la auditoría) | ❌ no seteado — setear **antes** de reactivar |
| `TAYPI_BASE_URL` | Custom | `https://sandbox.taypi.pe` (dev) o `https://app.taypi.pe` (prod) | ❌ no seteado |
| `TAYPI_PUBLIC_KEY` | Custom | Auth `Bearer` de requests a TAYPI | ❌ no seteado |
| `TAYPI_SECRET_KEY` | Custom | Firma HMAC de requests a TAYPI | ❌ no seteado |
| `TAYPI_WEBHOOK_SECRET` | Custom | Validar `Taypi-Signature` en el webhook | ❌ no seteado |

> **Nunca commitear valores.** El digest de `secrets list` solo sirve para verificar presencia/rotación.

### Checklist de reactivación (cuando el cobro entre a la app)

1. Setear secrets: `JWT_SECRET` (mismo valor que `backend/.env`), `STRIPE_*` (si siguen válidos),
   y `TAYPI_*` si se reactiva el QR.
2. Redeployar con los fixes de la auditoría de seguridad:
   - `stripe-checkout` y `taypi-checkout`: **validar el JWT del backend** (HS256, issuer
     `mandaditos`, audience `mandaditos-app`), verificar dueño del pedido (`orders.client_id`),
     estado pagable, no ya pagado, select mínimo de columnas, `Idempotency-Key: order_id`.
   - Webhooks: `--verify-jwt false` (la auth real es la firma: `stripe-signature` /
     `Taypi-Signature` HMAC).
   - `payment-redirect`: escapar `<`/`>` en el JS (fix XSS) y validar `order` como UUID.

```
supabase secrets set JWT_SECRET=... --project-ref wdxfknrrsguhlbavdjai
supabase functions deploy stripe-checkout --verify-jwt false --project-ref wdxfknrrsguhlbavdjai
supabase functions deploy stripe-webhook --verify-jwt false --project-ref wdxfknrrsguhlbavdjai
supabase functions deploy payment-redirect --verify-jwt false --project-ref wdxfknrrsguhlbavdjai
supabase functions deploy taypi-checkout --verify-jwt false --project-ref wdxfknrrsguhlbavdjai
supabase functions deploy taypi-webhook --verify-jwt false --project-ref wdxfknrrsguhlbavdjai
```

`SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` los inyecta Supabase automáticamente en el runtime de
Edge Functions — no hace falta setearlos a mano.

### Criterio de aceptación
- Cambiar de LAN a túnel a producción no requiere tocar ningún `.ts`, solo `.env` / env vars del servicio de deploy.
- `mobile/.env.example` y `backend/.env.example` reflejan todas las variables reales que el código lee.
