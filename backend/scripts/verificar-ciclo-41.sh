#!/usr/bin/env bash
# ============================================================
# Verificación de los adjuntos del chat (ciclo 41)
# ============================================================
# Sube un blob cifrado y comprueba lo que el ciclo promete: que el servidor no
# sabe qué contiene, que solo lo bajan los dos del pedido, y que vuelve intacto.
#
# Uso:
#   1. Arranca el backend    → npm run dev
#   2. Corre la verificación → bash scripts/verificar-ciclo-41.sh
#   3. Borra lo que dejó     → bash scripts/verificar-ciclo-41-limpiar.sh
#
# Todo lo que crea vive bajo @v41.test. Ojo con `authLimiter`: 10 intentos por
# IP cada 15 min, y esto hace tres registros.
set -u
API=${API_URL:-http://localhost:3000}
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
jget() { python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('$1',''))" 2>/dev/null; }
sql()  { psql "$DATABASE_URL" -tAc "$1"; }
ok()   { printf '  \033[32mOK\033[0m   %s\n' "$1"; }
bad()  { printf '  \033[31mFALLA\033[0m %s\n' "$1"; FALLOS=$((FALLOS+1)); }
check(){ [ "$2" = "$3" ] && ok "$1" || bad "$1 (esperaba '$3', obtuve '$2')"; }
FALLOS=0

reg() {
  local out tok
  out=$(curl -s -X POST $API/auth/register -H 'Content-Type: application/json' \
    -d "{\"email\":\"$1\",\"password\":\"Adj41!\",\"firstName\":\"A\",\"lastName\":\"41\",\"phone\":\"$3\",\"role\":\"$2\"}")
  tok=$(echo "$out" | jget token)
  [ -z "$tok" ] && tok=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
    -d "{\"email\":\"$1\",\"password\":\"Adj41!\"}" | jget token)
  echo "$tok"
}

echo "════ Preparando un pedido asignado ════"
CLI=$(reg cli@v41.test CLIENT 982000001)
DRV=$(reg drv@v41.test DRIVER 982000002)
OTRO=$(reg otro@v41.test DRIVER 982000003)
[ -z "$CLI" ] && { echo "sin servidor"; exit 1; }

# Clave pública E2EE: `assertCanChat` la exige al destinatario.
for t in "$CLI" "$DRV"; do
  curl -s -o /dev/null -X PUT $API/auth/public-key -H "Authorization: Bearer $t" \
    -H 'Content-Type: application/json' \
    -d '{"publicKey":"a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90"}'
done

OID=$(curl -s -X POST $API/orders -H "Authorization: Bearer $CLI" -H 'Content-Type: application/json' \
  -d '{"itemDescription":"Adjuntos 41","pickupAddress":"A","pickupLat":-5.0892,"pickupLng":-81.1144,"deliveryAddress":"B","deliveryLat":-5.0925,"deliveryLng":-81.1101,"deliveryFee":9,"paymentMethod":"EFECTIVO","deliveryMode":"A_LA_PUERTA","recipientType":"SELF"}' | jget id)
sql "UPDATE orders SET published_at = now() - interval '1 minute', announced_at = now() WHERE id='$OID'" > /dev/null
curl -s -o /dev/null -X POST $API/gps/online -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' \
  -d '{"isOnline":true,"latitude":-5.0892,"longitude":-81.1144}'
BID=$(curl -s -X POST $API/orders/$OID/bids -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d '{"amount":9}' | jget id)
curl -s -o /dev/null -X POST $API/orders/$OID/bids/$BID/accept -H "Authorization: Bearer $CLI"
check "el pedido quedó asignado" "$(sql "SELECT status FROM orders WHERE id='$OID'")" "ASSIGNED"

echo
echo "════ Subida ════"
# Un blob "cifrado": bytes aleatorios. Es lo que el servidor va a ver de verdad.
head -c 4096 /dev/urandom > /tmp/blob41.bin
ADJ=$(curl -s -X POST $API/orders/$OID/attachments -H "Authorization: Bearer $CLI" \
  -F "blob=@/tmp/blob41.bin;type=application/octet-stream" | jget id)
[ -n "$ADJ" ] && ok "el cliente sube el blob" || bad "no se pudo subir"

check "el servidor no guardó tipo de contenido" \
  "$(sql "SELECT count(*) FROM information_schema.columns WHERE table_name='order_attachments' AND column_name IN ('mime_type','width','height')")" "0"

echo
echo "════ Quién puede bajarlo ════"
check "el repartidor asignado sí" \
  "$(curl -s -o /dev/null -w '%{http_code}' $API/attachments/$ADJ -H "Authorization: Bearer $DRV")" "200"
check "el cliente dueño sí" \
  "$(curl -s -o /dev/null -w '%{http_code}' $API/attachments/$ADJ -H "Authorization: Bearer $CLI")" "200"
check "un repartidor ajeno NO" \
  "$(curl -s -o /dev/null -w '%{http_code}' $API/attachments/$ADJ -H "Authorization: Bearer $OTRO")" "403"
check "sin sesión NO" \
  "$(curl -s -o /dev/null -w '%{http_code}' $API/attachments/$ADJ)" "401"

echo
echo "════ El blob baja intacto ════"
curl -s $API/attachments/$ADJ -H "Authorization: Bearer $DRV" -o /tmp/blob41_bajado.bin
if cmp -s /tmp/blob41.bin /tmp/blob41_bajado.bin; then ok "byte por byte, idéntico"; else bad "el blob cambió al bajar"; fi
check "se sirve como bytes sin tipo" \
  "$(curl -s -o /dev/null -w '%{content_type}' $API/attachments/$ADJ -H "Authorization: Bearer $DRV")" "application/octet-stream"

echo
echo "════ Un ajeno tampoco puede SUBIR ════"
check "subir a un pedido que no es suyo" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/orders/$OID/attachments -H "Authorization: Bearer $OTRO" \
     -F "blob=@/tmp/blob41.bin;type=application/octet-stream")" "403"

rm -f /tmp/blob41.bin /tmp/blob41_bajado.bin
echo
echo "════════════════════════════"
[ "$FALLOS" = "0" ] && printf '\033[32mTODO OK\033[0m\n' || printf '\033[31m%s FALLO(S)\033[0m\n' "$FALLOS"
exit $FALLOS
