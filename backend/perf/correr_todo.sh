#!/usr/bin/env bash
# ============================================================
# MANDADITOS SAC - Corre toda la batería y deja la evidencia en resultados/
# ============================================================
# Requisitos: Docker con mandaditos-pg-local arriba, k6 >= 0.54, Node 22.
# Duración total: ~20 min. Uso (desde backend/):  bash perf/correr_todo.sh
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p resultados

bash preparar_base.sh

# Un backend nuevo por escenario, para que ninguno herede el estado del
# anterior: los límites de peticiones viven en memoria (la prueba de seguridad
# agota a propósito el de login de una IP) y tras el pico de logins el proceso
# sigue un rato hasheando contraseñas de peticiones que k6 ya abandonó.
BACK=
levantar() {
  [ -n "$BACK" ] && kill "$BACK" 2>/dev/null && wait "$BACK" 2>/dev/null || true
  bash levantar_backend.sh >> resultados/backend.log 2>&1 &
  BACK=$!
  until curl -sf http://localhost:3100/health >/dev/null; do sleep 1; done
}
trap '[ -n "$BACK" ] && kill $BACK 2>/dev/null || true' EXIT

# Seguridad de la base: estructura reconstruida desde src/schema/.
set -a; . ../.env.docker; set +a
PGPASSWORD="$POSTGRES_PASSWORD" psql -h "$PGHOST" -p "$PGPORT" -U "$POSTGRES_USER" \
  -d mandaditos_k6 -f verificar_bd.sql > resultados/bd_mandaditos_k6.txt

puerto=5665
for esc in 07_funcional 05_seguridad 01_humo 02_carga 03_estres 04_picos 04b_picos_con_sesion; do
  echo "── $esc"
  levantar
  K6_WEB_DASHBOARD=true K6_WEB_DASHBOARD_PORT=$puerto \
  K6_WEB_DASHBOARD_EXPORT="resultados/$esc.html" \
    k6 run --no-color "escenarios/$esc.js" > "resultados/$esc.log" 2>&1 \
    || echo "   (umbral cruzado: ver resultados/$esc.txt)"
  puerto=$((puerto + 1))
done
echo "Listo. Evidencia en perf/resultados/"
