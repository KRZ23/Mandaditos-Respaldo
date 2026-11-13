#!/usr/bin/env bash
# ============================================================
# MANDADITOS SAC - Backup nocturno de la base
# ============================================================
# pg_dump (esquema public) -> cifrado con age -> bucket R2.
#   diario/   todas las noches (el bucket los borra a los 7 días)
#   semanal/  copia de los domingos (30 días)
#   mensual/  copia del día 1 (90 días)
# La retención la hacen las reglas de ciclo de vida del bucket, no este script.
#
# Variables obligatorias: DATABASE_URL, AGE_PUBLIC_KEY, R2_ENDPOINT, R2_BUCKET,
# R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY. Opcional: HEALTHCHECK_URL.
# DRY_RUN=1: no sube nada; deja el archivo cifrado en $OUT_DIR (para probar).
set -euo pipefail

avisar() { [ -n "${HEALTHCHECK_URL:-}" ] && curl -fsS -m 10 --retry 3 "$HEALTHCHECK_URL$1" >/dev/null || true; }

# El aviso final sale SIEMPRE, con el código de salida (healthchecks: /0 = éxito, /N = fallo).
# Antes era `trap ... ERR`, que NO se dispara cuando falla un comando dentro de una función
# (la de subida a R2 lo es): dos corridas fallidas no avisaron nada. EXIT no tiene ese hueco.
terminar() {
  rc=$?
  [ "${DRY_RUN:-0}" = "1" ] && return
  [ "$rc" -ne 0 ] && echo "FALLÓ el backup (código $rc)" >&2
  avisar "/$rc"
}
trap terminar EXIT

exigir() { for v in "$@"; do [ -n "${!v:-}" ] || { echo "falta la variable $v" >&2; exit 1; }; done; }
exigir DATABASE_URL AGE_PUBLIC_KEY
[ "${DRY_RUN:-0}" = "1" ] || exigir R2_ENDPOINT R2_BUCKET R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY

avisar /start
OUT_DIR="${OUT_DIR:-$(mktemp -d)}"
ts="$(date -u +%Y%m%dT%H%M%SZ)"
archivo="$OUT_DIR/mandaditos_$ts.dump.age"

# pipefail: si pg_dump falla, falla todo; nunca se sube un dump cortado.
pg_dump "$DATABASE_URL" --schema=public --no-owner --no-privileges -Fc \
  | age -r "$AGE_PUBLIC_KEY" > "$archivo"

bytes="$(stat -c %s "$archivo")"
[ "$bytes" -gt 1024 ] || { echo "dump sospechosamente chico: $bytes bytes" >&2; exit 1; }
sha256sum "$archivo" | cut -d' ' -f1 > "$archivo.sha256"
echo "dump cifrado: $(basename "$archivo") ($bytes bytes)"

if [ "${DRY_RUN:-0}" = "1" ]; then echo "DRY_RUN: no se sube"; exit 0; fi

export AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" AWS_DEFAULT_REGION=auto
s3() { aws s3 "$@" --endpoint-url "$R2_ENDPOINT" --only-show-errors; }
nombre="$(basename "$archivo")"
destino="s3://$R2_BUCKET"

s3 cp "$archivo" "$destino/diario/$nombre"
s3 cp "$archivo.sha256" "$destino/diario/$nombre.sha256"

# Se comprueba lo subido: el tamaño en el bucket tiene que ser el local.
remoto="$(aws s3api head-object --bucket "$R2_BUCKET" --key "diario/$nombre" --endpoint-url "$R2_ENDPOINT" --query ContentLength --output text)"
[ "$remoto" = "$bytes" ] || { echo "tamaño distinto en R2: $remoto vs $bytes" >&2; exit 1; }

[ "$(date -u +%u)" = "7" ]  && s3 cp "$destino/diario/$nombre" "$destino/semanal/$nombre"
[ "$(date -u +%d)" = "01" ] && s3 cp "$destino/diario/$nombre" "$destino/mensual/$nombre"

echo "OK: $nombre"
