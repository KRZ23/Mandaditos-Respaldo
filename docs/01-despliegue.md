# 1. Despliegue en producción

> Estado al 2026-10-07. Fuentes: `plan/78-railway-produccion.md`, `plan/79-lanzamiento-play.md`,
> `infra/postgres/README.md` y la configuración leída en vivo desde la API de Railway.

## 1.1 Arquitectura desplegada

```mermaid
flowchart LR
    subgraph Clientes
        APP["App Android<br/>Expo SDK 56 · EAS Build<br/>Google Play (prueba cerrada)"]
        WEB["Landing + Libro de Reclamaciones<br/>mandaditos.codigma.pe"]
    end

    subgraph Cloudflare["Cloudflare DNS"]
        DNS["CNAME api.mandaditos → Railway<br/>(sin proxy, nube gris)"]
    end

    subgraph Railway["Railway · proyecto Mandaditos · entorno production"]
        EDGE["Borde de Railway (gru1, São Paulo)<br/>TLS 1.3 · Let's Encrypt · HTTP→HTTPS 301"]
        subgraph BE["Servicio backend (región sfo, 1 réplica)"]
            API["Express 5 + Socket.IO<br/>Node 22 · npm start"]
            VOL1[("Volumen backend-uploads<br/>/app/uploads")]
        end
        subgraph DB["Servicio Postgres"]
            PG[("Postgres 17.11 + pg_cron 1.6<br/>imagen infra/postgres")]
            VOL2[("Volumen postgres-data")]
        end
    end

    subgraph Terceros
        CULQI["Culqi<br/>(tarjeta, Yape, Plin)"]
        FCM["Expo Push / FCM V1"]
        MAIL["Resend (correo)"]
        OSM["OpenFreeMap · Nominatim · OSRM"]
    end

    APP -- "HTTPS / WSS" --> DNS --> EDGE --> API
    WEB -- "HTTPS (CORS restringido)" --> DNS
    API -- "red privada de Railway<br/>SSL" --> PG
    API --- VOL1
    PG --- VOL2
    CULQI -- "webhook Basic Auth" --> EDGE
    API --> FCM
    API --> MAIL
    APP --> OSM
    APP --> CULQI
```

> El archivo `diagrama_despliegue.mmd` de la raíz es el diseño inicial (AWS, NestJS, Stripe) y ya
> no describe lo desplegado. El diagrama vigente es el de arriba.

| Pieza | Dónde corre | Detalle |
|---|---|---|
| API REST + Socket.IO | Railway, servicio `backend` | Raíz `/backend`, builder Railpack, `npm run build` (tsc) y `npm start` (`node dist/index.js`), Node 22.x fijado en `engines` |
| Base de datos | Railway, servicio `Postgres` | Imagen propia `infra/postgres`: la oficial `postgres-ssl:17` de Railway + `postgresql-17-cron`. Mayor fija, nunca `:latest` |
| Archivos subidos | Volumen `backend-uploads` en `/app/uploads` | Fotos de chat, documentos de repartidores, recibos. Sin URL pública |
| Dominio | `api.mandaditos.codigma.pe` | CNAME en Cloudflare (sin proxy) + TXT `_railway-verify`; certificado emitido y renovado por Railway |
| App móvil | EAS Build → Google Play | `pe.mandaditos.app`, versión 1.0.0 (versionCode 2), AAB firmado; Play App Signing activo |
| Landing | `mandaditos.codigma.pe` | `VITE_API_URL=https://api.mandaditos.codigma.pe` |

## 1.2 Entrega continua

| Paso | Cómo |
|---|---|
| Fuente | Repo `KRZ23/Mandaditos-SAC`, rama **`main`** |
| Disparador | Cada merge a `main` que toque `/backend/**` (`watchPatterns`) despliega el backend. El servicio Postgres no se reconstruye cuando su imagen no cambia: en el último merge figura `SKIPPED` |
| Flujo de trabajo | Rama de feature → Pull Request → merge a `main` → Railway construye y despliega |
| Healthcheck | `GET /health`, 120 s de margen. Si la versión nueva no responde, Railway no corta el tráfico a la anterior (despliegue sin caída) |
| Reinicio | Política `ON_FAILURE` (configurada en el ciclo 78) |
| Rollback | `git revert` del merge y PR a `main`; o el botón Rollback de Railway cuando la versión anterior lo permite (ver plan de rollback en `apf2/6-despliegue.md`) |

Historial real del servicio `backend` (API de Railway, 2026-10-07):

| Fecha (UTC) | Commit | Origen | Estado |
|---|---|---|---|
| 2026-09-26 22:53 | `3f98819` | PR #5 · IP real del cliente detrás de Railway (`TRUST_PROXY=2`) | `SUCCESS` (activo) |
| 2026-09-26 22:23 | `3256ecd` | PR #4 · Desacoplamiento de Supabase y preparación para Railway | `REMOVED` (reemplazado por el siguiente) |

## 1.3 Variables de entorno

Los valores viven solo en Railway; en el repositorio está únicamente `backend/.env.example`
con valores de ejemplo. Variables configuradas en producción (solo nombres):

`DATABASE_URL`, `JWT_SECRET`, `TRUST_PROXY`, `CORS_ORIGINS`, `TZ`, `DRIVER_REQUIRES_REVIEW`,
`GEOFENCE_ENABLED`, `GEOFENCE_RADIUS_M`, `CULQI_PUBLIC_KEY`, `CULQI_SECRET_KEY`,
`CULQI_WEBHOOK_USER`, `CULQI_WEBHOOK_PASS`, `LEGAL_NAME`, `LEGAL_ADDRESS`, `MAIL_FROM`,
`MAIL_FROM_NAME`, `RESEND_API_KEY`.

- `DATABASE_URL` usa referencias de Railway (`${{Postgres.RAILWAY_PRIVATE_DOMAIN}}`): la base
  se alcanza solo por la red privada. **No tiene proxy TCP público.**
- `JWT_SECRET` es obligatorio: el proceso no arranca sin él (ver [seguridad](02-seguridad.md)).
- `TRUST_PROXY=2`: medido en el ciclo 78. Con `1`, `req.ip` era la IP del borde y el límite
  de login se compartía entre todos los usuarios.
- `DRIVER_REQUIRES_REVIEW=true`: un repartidor nuevo no reparte hasta que se aprueban sus
  documentos (DS 006-2025-MTC).

## 1.4 Migración de Supabase a Railway (2026-09-26)

Supabase se usaba solo como Postgres. Se migró a un Postgres propio en Railway para tener base
y backend en el mismo proveedor y la misma red privada.

1. **Ensayo en local** con la misma imagen: `pg_dump` con el cliente 17 de la imagen,
   restore, comparación. Encontró un error del procedimiento (el esquema `extensions` con
   `uuid-ossp` debía crearse antes del restore; sin eso fallaban 326 sentencias) y se corrigió.
2. **Resultado del ensayo:** restore con exit 0 y 0 errores. Supabase = local en las 49 tablas
   (conteo exacto de filas), 10 secuencias, 135 índices, 212 constraints, 12 funciones y
   14 triggers. pg_cron con sus 2 jobs.
3. **Corte:** se detuvo el backend anterior (sin escrituras), dump final, restore en Railway por
   un proxy TCP temporal, conteos idénticos, jobs de pg_cron recreados, **proxy borrado**.
4. **Smoke test** sobre la URL de Railway y luego sobre el dominio: `/health`, `/privacidad`,
   login contra la base, Socket.IO y CORS de la landing.
5. **Supabase** quedó intacto y sin uso como respaldo; se deja pausar por inactividad.

La reconstrucción del esquema desde los archivos del repositorio se comprueba con
`backend/scripts/replay_schema.sh`: las 70 migraciones de `backend/src/schema/` corren en orden
sobre una base vacía. Se volvió a ejecutar el 2026-10-07 para las pruebas de rendimiento:
**70 archivos, 0 fallos.**

## 1.5 Estado medido de producción (2026-10-07)

Detalle completo en [`backend/perf/resultados/produccion_railway_7d.md`](../backend/perf/resultados/produccion_railway_7d.md).

| Indicador (últimos 7 días) | Valor |
|---|---|
| Peticiones atendidas | 4 911 |
| Errores de servidor (5xx) | **0 (0 %)** |
| Latencia en el borde, p50 diario | 5 a 26 ms |
| Latencia en el borde, p95 diario | 26 a 414 ms |
| CPU del backend (prom. / máx.) | 0,0006 / 0,0022 vCPU de 8 disponibles |
| Memoria del backend | 163 MB de 8 GB |
| Disco de Postgres | 185 MB |

## 1.6 Pendientes del despliegue

| Pendiente | Riesgo | Responsable |
|---|---|---|
| **Backups** de los volúmenes `postgres-data` y `backend-uploads` | Alto: hoy una pérdida del volumen no tiene copia. La API responde "Not Authorized": requiere rol admin en el workspace | Dueño del workspace |
| Aplicar `src/schema/74_rls_y_privilegios_post_railway.sql` en producción | Bajo (ver [seguridad §2.6](02-seguridad.md#26-hallazgos-y-correcciones)) | Dueño, con proxy temporal |
| `RESEND_API_KEY` en Railway (y borrar `ZEPTOMAIL_TOKEN`/`ZEPTOMAIL_URL`) + dominio verificado en Resend | Sin ellos ningún correo sale: ni el código de verificación ni la recuperación | Dueño |
| Culqi en modo live (`sk_live`, `pk_live`) | Hoy ningún pago cobra dinero real | Dueño |
| Región del backend: `sfo` (California) | Suma latencia desde Perú (ver [rendimiento §3.6](03-pruebas-rendimiento.md#36-producción-latencia-real-desde-perú)) | Evaluar `us-east` |
