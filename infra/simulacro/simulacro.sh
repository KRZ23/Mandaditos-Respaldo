#!/usr/bin/env bash
# Simulacro de restauración con tiempos por paso.
#
# Variables (Railway): R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY
# (las mismas de backup-db) y AGE_PRIVATE_KEY (la clave privada, puesta SOLO
# mientras dura el simulacro). Opcional DUMP para elegir uno; si no, el más nuevo.
set -euo pipefail
: "${AGE_PRIVATE_KEY:?falta AGE_PRIVATE_KEY}"
# PRUEBA_LOCAL=<ruta del .dump.age> salta R2: solo para probar el script con un dump de la base local.
if [ -z "${PRUEBA_LOCAL:-}" ]; then
  : "${R2_ENDPOINT:?}" "${R2_BUCKET:?}" "${R2_ACCESS_KEY_ID:?}" "${R2_SECRET_ACCESS_KEY:?}"
  export AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" AWS_DEFAULT_REGION=auto
fi

T=/tmp/simulacro; rm -rf "$T"; mkdir -p "$T"; chmod 700 "$T"
umask 077
limpiar() { rm -rf "$T" /tmp/pgdata; }
trap limpiar EXIT

declare -a PASOS DUR
t0=$(date +%s.%N); marca=$t0
paso() { local ahora; ahora=$(date +%s.%N); PASOS+=("$1"); DUR+=("$(echo "$ahora - $marca" | bc)"); marca=$ahora; echo "  ✓ $1 ($(printf '%.1f' "${DUR[-1]}") s)"; }
s3() { aws s3 "$@" --endpoint-url "$R2_ENDPOINT" --only-show-errors; }

echo "== Simulacro de restauración $(date -u +%FT%TZ) =="

# 1. Elegir el dump
if [ -n "${PRUEBA_LOCAL:-}" ]; then
  DUMP=$(basename "$PRUEBA_LOCAL"); FECHA_DUMP=$(date -u -r "$PRUEBA_LOCAL" +%FT%TZ)
  cp "$PRUEBA_LOCAL" "$PRUEBA_LOCAL.sha256" "$T/"
  paso "Localizar el dump (prueba local: $DUMP)"
  TAM=$(stat -c %s "$T/$DUMP"); paso "Copiar el dump cifrado ($TAM bytes)"
else
if [ -z "${DUMP:-}" ]; then
  DUMP=$(aws s3 ls "s3://$R2_BUCKET/diario/" --endpoint-url "$R2_ENDPOINT" | awk '/\.dump\.age$/ {print $4}' | sort | tail -1)
fi
FECHA_DUMP=$(aws s3api head-object --bucket "$R2_BUCKET" --key "diario/$DUMP" --endpoint-url "$R2_ENDPOINT" --query LastModified --output text)
paso "Localizar el último dump en R2 ($DUMP)"

# 2. Bajar dump y suma
s3 cp "s3://$R2_BUCKET/diario/$DUMP" "$T/$DUMP"
s3 cp "s3://$R2_BUCKET/diario/$DUMP.sha256" "$T/$DUMP.sha256"
TAM=$(stat -c %s "$T/$DUMP")
paso "Bajar el dump cifrado ($TAM bytes)"
fi

# 3. Verificar integridad
( cd "$T" && sha256sum -c "$DUMP.sha256" >/dev/null ) && SUMA=Correcta || { echo "SUMA INCORRECTA"; exit 1; }
paso "Verificar la suma SHA-256"

# 4. Descifrar
printf '%s\n' "$AGE_PRIVATE_KEY" > "$T/clave.txt"
age -d -i "$T/clave.txt" "$T/$DUMP" > "$T/base.dump"
rm -f "$T/clave.txt"
paso "Descifrar con age"

# 5. Levantar una base vacía (vive solo en este contenedor)
mkdir -p /tmp/pgdata /var/run/postgresql && chown postgres /tmp/pgdata /var/run/postgresql
su postgres -c "initdb -D /tmp/pgdata -A trust -U postgres >/dev/null"
su postgres -c "pg_ctl -D /tmp/pgdata -o '-c listen_addresses=' -w start >/dev/null"
DB="postgresql://postgres@/postgres?host=/var/run/postgresql"
paso "Levantar una base vacía de destino"

# 6. Restaurar
psql "$DB" -q -v ON_ERROR_STOP=1 -c 'CREATE SCHEMA IF NOT EXISTS extensions' -c 'CREATE EXTENSION IF NOT EXISTS "uuid-ossp" SCHEMA extensions'
# La copia local de desarrollo tiene uuid-ossp en `public` (producción, en `extensions`).
[ -n "${PRUEBA_LOCAL:-}" ] && psql "$DB" -q -c "CREATE FUNCTION public.uuid_generate_v4() RETURNS uuid LANGUAGE sql AS 'select extensions.uuid_generate_v4()'"
pg_restore -l "$T/base.dump" | grep -v 'SCHEMA - public pg_database_owner$' > "$T/toc"
pg_restore -d "$DB" --no-owner --no-privileges --exit-on-error -L "$T/toc" "$T/base.dump"
paso "Restaurar con pg_restore"

# 7. Verificar
q() { psql "$DB" -Atc "$1"; }
TABLAS=$(q "select count(*) from pg_tables where schemaname='public'")
FK_TOT=$(q "select count(*) from pg_constraint where contype='f' and connamespace='public'::regnamespace")
FK_OK=$(q "select count(*) from pg_constraint where contype='f' and connamespace='public'::regnamespace and convalidated")
MIG=$(q "select filename from schema_migrations order by filename desc limit 1" 2>/dev/null || echo "?")
CONTEOS=$(q "select (select count(*) from users)||' / '||(select count(*) from orders)||' / '||(select count(*) from merchants)||' / '||(select count(*) from payments)")
paso "Verificar tablas, claves foráneas y conteos"

total=$(echo "$(date +%s.%N) - $t0" | bc)
edad=$(( $(date +%s) - $(date -d "$FECHA_DUMP" +%s) ))

echo
echo "== Resultado =="
printf '| Paso | Segundos |\n|---|---:|\n'
for i in "${!PASOS[@]}"; do printf '| %s | %.1f |\n' "${PASOS[$i]}" "${DUR[$i]}"; done
printf '| **Total técnico** | **%.1f** |\n' "$total"
echo
echo "Dump: $DUMP · subido $FECHA_DUMP · antigüedad $(( edad / 3600 )) h $(( edad % 3600 / 60 )) min (RPO si la base cayera ahora)"
echo "Suma SHA-256: $SUMA · tablas: $TABLAS · claves foráneas válidas: $FK_OK de $FK_TOT · última migración: $MIG"
echo "users / orders / merchants / payments: $CONTEOS"
echo
echo "Fila para docs/apf3/simulacros.md:"
printf '| %s | `%s` | %s | %.1f s | %s | `%s` | %s de %s | %s | Railway (servicio temporal) |\n' \
  "$(date -u +%F)" "$DUMP" "$SUMA" "$total" "$TABLAS" "$MIG" "$FK_OK" "$FK_TOT" "$CONTEOS"

su postgres -c "pg_ctl -D /tmp/pgdata -m fast stop >/dev/null"
echo "== Fin: la base de prueba y el dump se borran al salir =="
