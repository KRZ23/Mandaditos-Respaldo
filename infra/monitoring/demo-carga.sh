#!/usr/bin/env bash
# Prueba de carga en vivo con Grafana (solo local).
#
#   bash infra/monitoring/demo-carga.sh [escenario]     (por defecto 04_picos)
#
# Requisitos: k6, el compose de infra/monitoring arriba, la base aislada
# (backend/perf/preparar_base.sh) y el backend de pruebas en :3100
# (backend/perf/levantar_backend.sh). Abre el tablero "Mandaditos · Pruebas de
# carga" y corre el escenario mandando sus métricas al Prometheus local.
set -euo pipefail
cd "$(dirname "$0")/../../backend/perf"
ESC="${1:-04_picos}"
curl -sf -o /dev/null http://localhost:3100/health || { echo "El backend de pruebas no responde en :3100 (bash backend/perf/levantar_backend.sh)"; exit 1; }
curl -sf -o /dev/null http://localhost:9090/-/ready || { echo "Prometheus local no está arriba (docker compose -f infra/monitoring/docker-compose.yml up -d)"; exit 1; }
open "http://localhost:3001/d/mandaditos-carga?orgId=1&from=now-10m&to=now&refresh=5s" 2>/dev/null || true
K6_PROMETHEUS_RW_SERVER_URL=http://localhost:9090/api/v1/write \
K6_PROMETHEUS_RW_TREND_STATS="p(95),p(99),avg" \
K6_PROMETHEUS_RW_PUSH_INTERVAL=5s \
  k6 run -o experimental-prometheus-rw "escenarios/${ESC}.js"
