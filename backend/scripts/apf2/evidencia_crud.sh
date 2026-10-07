#!/usr/bin/env bash
# ============================================================
# MANDADITOS SAC - Evidencia del CRUD: petición, respuesta y fila en la base
# ============================================================
# Hace Create/Read/Update/Delete sobre un mandado y sobre la carta de un
# comercio contra el backend de pruebas (:3100, base mandaditos_k6), y después
# de cada paso muestra la fila tal como quedó en Postgres. Es la "captura" del
# CRUD, pero reproducible.
#
# Requisitos: perf/preparar_base.sh y perf/levantar_backend.sh corriendo.
#   bash scripts/apf2/evidencia_crud.sh > ../docs/apf2/evidencia_crud.md
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; . ./.env.docker; set +a
export PGPASSWORD="$POSTGRES_PASSWORD"
API=http://localhost:3100
MERCHANT=44000000-0000-4000-8000-000000000001
n=0
sql() { psql -h "$PGHOST" -p "$PGPORT" -U "$POSTGRES_USER" -d mandaditos_k6 -P pager=off -c "$1"; }
pedir() { # método ruta token [cuerpo]
  n=$((n + 1))
  local args=(-s -X "$1" "$API$2" -H 'Content-Type: application/json' -H "X-Forwarded-For: 192.168.90.$n")
  [ -n "${3:-}" ] && args+=(-H "Authorization: Bearer $3")
  [ -n "${4:-}" ] && args+=(-d "$4")
  curl "${args[@]}" -w '\nHTTP %{http_code} · %{time_total}s\n'
}
bloque() { echo; echo "\`\`\`$1"; cat; echo "\`\`\`"; }
token() { pedir POST /auth/login "" "{\"email\":\"$1\",\"password\":\"K6-Prueba-2026\"}" | head -1 | python3 -c 'import sys,json;print(json.load(sys.stdin)["token"])'; }

CLI=$(token cliente5@k6.test)
COM=$(token comercio@k6.test)

cat <<EOF
# Evidencia del CRUD

Generado el $(date '+%Y-%m-%d %H:%M') con \`backend/scripts/apf2/evidencia_crud.sh\` contra el backend de pruebas
(mismo build que producción) y la base \`mandaditos_k6\`. Cada paso muestra la petición, la respuesta de la API
y la fila tal como quedó en PostgreSQL. Los tokens se omiten.

El backend no usa ORM: habla con Postgres por \`pg\` (node-postgres) con consultas SQL parametrizadas
(\`\$1, \$2…\`). Ver la justificación en el contenido 2.

## 1. Mandado (tabla \`orders\`)

### Create — \`POST /orders\`
EOF
CUERPO='{"itemDescription":"Recoger receta en la farmacia","pickupAddress":"Av. Grau 120, Paita","pickupLat":-5.0892,"pickupLng":-81.1144,"deliveryAddress":"Malecón 340, Paita","deliveryLat":-5.0858,"deliveryLng":-81.1068,"deliveryFee":6,"itemCategory":"FARMACIA"}'
R=$(pedir POST /orders "$CLI" "$CUERPO")
ID=$(echo "$R" | head -1 | python3 -c 'import sys,json;print(json.load(sys.stdin)["id"])')
echo "$CUERPO" | python3 -m json.tool --no-ensure-ascii | bloque json
echo "$R" | head -1 | python3 -c 'import sys,json;d=json.load(sys.stdin);print(json.dumps({k:d[k] for k in ("id","status","itemDescription","deliveryFee","itemCategory","createdAt") if k in d},indent=2,ensure_ascii=False))' | bloque json
echo "$R" | tail -1
sql "SELECT id, status, item_description, delivery_fee, item_category, created_at FROM orders WHERE id = '$ID'" | bloque text

echo; echo "### Read — \`GET /orders/:id\`"
R=$(pedir GET "/orders/$ID" "$CLI")
echo "$R" | head -1 | python3 -c 'import sys,json;d=json.load(sys.stdin);print(json.dumps({k:d[k] for k in ("id","status","pickupAddress","deliveryAddress","deliveryFee") if k in d},indent=2,ensure_ascii=False))' | bloque json
echo "$R" | tail -1

echo; echo "### Update — \`PUT /orders/:id/fee\` (el cliente sube la tarifa de S/6 a S/8)"
pedir PUT "/orders/$ID/fee" "$CLI" '{"deliveryFee":8}' | bloque text
sql "SELECT id, status, delivery_fee FROM orders WHERE id = '$ID'" | bloque text

echo; echo "### Delete — \`PUT /orders/:id/status\` con \`CANCELLED\`"
echo
echo "Un mandado que nadie tomó se borra al cancelarlo (ciclo 18); su rastro queda en \`order_audit\`."
pedir PUT "/orders/$ID/status" "$CLI" '{"status":"CANCELLED"}' | bloque text
sql "SELECT count(*) AS filas_en_orders FROM orders WHERE id = '$ID'" | bloque text
sql "SELECT action, order_id, created_at FROM order_audit WHERE order_id = '$ID' ORDER BY created_at" | bloque text

cat <<EOF

## 2. Carta del comercio (tabla \`menu_categories\`)

### Create — \`POST /merchant/:merchantId/categories\`
EOF
R=$(pedir POST "/merchant/$MERCHANT/categories" "$COM" '{"name":"Bebidas heladas"}')
CAT=$(echo "$R" | head -1 | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d.get("id") or d["category"]["id"])')
echo "$R" | bloque text
sql "SELECT id, merchant_id, name, sort_order, is_visible FROM menu_categories WHERE id = '$CAT'" | bloque text

echo; echo "### Update — \`PUT /merchant/:merchantId/categories/:id\`"
pedir PUT "/merchant/$MERCHANT/categories/$CAT" "$COM" '{"name":"Bebidas y jugos"}' | bloque text
sql "SELECT id, name FROM menu_categories WHERE id = '$CAT'" | bloque text

echo; echo "### Read — \`GET /merchant/:merchantId/menu\` (panel del comercio)"
pedir GET "/merchant/$MERCHANT/menu" "$COM" | head -1 | python3 -c 'import sys,json;d=json.load(sys.stdin);cs=d.get("categories") or d.get("groups") or [];print(json.dumps({"categorias":[c.get("name") for c in cs]},indent=2,ensure_ascii=False))' | bloque json

echo; echo "### Delete — \`DELETE /merchant/:merchantId/categories/:id\`"
pedir DELETE "/merchant/$MERCHANT/categories/$CAT" "$COM" | bloque text
sql "SELECT count(*) AS filas FROM menu_categories WHERE id = '$CAT'" | bloque text
