# Ciclo 13 — Deploy y configuración de entornos

**Depende de:** Ciclo 07 (backend Express), migración a Supabase, Ciclo 09 (pagos vía Supabase Edge Functions)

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

`supabase/functions/stripe-checkout` y `supabase/functions/stripe-webhook` corren en la infraestructura de Supabase, no en el backend Express — no necesitan `EXPO_PUBLIC_API_URL`. Sus secrets se configuran aparte:

```
supabase secrets set STRIPE_SECRET_KEY=sk_live_...
supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_...
```

`SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` los inyecta Supabase automáticamente en el runtime de Edge Functions — no hace falta setearlos a mano.

### Criterio de aceptación
- Cambiar de LAN a túnel a producción no requiere tocar ningún `.ts`, solo `.env` / env vars del servicio de deploy.
- `mobile/.env.example` y `backend/.env.example` reflejan todas las variables reales que el código lee.
