#!/usr/bin/env bash
# ============================================================
# MANDADITOS SAC - ¿La secuencia de src/schema/ reconstruye la base?
# ============================================================
# Corre TODOS los archivos en orden sobre una base local vacía y compara la
# estructura resultante contra producción, columna por columna.
#
# Es la prueba que faltaba. Sin ella, "los archivos son la fuente de verdad" es
# una afirmación que nadie comprobó: el 2026-08-18 esta comprobación encontró
# tres problemas que llevaban semanas ahí —el 05 que no podía correr sobre una
# base limpia, el 14 que habría tumbado la creación de pedidos, y 19 archivos
# sin registrar en la historia de Supabase.
#
# El Postgres local no tiene pg_cron, así que se le pone un doble de prueba.
# Eso vive SOLO en la base de replay; los archivos del repo no lo saben.
set -euo pipefail

cd "$(dirname "$0")/.."
set -a; . ./.env; set +a

DB="${1:-mandaditos_replay}"
PGL=(psql -h localhost -U postgres)

"${PGL[@]}" -q -c "DROP DATABASE IF EXISTS $DB;" -c "CREATE DATABASE $DB;" >/dev/null

"${PGL[@]}" -d "$DB" -q <<'SQL' >/dev/null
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
  sed 's/^CREATE EXTENSION IF NOT EXISTS pg_cron.*$/-- [replay] pg_cron omitido/I' "$f" > "$tmp/cur.sql"
  if "${PGL[@]}" -d "$DB" -v ON_ERROR_STOP=1 -q -f "$tmp/cur.sql" >"$tmp/log" 2>&1; then
    printf '  ok    %s\n' "$(basename "$f")"
  else
    printf '  FALLA %s\n' "$(basename "$f")"; grep ERROR "$tmp/log" | tail -2; fallos=$((fallos + 1))
  fi
done

# Columnas, y también funciones, triggers y políticas. Hasta el 2026-09-25 solo
# columnas: por eso tres funciones con sus triggers del DW de courier vivieron
# solo en producción sin que esta prueba lo notara (ver el 56). Las funciones se
# comparan por firma, no por cuerpo: el cuerpo lo reformatea Postgres.
# Las de extensiones (uuid-ossp) quedan fuera: no son del esquema del repo.
Q="
select 'col:'||table_name||':'||column_name||':'||data_type
  from information_schema.columns where table_schema='public'
union all
select 'fn:'||p.oid::regprocedure::text
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
union all
select 'trg:'||t.tgrelid::regclass::text||':'||t.tgname
  from pg_trigger t join pg_class c on c.oid = t.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
 where not t.tgisinternal and n.nspname = 'public'
union all
select 'pol:'||tablename||':'||policyname from pg_policies where schemaname = 'public'"
psql "$DATABASE_URL" -q -t -A -c "$Q" | sort > "$tmp/prod.txt"
"${PGL[@]}" -d "$DB" -q -t -A -c "$Q" | sort > "$tmp/replay.txt"

echo
echo "prod: $(wc -l < "$tmp/prod.txt") objetos · replay: $(wc -l < "$tmp/replay.txt") objetos · $fallos fallo(s)"
if diff -q "$tmp/prod.txt" "$tmp/replay.txt" >/dev/null && [ "$fallos" -eq 0 ]; then
  echo "OK — la secuencia reconstruye producción"
else
  echo "DIFERENCIAS:"; diff "$tmp/prod.txt" "$tmp/replay.txt" | head -30; exit 1
fi
