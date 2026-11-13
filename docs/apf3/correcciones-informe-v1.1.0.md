# Correcciones al informe APF3 v1.1.0

Revisión del informe `APF3_Informe_Mandaditos_v1.1.0.pdf` (52 páginas) contra el repositorio, Railway
y las pruebas que existen. La consigna de la exposición pide **evidencias reales** (base de datos,
seguridad, pruebas y producción) y **demostrar el sistema desplegado funcionando**: lo que sigue es
lo que el docente puede contrastar y hoy no coincide.

No incluye CI ni backups: esos apartados se reemplazan por `informe-backups-y-ci.md`.

## A. Datos que contradicen la realidad (corregir sí o sí)

Comprobados el 2026-11-04.

| # | Sección | El informe dice | Lo que hay | Cómo comprobarlo | Corrección |
|---|---|---|---|---|---|
| 1 | Varias (§14.2 O-03, §17.8, §19.5, Anexo B) | Etiqueta `v1.1.0`, publicada el 2026-10-30 21:40 UTC | **No existe ningún tag** en el repositorio | `git tag -l` (vacío) | Crear el tag **hoy** (con la fecha real) o quitar la mención. No se debe fechar hacia atrás |
| 2 | §14.2 O-08, §14.3, §19.5, 19.4 | Región `us-east` (Virginia); p95 de 1,42 s a 680 ms por el cambio de región | Backend y Postgres están en **`sfo`** (California) | Railway, configuración de los servicios | Quitar el cambio de región; el p95 medido desde Perú es el de `docs/03-pruebas-rendimiento.md` (p50 432 ms) |
| 3 | O-04, §15.3, §15.4, §16.2 SRV-REC-03, §18.6, §19 | Culqi en producción para Courier; split pendiente | Producción usa **Mercado Pago** (variables `MP_*`); Culqi quedó descartado por no tener split | Variables del servicio `backend` en Railway; `plan/81-mercadopago-split.md` | Reescribir todo lo de pagos con Mercado Pago (cobro 1:1 a la cuenta del comercio, Yape y tarjeta). Cambia el residual O-04b: ya no es "split de Culqi" |
| 4 | §19.1, §19.3, §17.5, §17.6 | Entorno de staging, ensayo del rollback ahí, `staging.mandaditos.codigma.pe` | Railway tiene **solo el entorno `production`** | `list-services` del proyecto | Crear el entorno (propuesta al final) o quitar staging |
| 5 | §18.2, §14.3, resumen | Prueba de **400 usuarios, 380 req/s**, CPU 62 %, 18 conexiones | Lo medido en el repo llega a **250 usuarios, 239 req/s** | `backend/perf/resultados/`, `03_estres.js` | Usar la corrida nueva de 400 usuarios (`08_400_usuarios`) y decir que es **local**; el CPU y la memoria de Railway no están medidos |
| 6 | Resumen, §14.3, §16, §19.5 | 62 tablas, 62 con RLS, 14 vistas | **69 tablas, 68 con RLS, 11 vistas**. La que no tiene RLS es `schema_migrations` | Consulta a `pg_class` sobre la copia local de producción | Corregir a 69/68 y explicar la excepción (tabla del propio runner de migraciones, sin acceso desde la API) |
| 7 | §14.3, §19.5 | App 1.1.0, versionCode 3, 50 probadores | `mobile/app.json` dice **1.0.0** | `grep version mobile/app.json` | Alinear con lo publicado en Play; confirmar el número de probadores en la consola |
| 8 | §15.2 | 47 commits: 22 feat, 12 fix, 8 docs; **7 PR** | 47 commits (coincide), pero **18 feat, 14 fix, 12 docs, 2 test, 1 chore**; **15 PR** unidos | `git log --since=2026-10-19 --until=2026-10-31 --no-merges` y `gh pr list` | Usar las cifras reales |
| 9 | §17.5, §19.2, rúbrica de `main` | "1 aprobación obligatoria, historial lineal, ramas se borran al fusionar" | Hasta el 04-nov **`main` no tenía ninguna protección**. Hoy exige el check de CI; sin revisiones, sin historial lineal | API de GitHub: `branches/main/protection` | Describir la protección real |
| 10 | §17.5 | Pipeline con calidad, pruebas, seguridad (`npm audit`, `gitleaks`), build, staging y producción | El CI real es `tsc` + base reconstruida + pruebas | `.github/workflows/ci.yml` | Ver `informe-backups-y-ci.md` §4 |
| 11 | Portada | Docente: Donayre Monteza | Las diapositivas dicen **Tavara Ramos, Anthony Paul** | Diapositivas de la consigna | Corregir el nombre |
| 12 | Portada | 6 integrantes (incluye a Yovera Coveñas, Anderson Joel) | El APF2 lista 5 | `backend/perf/generar_informe_apf2.py` | Confirmar con el equipo |
| 13 | §17.7, §19.8 | Migración "aplicada a mano con `psql -f` sobre un clon" | Desde el 30-oct las migraciones **se aplican solas** como pre-deploy (`npm run migrate`) y abortan el despliegue si fallan | `preDeployCommand` en Railway; `backend/src/migrate.ts` | Describir el mecanismo real; es mejor que el que dice el informe |

## B. Lo que el informe declara y no hay evidencia de que exista

No se pudo verificar. Si existen, se muestran en vivo; si no, se quitan o se reemplazan.

| Afirmación | Dónde | Qué pasó al buscarlo |
|---|---|---|
| Jira Service Management, proyecto `MDT`, 64 tickets de octubre, CSAT 4,6 (n=44), colas SOPORTE/ACCESOS/AMBIENTES/CAMBIO, SLA de 92,2 % | §16, §19 | **Verificado con captura del sitio (04-nov): era Jira Software, sin JSM, y solo existía `SCRUM`. Desde entonces hay un proyecto `MDT` en Jira Software (ver `jira-implantacion.md`); sigue sin haber JSM, portal, SLA con temporizadores ni datos de octubre.** Un solo espacio, "Equipo Mandaditos", clave `SCRUM`, tablero Sprint 1, ~19 tickets (11 finalizados, 3 en revisión, 5 descartados), todos tareas académicas. Sin portal, colas, SLA ni encuestas. "Collect IT requests" figura como "Try": JSM sin activar |
| Métricas del sprint "del tablero de Jira": 44 de 48 puntos del Sprint 6 | §15.2 | El tablero visible es el del **Sprint 1** y tiene ~19 tickets; esa fuente no sustenta los 44 de 48 |
| Los RFC y el postmortem viven en la cola `CAMBIO` de JSM | §17.8 | No existe esa cola. Los registros reales están en `registro-de-cambios.md` |
| UptimeRobot, alertas, "12 alertas activas", MTTD de 5 min | §14.2 O-14, §18.8 | Sin rastro en el repo ni en la configuración |
| 14 RFC en el Sprint 6; CAB martes y jueves; métricas DORA | §15.7, §17 | Los RFC reales son los de `registro-de-cambios.md` (4, del 04-nov) |
| Dashboard de capacidad | §18.7 | El propio informe lo llama "propuesto"; la figura 32 es una maqueta |
| Backups diarios del volumen y "restauración ensayada el 2026-10-22" | O-01, §19 | Contradice Railway (Hobby, sin backups de volumen). Ver el informe de backups |
| Sentry | §18.8 | Dice "en evaluación": correcto |

## C. Lo que sí está bien y conviene conservar

- La estructura de las secciones 14 a 19, que sigue los 6 contenidos de la consigna.
- La matriz observación → acción → estado y el criterio de cierre en cuatro estados.
- Declarar los residuales con responsable y fecha, en vez de cerrar de forma artificial.
- El modelo de proyección de capacidad y los disparadores de escalado (sección 18.3 a 18.5).
- Que el informe diga que la fase 2 de escalabilidad "está diseñada, no implementada".
- La tabla de rollback por componente (backend, esquema, datos, app, DNS, secretos, pagos).
- Las pruebas del §19.7 que son reales (healthcheck, login, ciclo del mandado, código de entrega, RLS).

## D. Reemplazos con datos reales

### Catálogo de solicitudes (§16.2) con lo que el sistema ya hace

| Servicio | Tipo | Cómo se atiende hoy | Evidencia |
|---|---|---|---|
| Alta de repartidor | Acceso | `POST /admin/drivers` o `npm run crear-repartidor`, con motivo obligatorio | `admin_audit` |
| Habilitar a un cliente como repartidor | Acceso | `POST /admin/users/:id/enable-driver` | `admin_audit` (`DRIVER_ENABLED`) |
| Alta de comercio | Acceso | Panel de administración, con invitación | `admin_audit` (`MERCHANT`) |
| Suspender o restaurar una cuenta | Acceso | `POST /admin/users/:id/suspend` y `/restore` | `admin_audit` |
| Revisión de documentos del repartidor | Recurso | Bandeja `GET /admin/documents/pending` | `driver_documents` |
| Reembolso | Recurso | `POST /admin/orders/:id/refunds` y reintento de fallidos | `refunds` |
| Reclamo formal | Recurso externo | Libro de Reclamaciones (app y web), plazo legal | `claims` |
| Borrado de cuenta | Información/Acceso | App o formulario web `/borrar-cuenta` | `account_deletion_requests` |
| Reporte de abuso en el chat | Información | `POST /orders/:id/report`; bandeja del admin | `chat_reports` |
| Restaurar un backup | Recurso | Procedimiento de `informe-backups-y-ci.md` §7 | `docs/apf3/simulacros.md` |

### Cómo medir el SLA con datos reales

```sql
-- Solicitudes de borrado de cuenta resueltas y tiempo de resolución
SELECT count(*) AS solicitudes,
       round(avg(extract(epoch FROM (handled_at - requested_at)) / 3600)::numeric, 1) AS horas_promedio
  FROM account_deletion_requests WHERE handled_at IS NOT NULL;

-- Acciones administrativas por tipo (todas con motivo)
SELECT action, count(*) FROM admin_audit GROUP BY action ORDER BY 2 DESC;

-- Reclamos por estado
SELECT status, count(*) FROM claims GROUP BY status;
```

Las tres consultas se probaron contra la copia local de producción (los nombres de columnas son los
del esquema). En producción se ejecutan solo en lectura.

## E. Orden de trabajo

| Prioridad | Qué | Esfuerzo | Quién |
|---|---|---|---|
| 1 | Corregir los 13 puntos de la sección A | 3-4 h | Quien mantiene el informe |
| 2 | ~~Jira~~ **Hecho el 04-nov:** proyecto MDT en Jira Software con flujo, colas y catálogo (`jira-implantacion.md`). Falta reescribir el §16 con el texto de reemplazo de ese documento: **Jira Software, no JSM**, datos desde noviembre | 1 h | Equipo |
| 3 | Reemplazar §14.2 O-01, §17.5 y §19 de backups por `informe-backups-y-ci.md` | 1 h | Equipo |
| 4 | Corrida de 400 usuarios y datos de capacidad | Hecho (ver `docs/apf3/capacidad-400-usuarios.md`) | — |
| 5 | Entorno de desarrollo en Railway (ver abajo) | 2-3 h | Dueño |
| 6 | Crear UptimeRobot (gratis, 5 min) y capturar el panel | 15 min | Dueño |
| 7 | Etiquetar la versión que se presenta | 5 min | Dueño |
| 8 | Ensayar la exposición con `guion-exposicion.md` | 1 h | Todo el equipo |
