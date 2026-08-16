#!/usr/bin/env bash
# ============================================================
# Verificación end-to-end del ciclo 38 (ningún mandado en el aire)
# ============================================================
# Levanta el escenario completo contra la base REAL: frenos de abuso,
# expiración, relevo con traspaso por código y cancelación tardía.
#
# Uso:
#   1. Arranca el backend    → npm run dev
#   2. Corre la verificación → bash scripts/verificar-ciclo-38.sh
#   3. Borra lo que dejó     → bash scripts/verificar-ciclo-38-limpiar.sh
#
# Todo lo que crea vive bajo @v38.test, para que la limpieza pueda encontrarlo
# sin tocar nada real. Si algo falla a mitad, el script de limpieza igual
# funciona: no depende de que la verificación haya terminado.
#
# Ojo con `authLimiter`: son 10 intentos por IP cada 15 minutos, y este script
# hace 5 registros. Correrlo tres veces seguidas sin reiniciar el backend
# devuelve 401 en todo — no es un fallo del ciclo, es el límite haciendo su
# trabajo. Reiniciar el proceso vacía el contador (vive en memoria).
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
    -d "{\"email\":\"$1\",\"password\":\"Verif38!\",\"firstName\":\"V\",\"lastName\":\"38\",\"phone\":\"$3\",\"role\":\"$2\"}")
  tok=$(echo "$out" | jget token)
  [ -z "$tok" ] && tok=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
    -d "{\"email\":\"$1\",\"password\":\"Verif38!\"}" | jget token)
  echo "$tok"
}

crear() { # token descripcion -> orderId
  curl -s -X POST $API/orders -H "Authorization: Bearer $1" -H 'Content-Type: application/json' \
    -d "{\"itemDescription\":\"$2\",\"pickupAddress\":\"Jiron Loreto 100\",\"pickupLat\":-5.0892,\"pickupLng\":-81.1144,\"deliveryAddress\":\"Calle La Merced 200\",\"deliveryLat\":-5.0925,\"deliveryLng\":-81.1101,\"deliveryFee\":9,\"paymentMethod\":\"EFECTIVO\",\"deliveryMode\":\"A_LA_PUERTA\",\"recipientType\":\"SELF\"}" \
    | jget id
}

asignar() { # orderId tokenCliente tokenDriver
  local bid
  curl -s -X POST $API/gps/online -H "Authorization: Bearer $3" -H 'Content-Type: application/json' \
    -d '{"latitude":-5.0892,"longitude":-81.1144,"isOnline":true}' >/dev/null
  sql "UPDATE orders SET published_at = now() - interval '1 minute', announced_at = now() WHERE id='$1'" >/dev/null
  bid=$(curl -s -X POST $API/orders/$1/bids -H "Authorization: Bearer $3" -H 'Content-Type: application/json' -d '{"amount":9}' | jget id)
  curl -s -X POST $API/orders/$1/bids/$bid/accept -H "Authorization: Bearer $2" >/dev/null
}

echo "════ Preparando ════"
C1=$(reg v-cliente1@v38.test CLIENT 988000001)
C2=$(reg v-cliente2@v38.test CLIENT 988000002)
C3=$(reg v-cliente3@v38.test CLIENT 988000003)
D1=$(reg v-driver1@v38.test DRIVER 988000011)
D2=$(reg v-driver2@v38.test DRIVER 988000012)
[ -z "$C1" ] && { echo "no hay servidor"; exit 1; }

echo
echo "════ 1. Frenos de abuso ════"
O1=$(crear "$C1" "Verif uno activo")
COD=$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/orders -H "Authorization: Bearer $C1" \
  -H 'Content-Type: application/json' -d '{"itemDescription":"segundo","pickupAddress":"A","pickupLat":-5.089,"pickupLng":-81.114,"deliveryAddress":"B","deliveryLat":-5.092,"deliveryLng":-81.110,"deliveryFee":9,"paymentMethod":"EFECTIVO","deliveryMode":"A_LA_PUERTA","recipientType":"SELF"}')
check "segundo mandado simultaneo rechazado" "$COD" "429"

VISIBLE=$(sql "SELECT published_at > now() FROM orders WHERE id='$O1'")
check "ventana de gracia: aun no visible" "$VISIBLE" "t"
EN_LISTA=$(curl -s $API/orders/available -H "Authorization: Bearer $D1" | grep -c "Verif uno activo" || true)
check "no aparece en la lista del repartidor" "$EN_LISTA" "0"

echo
echo "════ 2. Expiracion sin ofertas ════"
sql "UPDATE orders SET published_at = now() - interval '15 minutes', announced_at = now() WHERE id='$O1'" >/dev/null
echo "  esperando al barrido..."
for _ in $(seq 1 12); do
  [ "$(sql "SELECT count(*) FROM orders WHERE id='$O1'")" = "0" ] && break
  sleep 3
done
check "el pendiente vencido se borro de orders" "$(sql "SELECT count(*) FROM orders WHERE id='$O1'")" "0"
check "el DW lo conserva con SIN_OFERTAS" \
  "$(sql "SELECT m.codigo_motivo FROM fact_pedidos f JOIN dim_motivos_cancelacion m ON m.motivo_key=f.motivo_cancelacion_key WHERE f.pedido_id_original='$O1'")" \
  "SIN_OFERTAS"
check "marcado como perdida de demanda" \
  "$(sql "SELECT m.es_perdida_de_demanda FROM fact_pedidos f JOIN dim_motivos_cancelacion m ON m.motivo_key=f.motivo_cancelacion_key WHERE f.pedido_id_original='$O1'")" "t"

echo
echo "════ 3. Relevo completo ════"
O2=$(crear "$C2" "Verif relevo")
asignar "$O2" "$C2" "$D1"
curl -s -X PUT $API/orders/$O2/delivery-status -H "Authorization: Bearer $D1" -H 'Content-Type: application/json' \
  -d '{"status":"ARRIVED_TO_PICKUP","latitude":-5.0892,"longitude":-81.1144}' >/dev/null
check "el encargo esta recogido" "$(sql "SELECT status FROM orders WHERE id='$O2'")" "PICKED_UP"

CORTO=$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/orders/$O2/release -H "Authorization: Bearer $D1" \
  -H 'Content-Type: application/json' -d '{"reason":"AVERIA","notes":"x"}')
check "descripcion demasiado corta rechazada" "$CORTO" "400"
AJENO=$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/orders/$O2/release -H "Authorization: Bearer $D2" \
  -H 'Content-Type: application/json' -d '{"reason":"AVERIA","notes":"no es mi mandado pero pruebo"}')
check "un repartidor ajeno no puede soltarlo" "$AJENO" "404"

curl -s -X POST $API/orders/$O2/release -H "Authorization: Bearer $D1" -H 'Content-Type: application/json' \
  -d '{"reason":"AVERIA","notes":"Se me pincho la llanta trasera","handoffAddress":"Taller Los Angeles"}' >/dev/null
check "el mandado volvio a la bolsa" "$(sql "SELECT status FROM orders WHERE id='$O2'")" "PENDING_ASSIGNMENT"
check "queda como relevo" "$(sql "SELECT handoff_from_driver_id IS NOT NULL FROM orders WHERE id='$O2'")" "t"
check "el primero sigue en custodia" "$(sql "SELECT custody_state FROM deliveries WHERE order_id='$O2' AND released_at IS NOT NULL")" "PENDING_HANDOFF"

BUSY=$(curl -s -X POST $API/orders/$O2/bids -H "Authorization: Bearer $D1" -H 'Content-Type: application/json' -d '{"amount":9}' | jget code)
check "en custodia no puede ofertar" "$BUSY" "driver_busy"

REAL=$(sql "SELECT round(handoff_lat::numeric, 4) FROM orders WHERE id='$O2'")
LISTA=$(curl -s $API/orders/available -H "Authorization: Bearer $D2" | python3 -c "
import sys,json
for o in json.load(sys.stdin):
    if o.get('isHandoff'): print(round(o['handoffLat'],4)); break
" 2>/dev/null)
[ "$REAL" != "$LISTA" ] && ok "el punto sale difuminado antes de aceptar" || bad "el punto salio exacto en la lista"
DIR_LISTA=$(curl -s $API/orders/available -H "Authorization: Bearer $D2" | grep -c "Taller Los Angeles" || true)
check "la direccion no viaja a la lista" "$DIR_LISTA" "0"

asignar "$O2" "$C2" "$D2"
EXACTO=$(curl -s $API/orders/$O2 -H "Authorization: Bearer $D2" | python3 -c "import sys,json;print(round(json.load(sys.stdin)['handoffLat'],4))" 2>/dev/null)
check "quien acepta ve el punto exacto" "$EXACTO" "$REAL"

MALO=$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/orders/$O2/handoff-verify -H "Authorization: Bearer $D2" \
  -H 'Content-Type: application/json' -d '{"code":"000000"}')
check "sin codigo generado no se puede confirmar" "$MALO" "409"
CODE=$(curl -s -X POST $API/orders/$O2/handoff-code -H "Authorization: Bearer $D1" | jget code)
INCORRECTO=$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/orders/$O2/handoff-verify -H "Authorization: Bearer $D2" \
  -H 'Content-Type: application/json' -d '{"code":"000000"}')
check "codigo incorrecto rechazado" "$INCORRECTO" "400"
curl -s -X POST $API/orders/$O2/handoff-verify -H "Authorization: Bearer $D2" -H 'Content-Type: application/json' \
  -d "{\"code\":\"$CODE\"}" >/dev/null
check "traspaso confirmado" "$(sql "SELECT custody_state FROM deliveries WHERE order_id='$O2' AND released_at IS NOT NULL")" "HANDED_OFF"
check "el mandado sigue su curso" "$(sql "SELECT status FROM orders WHERE id='$O2'")" "PICKED_UP"
check "el primero quedo libre" "$(sql "SELECT count(*) FROM deliveries d JOIN orders o ON o.id=d.order_id WHERE d.driver_id=(SELECT id FROM users WHERE email='v-driver1@v38.test') AND ((d.released_at IS NULL AND o.status IN ('ASSIGNED','PICKED_UP','IN_TRANSIT','DELIVERED')) OR d.custody_state='PENDING_HANDOFF')")" "0"

echo
echo "════ 4. Cancelacion tardia del cliente ════"
DRIVER_CANCELA=$(curl -s -o /dev/null -w '%{http_code}' -X PUT $API/orders/$O2/status -H "Authorization: Bearer $D2" \
  -H 'Content-Type: application/json' -d '{"status":"CANCELLED"}')
check "el repartidor no puede cancelar" "$DRIVER_CANCELA" "403"
curl -s -X PUT $API/orders/$O2/status -H "Authorization: Bearer $C2" -H 'Content-Type: application/json' \
  -d '{"status":"CANCELLED"}' >/dev/null
check "el cliente si puede, con su motivo" \
  "$(sql "SELECT m.codigo_motivo FROM fact_pedidos f JOIN dim_motivos_cancelacion m ON m.motivo_key=f.motivo_cancelacion_key WHERE f.pedido_id_original='$O2'")" \
  "CLIENTE_DESISTIO_CON_ENCARGO"
check "el traspaso quedo contado en el DW" \
  "$(sql "SELECT traspasos_con_encargo FROM fact_pedidos WHERE pedido_id_original='$O2'")" "1"

echo
echo "════ 5. Cooldown escalonado ════"
for i in 1 2 3; do
  OX=$(crear "$C3" "Verif cooldown $i")
  [ -n "$OX" ] && curl -s -X PUT $API/orders/$OX/status -H "Authorization: Bearer $C3" \
    -H 'Content-Type: application/json' -d '{"status":"CANCELLED"}' >/dev/null
done
ESPERA=$(curl -s -X POST $API/orders -H "Authorization: Bearer $C3" -H 'Content-Type: application/json' \
  -d '{"itemDescription":"tras cooldown","pickupAddress":"A","pickupLat":-5.089,"pickupLng":-81.114,"deliveryAddress":"B","deliveryLat":-5.092,"deliveryLng":-81.110,"deliveryFee":9,"paymentMethod":"EFECTIVO","deliveryMode":"A_LA_PUERTA","recipientType":"SELF"}' | jget retryAfterMinutes)
[ -n "$ESPERA" ] && ok "tras varias cancelaciones impone espera ($ESPERA min)" || bad "no impuso cooldown"

echo
echo "════════════════════════════"
[ "$FALLOS" = "0" ] && printf '\033[32mTODO OK\033[0m\n' || printf '\033[31m%s FALLO(S)\033[0m\n' "$FALLOS"
exit $FALLOS
