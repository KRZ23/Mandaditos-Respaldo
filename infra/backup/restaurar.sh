#!/usr/bin/env bash
# Restaura un backup cifrado en una base DE DESTINO (por defecto, la local).
#   restaurar.sh <archivo.dump.age> <clave-privada.txt> <DATABASE_URL destino>
# El archivo se baja antes con: aws s3 cp s3://BUCKET/diario/<nombre> . --endpoint-url $R2_ENDPOINT
# NUNCA apuntar a producción sin el dueño de acuerdo (ver infra/postgres/README.md).
set -euo pipefail
[ $# -eq 3 ] || { sed -n 2,5p "$0"; exit 2; }
archivo="$1"; clave="$2"; destino="$3"

age -d -i "$clave" "$archivo" > /tmp/restaurar.dump
# uuid-ossp vive en el esquema `extensions`: el dump no lo trae.
psql "$destino" -q -v ON_ERROR_STOP=1 -c 'CREATE SCHEMA IF NOT EXISTS extensions' \
  -c 'CREATE EXTENSION IF NOT EXISTS "uuid-ossp" SCHEMA extensions'
# `public` ya existe en la base de destino: se quita su CREATE SCHEMA del índice.
pg_restore -l /tmp/restaurar.dump | grep -v 'SCHEMA - public pg_database_owner$' > /tmp/restaurar.toc
pg_restore -d "$destino" --no-owner --no-privileges --exit-on-error -L /tmp/restaurar.toc /tmp/restaurar.dump
rm -f /tmp/restaurar.dump /tmp/restaurar.toc
echo "restaurado"
