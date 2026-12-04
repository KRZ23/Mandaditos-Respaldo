# Monitoreo con Prometheus y Grafana (APF3, observación O-02)

El backend expone `GET /metrics` (formato Prometheus, `backend/src/services/metricas.ts`). Prometheus
lo lee cada 15 s por la red privada y Grafana lo grafica y alerta. Las mismas dos imágenes corren en
local y en Railway: la fuente de datos, el tablero **Mandaditos · Operación** y las 10 alertas vienen
cargados en la imagen, así que nada se configura a mano.

```
backend (/metrics, con token) ──► prometheus (privado, 15 s) ──► grafana (login) ──► correo de alertas
```

## Qué se mide

| Familia | Métricas |
|---|---|
| API | `mandaditos_http_request_duration_seconds` por método, **patrón** de ruta (`/orders/:id`, nunca la URL) y código |
| Proceso | CPU, memoria, event loop, heap (`collectDefaultMetrics`, prefijo `mandaditos_`) |
| Negocio | Repartidores en línea y con GPS reciente, pedidos vivos por estado y rubro, traspasos urgentes, cancelados de la última hora por motivo, completados de la última hora |
| Operación | Alertas push a los admins por tipo, última copia de archivos a R2, conexiones del pool de Postgres, si la lectura del negocio funciona |

`/metrics` **no existe sin `METRICS_TOKEN`** (404) y con un token equivocado responde 401: dice cuánta
gente usa la app y a qué hora.

## Alertas (Grafana, aviso por correo)

| Alerta | Condición | Severidad |
|---|---|---|
| API caída | `up < 1` durante 2 min | error |
| Latencia p95 | > 1,5 s durante 5 min / > 800 ms durante 5 min | error / warning |
| Errores 5xx | > 5 % / > 1 % en 5 min | error / warning |
| Traspaso urgente sin repartidor | > 0 durante 30 min | error |
| Mandados que vencen sin ofertas | ≥ 3 en la última hora | warning |
| Ningún repartidor en línea | 0 durante 15 min | warning |
| Copia de archivos atrasada | > 13 h desde la última | error |
| Fallan las métricas del negocio | durante 5 min | warning |

## En local

```bash
# 1. Token en backend/.env (no se sube) y backend corriendo
echo "METRICS_TOKEN=$(openssl rand -hex 24)" >> backend/.env
cd backend && npm run dev

# 2. Prometheus y Grafana, con el MISMO token
METRICS_TOKEN=<el de backend/.env> docker compose -f infra/monitoring/docker-compose.yml up -d --build

# 3. Grafana: http://localhost:3001  (admin / cambiar-en-local, o GF_ADMIN_PASSWORD)
#    Prometheus: http://localhost:9090/targets  (el backend debe figurar "UP")
```

Los puertos quedan atados a `127.0.0.1`. Sin SMTP en local las alertas se ven en Grafana → Alerting,
pero no mandan correo.

## En Railway (proyecto Mandaditos)

Dos servicios nuevos desde este repo, rama `main`. Ninguno abre Postgres ni `/metrics` a internet.

**1. Backend** — agregar variables:

| Variable | Valor |
|---|---|
| `METRICS_TOKEN` | `openssl rand -hex 24` |
| `LISTEN_HOST` | `::` solo si Prometheus no logra conectarse (red privada solo IPv6) |

**2. Servicio `prometheus`** — Root Directory `infra/monitoring/prometheus`, sin dominio público,
volumen montado en `/prometheus`:

| Variable | Valor |
|---|---|
| `METRICS_TARGET` | `backend.railway.internal:8080` (el backend escucha en el `PORT` que pone Railway: 8080) |
| `METRICS_TOKEN` | `${{backend.METRICS_TOKEN}}` |
| `RETENTION` | `15d` |
| `RAILWAY_RUN_UID` | `0` (el volumen se monta como root; sin esto Prometheus no arranca) |

**3. Servicio `grafana`** — Root Directory `infra/monitoring/grafana`, volumen en
`/var/lib/grafana`, dominio público al puerto 3000 (por ejemplo `grafana.mandaditos.codigma.pe`):

| Variable | Valor |
|---|---|
| `PROMETHEUS_URL` | `http://prometheus.railway.internal:9090` |
| `RAILWAY_RUN_UID` | `0` (igual que Prometheus: sin esto Grafana no puede escribir en su volumen) |
| `GF_SECURITY_ADMIN_PASSWORD` | Una clave fuerte, en el gestor de contraseñas |
| `GF_SERVER_ROOT_URL` | `https://grafana.mandaditos.codigma.pe` |
| `ALERT_EMAIL` | Correo del equipo |
| `GF_SMTP_ENABLED` | `true` |
| `GF_SMTP_HOST` | `smtp.resend.com:465` |
| `GF_SMTP_USER` | `resend` |
| `GF_SMTP_PASSWORD` | Una clave de Resend con acceso de envío |
| `GF_SMTP_FROM_ADDRESS` | Un remitente del dominio verificado en Resend |

**Desplegado el 2026-12-03:** servicios `prometheus` y `grafana` creados con `railway up <carpeta> --path-as-root`
(sin despliegue automático desde GitHub: tras cambiar algo de `infra/monitoring`, repetir ese comando).
Grafana en `https://grafana-production-89381b94.up.railway.app`; la clave de `admin` está en la variable
`GF_SECURITY_ADMIN_PASSWORD` del servicio. La red privada respondió por IPv4: no hizo falta `LISTEN_HOST`.

**4. Comprobar:** en Grafana → Connections → Data sources → Prometheus → *Test*; el tablero debe
mostrar "API arriba = 1". Forzar una alerta de prueba desde Alerting → Contact points → *Test*.

Costo esperado en Hobby: Prometheus y Grafana usan unos 150-300 MB de RAM entre los dos, más el disco
de 15 días de métricas (pocos MB con este volumen de series).

## Pruebas de carga en vivo (solo local)

Tablero **Mandaditos · Pruebas de carga**: arriba lo que genera k6 (usuarios virtuales, peticiones por
segundo, fallas, comprobaciones, latencia vista por k6) y abajo lo que sufre el backend de pruebas
(latencia p50/p95 con los umbrales de 800 ms y 1,5 s, códigos de respuesta, CPU, event loop, memoria,
conexiones a Postgres y rutas más lentas).

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"   # psql, para preparar la base
bash backend/perf/preparar_base.sh                  # base aislada mandaditos_k6
bash backend/perf/levantar_backend.sh &             # backend de pruebas en :3100
bash infra/monitoring/demo-carga.sh 04_picos        # abre el tablero y corre el escenario
```

En local, Prometheus lee los dos backends (3000 y 3100) cada 5 s y acepta las métricas de k6
(`REMOTE_WRITE=1`). En Railway nada de eso está activo. En la base de pruebas Courier nace apagado,
como en producción: para que los escenarios que usan comercios no reciban 409, encenderlo ahí con
`update platform_settings set value='true' where key='courier_enabled'`.

Corrida del 2026-12-03 (04_picos, de 10 a 300 usuarios en 10 s): 36.012 peticiones, 197 por segundo,
0 % de fallas, 100 % de comprobaciones, API p95 22 ms y login p95 5,3 s (bcrypt limitado por CPU).
