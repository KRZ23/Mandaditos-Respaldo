# Contenido 6 · Despliegue a producción v1

El detalle técnico (arquitectura, variables, migración desde Supabase y métricas) está en
`docs/01-despliegue.md`.

## 6.1 Ficha técnica de despliegue

| Campo | Valor |
|---|---|
| Sistema | Mandaditos v1: app móvil + API REST/tiempo real + base de datos |
| URL de la API | `https://api.mandaditos.codigma.pe` (respaldo: `backend-production-19e4.up.railway.app`) |
| Landing y Libro de Reclamaciones | `https://mandaditos.codigma.pe` |
| Plataforma | Railway · proyecto `Mandaditos` · entorno `production` |
| Región | `sfo` (California); borde de entrada `gru1` (São Paulo) |
| Servicio `backend` | Node 22 · Express 5 + Socket.IO · 1 réplica · builder Railpack · `npm run build` / `npm start` |
| Servicio `Postgres` | PostgreSQL 17.11 + pg_cron 1.6 · imagen `infra/postgres` · solo red privada |
| Almacenamiento | Volumen `postgres-data` (base) · volumen `backend-uploads` en `/app/uploads` (archivos) |
| Versión en producción | Commit `3f98819`, PR #5, desplegado el 2026-09-26 22:54 UTC, estado `SUCCESS` |
| Dominio y TLS | CNAME en Cloudflare (sin proxy) · Let's Encrypt, vence el 2026-12-25 con renovación automática · TLS 1.3 |
| Healthcheck | `GET /health`, 120 s |
| App móvil | `pe.mandaditos.app` 1.0.0 (versionCode 2) · AAB firmado por EAS · Play App Signing |
| Distribución | Google Play, prueba cerrada (Alpha) en Perú desde el 2026-09-28 |
| Pagos | Culqi (tarjeta, Yape, Plin), en modo prueba |
| Notificaciones | Expo Push + FCM V1 (proyecto Firebase `mandaditos-pe`) |
| Consumo, 7 días | CPU 0,0006 vCPU de 8 · memoria 163 MB de 8 GB · disco de la base 185 MB |

## 6.2 Estrategia de despliegue

**Entrega continua desde `main`, con healthcheck.** De hecho es un blue-green de una réplica:

1. El trabajo se hace en una rama y entra a `main` por Pull Request.
2. El merge dispara a Railway, que construye la imagen nueva **sin tocar la que está atendiendo**
   (solo si cambió algo en `/backend/**`).
3. Railway arranca la versión nueva y espera a que `/health` responda.
4. Recién entonces mueve el tráfico a la nueva y retira la anterior. Si el healthcheck no pasa en
   120 s, la versión anterior sigue atendiendo: **no hay caída**.

Los cambios de base de datos van aparte y a propósito: el schema se aplica por un proxy TCP
temporal, con el dueño de acuerdo, y el proxy se borra al terminar.

La app se publica por canales: build en EAS, prueba interna, prueba cerrada y, después, producción.

## 6.3 Herramientas utilizadas

| Etapa | Herramienta |
|---|---|
| Código y revisión | Git + GitHub (ramas, Pull Requests) |
| Build y despliegue del backend | Railway (Railpack, healthcheck, rollback, métricas, volúmenes) |
| Imagen de la base | Docker (`infra/postgres/Dockerfile`, sobre `postgres-ssl:17` de Railway) |
| DNS | Cloudflare |
| Certificados | Let's Encrypt, emitidos por Railway |
| Build y firma de la app | EAS Build (Expo) |
| Distribución de la app | Google Play Console |
| Pruebas | k6 (rendimiento, seguridad, casos funcionales) · psql (controles de la base) |
| Observabilidad | Métricas HTTP y de recursos de Railway · logs del servicio |

## 6.4 Plan de rollback

**Cuándo se activa**, con cualquiera de estas señales:

- el healthcheck falla después de un despliegue;
- más de 1 % de respuestas 5xx durante 5 minutos (métricas de Railway);
- el login o la creación de mandados fallan en la prueba de humo posterior al despliegue;
- un p95 por encima de 2 s sostenido.

| Componente | Cómo se vuelve atrás | Tiempo estimado | Verificación |
|---|---|---|---|
| **Backend** | **Camino principal:** `git revert` del merge y PR a `main`; Railway despliega la versión revertida con el mismo healthcheck. **Atajo:** Railway → Deployments → **Rollback**, solo si la API marca esa versión con `canRollback: true`. Hoy la vigente (PR #5) lo tiene, pero la anterior (PR #4) figura `REMOVED` con `canRollback: false`, así que el atajo no está garantizado | 2-5 min | `GET /health` · `k6 run escenarios/06_produccion.js` · login de prueba |
| **Base de datos (cambio de esquema)** | Cada schema tiene su reverso escrito antes de aplicarlo. El del 74: `ALTER TABLE … DISABLE ROW LEVEL SECURITY` y `GRANT EXECUTE … TO PUBLIC`. Antes de un cambio riesgoso, `pg_dump` por el proxy temporal | 5-10 min | `verificar_bd.sql` · conteo de filas por tabla |
| **Base de datos (pérdida de datos)** | Restaurar el último backup del volumen `postgres-data`. **Hoy no se puede: los backups están apagados** (riesgo R11) | — | — |
| **Proveedor completo** | Último recurso: `DATABASE_URL` vuelve a Supabase, que quedó intacto desde el corte del 2026-09-26 (pierde lo escrito desde entonces) | 10 min | `/health` · login |
| **App móvil** | Play Console: detener el lanzamiento del track. Para volver a la versión anterior, subir un build nuevo con el código previo (Play exige un versionCode mayor; EAS lo sube solo) | 30 min + revisión de Google | Instalar desde el track y recorrer el flujo |
| **DNS** | El CNAME de `api.mandaditos` se puede apuntar al dominio de respaldo de Railway | 5 min + propagación | `curl -I https://api.mandaditos.codigma.pe/health` |

**Antes de pedir el rollback**, el responsable revisa los logs del despliegue en Railway y anota la
causa. Después, corre la prueba de humo y las pruebas de seguridad contra la versión restaurada.

## 6.5 Sistema en producción (v1)

| Evidencia | Valor | Fuente |
|---|---|---|
| Disponibilidad | 4 911 peticiones en 7 días, **0 errores 5xx** | `backend/perf/resultados/produccion_railway_7d.md` |
| Latencia en el servidor | p50 de 5 a 26 ms por día | idem |
| Latencia desde Perú | p50 432 ms, p95 1,42 s | `06_produccion.txt` |
| TLS y cabeceras | TLS 1.3, HSTS, CSP, `nosniff`, 301 a HTTPS | `produccion_tls_cabeceras.txt` |
| App publicada | Prueba cerrada en Google Play, Perú | Play Console |
| Políticas públicas | `/privacidad` y `/borrar-cuenta` en el dominio de la API | navegador |

**Demo para la exposición:** abrir la app de la prueba cerrada y recorrer el mandado completo con las
cuentas de prueba (cliente → repartidor → código de entrega → calificación), mostrando en paralelo
`https://api.mandaditos.codigma.pe/health` y las métricas del servicio en Railway.

## 6.6 Pendientes antes del cierre

| Pendiente | Riesgo que cubre |
|---|---|
| Activar los backups de los volúmenes de Railway | R11: sin backups, el rollback de datos no existe |
| Desplegar a producción la rama `docs/apf2-evidencias` (D-01, D-04) y aplicar el schema 74 | D-01 a D-04 |
| Unir a `main` las ramas `feat-chat-reportes-y-notificaciones` y `feat-verificacion-correo` | Sus tablas ya están en producción, pero el código no |
| Pasar Culqi a modo producción | R9 |
| Evaluar el cambio de región | D-08 / R12 |
