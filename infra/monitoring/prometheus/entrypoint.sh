#!/bin/sh
# Arma prometheus.yml con:
#   METRICS_TARGET  host:puerto del backend (local: host.docker.internal:3000;
#                   Railway: backend.railway.internal:<PORT>)
#   METRICS_TOKEN   el mismo token que el backend (Authorization: Bearer)
#   RETENTION       cuánto guardar (por defecto 15d)
set -e
: "${METRICS_TARGET:?falta METRICS_TARGET}"
: "${METRICS_TOKEN:?falta METRICS_TOKEN}"

printf '%s' "$METRICS_TOKEN" > /etc/prometheus/token
chmod 600 /etc/prometheus/token

cat > /etc/prometheus/prometheus.yml <<YML
global:
  scrape_interval: 15s
  evaluation_interval: 15s
scrape_configs:
  - job_name: mandaditos-backend
    metrics_path: /metrics
    authorization:
      type: Bearer
      credentials_file: /etc/prometheus/token
    static_configs:
      - targets: ['${METRICS_TARGET}']
YML

exec /bin/prometheus \
  --config.file=/etc/prometheus/prometheus.yml \
  --storage.tsdb.path=/prometheus \
  --storage.tsdb.retention.time="${RETENTION:-15d}" \
  --web.listen-address=":${PROM_PORT:-9090}"
