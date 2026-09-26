#!/usr/bin/env bash
# ============================================================
# MANDADITOS SAC - La historia de migraciones se DERIVA de src/schema/
# ============================================================
# `AGENTS.md` dice que los archivos de `src/schema/` son la fuente de verdad y
# que se aplican con `psql -f`. El problema es que `psql` no registra nada en
# `supabase_migrations.schema_migrations`, así que esa tabla se fue quedando
# atrás: en agosto de 2026 tenía 29 filas para 43 archivos, y encima 4
# migraciones que solo existían ahí y en ningún archivo.
#
# Una historia incompleta no rompe nada mientras la base esté viva. Rompe el día
# que haya que restaurarla, que es el peor día posible para descubrirlo.
#
# Este script reconstruye la tabla desde los archivos, en orden. No ejecuta el
# SQL: solo REGISTRA lo que los archivos contienen, porque ya está aplicado.
# Correrlo después de cada `psql -f` mantiene las dos cosas alineadas.
#
# Antes de usarlo, comprobar que la secuencia replaya limpia sobre una base
# vacía — ver `scripts/replay_schema.sh`.
set -euo pipefail

cd "$(dirname "$0")/.."
set -a; . ./.env; set +a

DEST="${1:-$DATABASE_URL}"
OUT="$(mktemp)"
trap 'rm -f "$OUT"' EXIT

{
  echo "BEGIN;"
  echo "CREATE SCHEMA IF NOT EXISTS supabase_migrations;"
  echo "CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations ("
  echo "  version text PRIMARY KEY, statements text[], name text);"
  # Se borra y se reconstruye entera: parchear huecos deja el orden a merced de
  # qué timestamp tenía cada fila, y lo que hace falta es que el orden sea
  # exactamente el de los archivos.
  echo "DELETE FROM supabase_migrations.schema_migrations;"

  i=0
  for f in $(ls src/schema/*.sql | sort -V); do
    nombre="$(basename "$f" .sql)"
    # Versión sintética monotónica. Lo que importa es el ORDEN, que es lo único
    # que Supabase lee de este campo; cuándo se aplicó de verdad está en el
    # respaldo `migraciones_backup_*.tsv`.
    version="$(date -u -d "2026-07-22 05:00:00 UTC + $i minutes" +%Y%m%d%H%M%S)"
    i=$((i + 1))
    echo "INSERT INTO supabase_migrations.schema_migrations (version, name, statements)"
    echo "VALUES ('$version', '$nombre', ARRAY[\$mandaditos_mig\$"
    cat "$f"
    echo "\$mandaditos_mig\$]);"
  done
  echo "COMMIT;"
} > "$OUT"

# Cinturón: si algún archivo contuviera la etiqueta del dollar-quote, el SQL
# generado saldría partido y podría ejecutar cualquier cosa.
if grep -c 'mandaditos_mig' src/schema/*.sql | grep -qv ':0$'; then
  echo "ABORTADO: algún archivo contiene la etiqueta \$mandaditos_mig\$" >&2
  exit 1
fi

psql "$DEST" -v ON_ERROR_STOP=1 -q -f "$OUT"
psql "$DEST" -q -t -c "select count(*) || ' migraciones registradas' from supabase_migrations.schema_migrations;"
