#!/bin/sh
# Arma prometheus.yml con:
#   METRICS_TARGET  host:puerto del backend (local: host.docker.internal:3000;
#                   Railway: backend.railway.internal:<PORT>)
#   METRICS_TOKEN   el mismo token que el backend (Authorization: Bearer)
#   RETENTION       cuánto guardar (por defecto 15d)
#   METRICS_TARGET puede llevar varios separados por coma (en local: el backend
#                   de desarrollo y el de pruebas de carga).
#   REMOTE_WRITE=1  acepta escrituras en /api/v1/write: lo usa k6 para mandar
#                   sus métricas en las pruebas de carga. Solo en local.
set -e
: "${METRICS_TARGET:?falta METRICS_TARGET}"
: "${METRICS_TOKEN:?falta METRICS_TOKEN}"

TARGETS=$(printf '%s' "$METRICS_TARGET" | sed "s/[[:space:]]//g; s/,/', '/g")
printf '%s' "$METRICS_TOKEN" > /etc/prometheus/token
chmod 600 /etc/prometheus/token

cat > /etc/prometheus/prometheus.yml <<YML
global:
  scrape_interval: ${SCRAPE_INTERVAL:-15s}
  evaluation_interval: 15s
scrape_configs:
  - job_name: mandaditos-backend
    metrics_path: /metrics
    authorization:
      type: Bearer
      credentials_file: /etc/prometheus/token
    static_configs:
      - targets: ['${TARGETS}']
YML

EXTRA=""
[ "${REMOTE_WRITE:-0}" = "1" ] && EXTRA="--web.enable-remote-write-receiver"

exec /bin/prometheus $EXTRA \
  --config.file=/etc/prometheus/prometheus.yml \
  --storage.tsdb.path=/prometheus \
  --storage.tsdb.retention.time="${RETENTION:-15d}" \
  --web.listen-address=":${PROM_PORT:-9090}"
