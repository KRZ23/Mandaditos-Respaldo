# Ciclo 78 — Producción en Railway: backend, Postgres propio y adiós a Supabase

> **Estado: completado (2026-09-27).** Base y backend corren en Railway detrás de
> `https://api.mandaditos.codigma.pe`; la landing y las builds de EAS ya apuntan ahí. Lo que quedó
> pendiente —backups, correo, Culqi en vivo— pasó al [plan 79](79-lanzamiento-play.md).

## Decisiones del dueño

- Rama de despliegue: **`main`** (se mergea `Feat-Desacoplamiento-supabase` por PR antes).
- `JWT_SECRET`: se **reutiliza** el actual; las sesiones abiertas siguen valiendo.
- Desarrollo local: **Postgres en Docker** (`mandaditos-pg-local`, misma imagen que Railway).
- Migración completa ahora: base y backend quedan listos en Railway en este ciclo.

## Por qué ahora

- El backend solo corre en la PC del dueño detrás de ngrok. La app, la landing y el Libro de
  Reclamaciones necesitan una URL pública estable: `https://api.mandaditos.codigma.pe`.
- Supabase se usa **solo como Postgres**. La app no importa `config/supabase.ts`, Culqi vive en el
  backend (`/webhooks/culqi`) y no hay Auth ni Storage de Supabase. Tener la base en otro proveedor
  que el backend es latencia y una cuenta más, sin ninguna ventaja.
- El terreno ya está preparado: `infra/postgres` (Postgres 17 + pg_cron, probado), el esquema sin
  dependencias de Supabase (`011e5a8`, schema 70) y `replay_schema.sh` en verde.

## Lo que se sabe (medido el 2026-09-26)

| | Valor |
|---|---|
| Base en Supabase | Postgres 17.6, **17 MB**, 49 tablas y 11 vistas en `public` |
| Extensiones | `uuid-ossp`, `pgcrypto`, `pg_cron` (las de Supabase —vault, hypopg, index_advisor— no se migran) |
| Jobs pg_cron | `purge-gps-history` `30 3 * * *` · `purge-chat` `0 4 * * *` |
| Archivos subidos | `backend/uploads`: 5 archivos, 32 KB (documentos, recibos, fotos de chat) |
| Backend | `npm run build` (tsc) + `npm start` (`node dist/index.js`), lee `PORT` |
| `pg_dump` local | 18.6 → se usa el `pg_dump` 17 de la imagen `mandaditos-postgres-cron:17` para no generar un dump que un servidor 17 no entienda |

## Arquitectura destino

```
Railway · workspace "Eduardo Paiva's Projects" · proyecto "Mandaditos"
├── Postgres  (infra/postgres, Dockerfile)  volumen /var/lib/postgresql/data  + backups
└── backend   (backend/, Railpack)          volumen /app/uploads
        DATABASE_URL = red privada de Railway → Postgres
        dominio: api.mandaditos.codigma.pe   (CNAME en GRIS + TXT; certificado de Railway)

Clientes:  landing  VITE_API_URL=https://api.mandaditos.codigma.pe  (+ CORS_ORIGINS en backend)
           app      EXPO_PUBLIC_API_URL=https://api.mandaditos.codigma.pe  (eas.json preview/production)
```

`api.mandaditos.codigma.pe` son dos niveles de subdominio: el certificado universal de Cloudflare no
lo cubre, así que va **sin proxy** y lo certifica Railway (igual que `www.mandaditos`). Para una API
con Socket.IO es hasta mejor: Cloudflare no corta conexiones largas.

## Partes

Cada parte tiene un responsable: **O** = orquestador (sesión principal), **A/B/C** = subagentes,
**D** = dueño (pasos de panel que no se automatizan).

### Parte 0 — Orquestación (O)

- Bitácora compartida en `.claude/orquestacion/bitacora.md` (fuera de git).
- Hook `SubagentStart`: le inyecta a cada subagente la bitácora actual como contexto.
- Hook `SubagentStop`: agrega a la bitácora qué agente terminó y su resumen final.
- Cada subagente deja su informe completo en `.claude/orquestacion/reportes/<parte>.md`.

### Parte 1 — App: `eas.json` (subagente A)

- `preview` y `production`: `EXPO_PUBLIC_API_URL=https://api.mandaditos.codigma.pe`,
  `EXPO_PUBLIC_LEGAL_NAME`, `EXPO_PUBLIC_LEGAL_ADDRESS`, `EXPO_PUBLIC_LIBRO_URL`.
- `development` no se toca (sigue en la LAN).
- Verificación: `npx tsc --noEmit`, JSON válido, y que ningún perfil de producción quede con
  `http://` o `REEMPLAZAR`.

### Parte 2 — Ensayo de migración en local (subagente B)

Sin tocar Railway ni escribir en Supabase: solo lecturas contra Supabase.

1. `pg_dump --schema=public --no-owner --no-privileges -Fc` con el cliente 17 de la imagen.
2. Levantar `mandaditos-postgres-cron:17` en Docker y restaurar. **Debe restaurar sin errores.**
3. Recrear los dos jobs de pg_cron.
4. Comparar **conteo de filas por tabla** Supabase vs local (las 60) y el valor de las secuencias.
5. Levantar el backend local contra esa base (puerto aparte, sin tocar el `dev:tunnel` del dueño)
   y hacer smoke test: `/health`, `/privacidad`, `GET /merchants?lat&lng`.

### Parte 3 — Backend listo para Railway (subagente C, en paralelo con la 2)

- Auditar build y arranque tal como los haría Railway (`npm ci && npm run build && npm start`),
  versión de Node, `engines`.
- ~~`railway.json`~~: Railway deprecó ese formato para servicios nuevos. El servicio se configura
  por CLI: root `/backend`, build `npm run build`, start `npm start`, healthcheck `/health` (120 s),
  restart `ON_FAILURE`.
- Confirmar la ruta de `UPLOADS_DIR` dentro del contenedor para montar el volumen.
- Lista de variables de producción: cuáles se copian del `.env` actual, cuáles cambian
  (`DATABASE_URL`, `CORS_ORIGINS`, `APP_URL`, `TRUST_PROXY`, `DRIVER_REQUIRES_REVIEW=true`, legales)
  y cuáles sobran (`SUPABASE_*`, `DB_*`). Sin escribir ningún valor secreto en el informe.

### Parte 4 — Infra en Railway (O)

1. Crear el proyecto **Mandaditos** en el workspace de Eduardo Paiva (CLI).
2. Servicio **Postgres** desde este repo, root `infra/postgres`, volumen, variables, backups.
3. Servicio **backend** desde este repo, root `backend`, rama acordada, volumen de uploads.
4. Variables del backend (ver parte 3). Los secretos los pega el dueño o salen de `.env` por CLI,
   nunca por el chat.

### Parte 5 — Corte (O + D, en la ventana acordada)

1. D detiene su `dev:tunnel` (deja de haber escrituras en Supabase).
2. Dump final de Supabase y restore en el Postgres de Railway (proxy TCP temporal), **con el
   procedimiento de `infra/postgres/README.md`**: el esquema `extensions` con `uuid-ossp` va antes
   del restore, o fallan 326 sentencias.
3. Jobs de pg_cron, conteo por tabla contra Supabase, secuencias.
4. Copiar los 5 archivos de `uploads` al volumen del backend.
5. Deploy del backend y smoke tests contra la URL de Railway.

### Parte 6 — Dominio (O + D)

- O agrega `api.mandaditos.codigma.pe` al servicio backend.
- D crea en Cloudflare el CNAME (**gris**) y el TXT `_railway-verify.api.mandaditos`.
- O verifica certificado, `/health` y Socket.IO por el dominio.

### Parte 7 — Conectar a los clientes (O)

- Landing: `VITE_API_URL` y redeploy; el Libro registra un reclamo de prueba en la base nueva.
- Culqi: la URL del webhook en el panel de Culqi pasa a `https://api.mandaditos.codigma.pe/webhooks/culqi` (D).
- App: build `preview` con EAS apuntando al dominio nuevo (D).
- Desarrollo local: `backend/.env` apunta al contenedor `mandaditos-pg-local` (Docker, puerto
  55432), que se refresca con un dump de producción cuando haga falta.

### Parte 8 — Retiro de Supabase

- Supabase queda **intacto y sin uso** como respaldo. Nada se borra.
- Decisión del dueño (2026-09-29): **se deja que se pause solo** por inactividad; no se pausa a mano.
- `AGENTS.md` ya describe las bases nuevas. Quedan restos a limpiar: `SUPABASE_*` en los `.env` y
  `mobile/src/config/supabase.ts`.

## Riesgos y cómo se cubren

| Riesgo | Cobertura |
|---|---|
| El restore falla en Railway | La parte 2 lo ensaya antes con la misma imagen; Supabase sigue intacto |
| Escrituras durante el dump | El dueño detiene su backend en el corte; la base es chica (segundos) |
| Se pierden los uploads en un deploy | Volumen montado en la ruta real de `UPLOADS_DIR` |
| Sin backups (Supabase los hacía solo) | Backups del volumen de Postgres activados en la parte 4 |
| pg_cron no corre | La imagen lo trae; se verifica en `cron.job_run_details` al día siguiente |
| Rollback | Volver `DATABASE_URL` a Supabase y reiniciar: la base vieja no se tocó |

## Resultados

- **Parte 1:** `eas.json` listo; `app.config.js` ya apaga el tráfico http en preview/production.
- **Parte 2:** el restore del README fallaba (`extensions.uuid_generate_v4`); corregido. Con el
  procedimiento nuevo: exit 0, 0 errores, y Supabase = local en las 49 tablas (count exacto), 10
  secuencias, 135 índices, 212 constraints, 12 funciones y 14 triggers. pg_cron con los 2 jobs.
  El backend no se arrancó contra la copia: tiene 7 `push_tokens` reales y los barridos mandan push
  sin clave que se pueda vaciar. El smoke test se hace en Railway.
- **Parte 3:** build limpio con Node 22; `engines` fijado; `DB_SSL=false` para un Postgres sin SSL;
  4 PDF de documentos de repartidor que estaban versionados salen del índice de git.
  Variables nuevas: `TRUST_PROXY`, `CORS_ORIGINS`, `DRIVER_REQUIRES_REVIEW`, `LEGAL_*`, `TZ=America/Lima`.
- **Partes 4-5 (2026-09-26):** proyecto `Mandaditos` (`36506fe8…`) con `Postgres` (volumen
  `postgres-data`) y `backend` (volumen `backend-uploads` en `/app/uploads`), ambos desde `main`.
  Restore en Railway: exit 0, conteos idénticos a Supabase, 2 jobs de pg_cron. Proxy TCP de la base
  borrado después. Smoke test en `backend-production-19e4.up.railway.app`: `/health`, `/privacidad`,
  login contra la base, Socket.IO y CORS de la landing, todo bien.
- **Parte 6:** `api.mandaditos.codigma.pe` con certificado de Let's Encrypt (vence 2026-12-25,
  Railway lo renueva), `/health`, `/privacidad`, Socket.IO y CORS de la landing verificados por el
  dominio. CNAME en gris a `9wuiduhj.up.railway.app`.
- **Parte 7:** landing con `VITE_API_URL=https://api.mandaditos.codigma.pe`; `eas.json` apuntando al
  dominio; builds `production` (versión 2) y `preview` hechas en EAS.
- **IP real del cliente (PR #5):** en Railway `req.ip` salía con la IP del borde (46.151.194.x) y el
  límite de login se compartía entre todos. Medido con un servicio de eco: la cadena es
  `cliente, borde`. `TRUST_PROXY` acepta ahora un número; Railway usa `2`. Verificado con la IP real.
- **Servicio sobrante:** el proyecto se creó desde el repo y Railway agregó un servicio
  `Mandaditos-SAC` que construía la raíz y fallaba. El dueño lo borró.
- **Base de desarrollo:** `mandaditos-pg-local` en `127.0.0.1:55432`, credenciales en
  `backend/.env.docker` (fuera de git). Ver `AGENTS.md` → Base de Datos.
- **Pendientes** (siguen en el [plan 79](79-lanzamiento-play.md)): backups de los volúmenes (piden rol
  admin en el workspace), `RESEND_API_KEY` vacía, `backend/.env` todavía apunta a Supabase. Los 5
  uploads de prueba no se copian al volumen, por decisión del dueño.
