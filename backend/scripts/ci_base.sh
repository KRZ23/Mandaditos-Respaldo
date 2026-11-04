#!/usr/bin/env bash
# ============================================================
# MANDADITOS SAC - Base de pruebas para CI
# ============================================================
# Aplica TODOS los archivos de src/schema/ en orden sobre la base que apunte
# DATABASE_URL (vacía). Es lo mismo que replay_schema.sh, sin comparar contra
# producción: en CI no hay acceso a producción, y no debe haberlo.
#
# El Postgres de CI es el oficial (sin pg_cron), así que se le pone el mismo
# doble de prueba que usa replay_schema.sh. Los archivos del repo no lo saben.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${DATABASE_URL:?DATABASE_URL es obligatoria}"
PSQL=(psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q)

"${PSQL[@]}" >/dev/null <<'SQL'
CREATE SCHEMA IF NOT EXISTS cron;
CREATE TABLE IF NOT EXISTS cron.job (jobid bigserial PRIMARY KEY, schedule text, command text, jobname text);
CREATE OR REPLACE FUNCTION cron.schedule(job_name text, sched text, cmd text) RETURNS bigint
  LANGUAGE sql AS $$ INSERT INTO cron.job (schedule, command, jobname) VALUES (sched, cmd, job_name) RETURNING jobid $$;
CREATE OR REPLACE FUNCTION cron.unschedule(job_name text) RETURNS boolean
  LANGUAGE sql AS $$ DELETE FROM cron.job WHERE jobname = job_name RETURNING true $$;
SQL

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
fallos=0
for f in $(ls src/schema/*.sql | sort -V); do
  sed 's/^CREATE EXTENSION IF NOT EXISTS pg_cron.*$/-- [ci] pg_cron omitido/I' "$f" > "$tmp/cur.sql"
  if "${PSQL[@]}" -f "$tmp/cur.sql" >"$tmp/log" 2>&1; then
    printf '  ok    %s\n' "$(basename "$f")"
  else
    printf '  FALLA %s\n' "$(basename "$f")"; grep ERROR "$tmp/log" | tail -2; fallos=$((fallos + 1))
  fi
done

echo "$fallos archivo(s) con fallo"
[ "$fallos" -eq 0 ]
