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
# 20 clientes, 10 repartidores, 1 administrador y 1 dueño de comercio.
HASH="$(node -e "console.log(require('bcrypt').hashSync('K6-Prueba-2026', 12))")"
"${PGL[@]}" -d "$DB" -q -v hash="$HASH" <<'SQL'
INSERT INTO users (email, password_hash, first_name, last_name, phone, role, terms_accepted_at)
SELECT 'cliente' || i || '@k6.test', :'hash', 'Cliente', 'K6 ' || i, '9000000' || lpad(i::text, 2, '0'), 'CLIENT', now()
  FROM generate_series(1, 20) i;
INSERT INTO users (email, password_hash, first_name, last_name, phone, role, vehicle_plate, terms_accepted_at)
SELECT 'repartidor' || i || '@k6.test', :'hash', 'Repartidor', 'K6 ' || i, '9100000' || lpad(i::text, 2, '0'), 'DRIVER', 'K6-' || i, now()
  FROM generate_series(1, 10) i;
-- Para los casos funcionales (07): administrador, dueño del comercio sembrado
-- por el schema 42, y turno activo para cinco repartidores (sin turno no se
-- pueden poner en línea, ciclo 60). Los repartidores 6-10 quedan sin turno a
-- propósito: el caso CP-15 comprueba que el backend se lo impide.
INSERT INTO users (email, password_hash, first_name, last_name, phone, role, terms_accepted_at)
VALUES ('admin@k6.test', :'hash', 'Admin', 'K6', '920000001', 'PLATFORM_ADMIN', now()),
       ('comercio@k6.test', :'hash', 'Comercio', 'K6', '920000002', 'MERCHANT', now());
INSERT INTO merchant_users (merchant_id, user_id, merchant_role)
SELECT '44000000-0000-4000-8000-000000000001', id, 'OWNER' FROM users WHERE email = 'comercio@k6.test';
-- El comercio de prueba atiende todo el día: si no, CP-42 dependería de la
-- hora a la que se corra la batería (fuera de horario no aparece, y está bien).
UPDATE merchant_hours SET opens_at = '00:00', closes_at = '23:59'
 WHERE merchant_id = '44000000-0000-4000-8000-000000000001';
INSERT INTO driver_shift_subscriptions (driver_id, shift_type, status, paid_amount, starts_at, ends_at)
SELECT id, 'BOTH', 'ACTIVE', 0, now() - interval '1 hour', now() + interval '30 days'
  FROM users WHERE email IN ('repartidor1@k6.test','repartidor2@k6.test','repartidor3@k6.test',
                             'repartidor4@k6.test','repartidor5@k6.test');
SQL
"${PGL[@]}" -d "$DB" -Atc "select role, count(*) from users group by role order by 1; select 'comercios', count(*) from merchants;"
