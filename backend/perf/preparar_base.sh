#!/usr/bin/env bash
# ============================================================
# MANDADITOS SAC - Base aislada para las pruebas de rendimiento (k6)
# ============================================================
# Crea `mandaditos_k6` en el contenedor local (mandaditos-pg-local) con TODA la
# secuencia de src/schema/ y la siembra con usuarios de prueba.
#
# Una base aparte, y no la copia local de producción, por dos motivos:
#   1. La copia tiene push_tokens reales: los barridos del backend notificarían
#      a teléfonos de verdad mientras dura la carga.
#   2. Los resultados tienen que poder repetirse desde cero en cualquier PC.
#
# Uso:  bash perf/preparar_base.sh        (desde backend/)
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env.docker; set +a

DB="${K6_DB:-mandaditos_k6}"
export PGPASSWORD="$POSTGRES_PASSWORD"
PGL=(psql -h "$PGHOST" -p "$PGPORT" -U "$POSTGRES_USER")

"${PGL[@]}" -d postgres -q -c "DROP DATABASE IF EXISTS $DB WITH (FORCE);" -c "CREATE DATABASE $DB;" >/dev/null

# pg_cron solo vive en la base `railway` (cron.database_name). Acá se pone un
# doble con la misma firma, igual que en scripts/replay_schema.sh.
"${PGL[@]}" -d "$DB" -q <<'SQL' >/dev/null
CREATE SCHEMA IF NOT EXISTS cron;
CREATE TABLE IF NOT EXISTS cron.job (jobid bigserial PRIMARY KEY, schedule text, command text, jobname text);
CREATE OR REPLACE FUNCTION cron.schedule(job_name text, sched text, cmd text) RETURNS bigint
  LANGUAGE sql AS $$ INSERT INTO cron.job (schedule, command, jobname) VALUES (sched, cmd, job_name) RETURNING jobid $$;
CREATE OR REPLACE FUNCTION cron.unschedule(job_name text) RETURNS boolean
  LANGUAGE sql AS $$ DELETE FROM cron.job WHERE jobname = job_name RETURNING true $$;
SQL

fallos=0
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
for f in $(ls src/schema/*.sql | sort -V); do
  sed 's/^CREATE EXTENSION IF NOT EXISTS pg_cron.*$/-- [k6] pg_cron omitido/I' "$f" > "$tmp/cur.sql"
  if ! "${PGL[@]}" -d "$DB" -v ON_ERROR_STOP=1 -q -f "$tmp/cur.sql" >"$tmp/log" 2>&1; then
    printf '  FALLA %s\n' "$(basename "$f")"; grep ERROR "$tmp/log" | tail -2; fallos=$((fallos + 1))
  fi
done
echo "schema: $(ls src/schema/*.sql | wc -l) archivos, $fallos fallo(s)"

# Usuarios de prueba. Contraseña común: K6-Prueba-2026 (hash bcrypt, 12 rondas).
HASH="$(node -e "console.log(require('bcrypt').hashSync('K6-Prueba-2026', 12))")"
"${PGL[@]}" -d "$DB" -q -v hash="$HASH" <<'SQL'
INSERT INTO users (email, password_hash, first_name, last_name, phone, role, terms_accepted_at)
SELECT 'cliente' || i || '@k6.test', :'hash', 'Cliente', 'K6 ' || i, '9000000' || lpad(i::text, 2, '0'), 'CLIENT', now()
  FROM generate_series(1, 20) i;
INSERT INTO users (email, password_hash, first_name, last_name, phone, role, vehicle_plate, terms_accepted_at)
SELECT 'repartidor' || i || '@k6.test', :'hash', 'Repartidor', 'K6 ' || i, '9100000' || lpad(i::text, 2, '0'), 'DRIVER', 'K6-' || i, now()
  FROM generate_series(1, 10) i;
SQL
"${PGL[@]}" -d "$DB" -Atc "select role, count(*) from users group by role order by 1; select 'comercios', count(*) from merchants;"
