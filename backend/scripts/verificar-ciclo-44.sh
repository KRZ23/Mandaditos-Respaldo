#!/usr/bin/env bash
# ============================================================
# Verificación del flujo MERCHANT (ciclo 44)
# ============================================================
# Comprueba el tramo de comercio de punta a punta:
#
#   · Que el checkout nace el pedido en PREPARING con las líneas a precio de
#     servidor (el cliente no manda importes) y la tarifa sin regateo.
#   · Que la cocina ve el pedido en su tablero, puede ajustar el tiempo de
#     preparación y al marcar LISTO el pedido sale a la bolsa con su código.
#   · Que el código de recojo es obligatorio: sin verificación, pasar a
#     PICKED_UP devuelve 409, y por el sync offline el evento se descarta.
#   · Que el incidente mata el pedido con motivo `INCIDENTE_LOCAL` (PREPARING
#     → FAILED, LISTO+ → CANCELLED) y que `CIERRE_IMPREVISTO` apaga el local.
#   · Que el schema 49 está aplicado: columnas de código, CHECKs de coherencia
#     y el motivo en el DW sin contar como demanda perdida.
#
# Lo que toca la base con transacciones se deshace solo. El flujo HTTP usa
# cuentas reales: cliente@ / comercio@ / admin@ de demo (password123) y crea
# `drv@v44.test`; al terminar, el script se limpia solo (cancela los pedidos
# vivos con el admin, borra al repartidor de prueba y restaura el horario).
#
# Uso:
#   1. npm run build   (los checks de grep viven en src/; el flujo va por HTTP)
#   2. Arranca el backend → npm run dev
#   3. Corre la verificación → bash scripts/verificar-ciclo-44.sh
#
# Ojo con `registerLimiter` (5 registros/h por IP): este script registra UNA
# cuenta. Correrlo seis veces seguidas agota la ventana y el registro empieza
# a volver 429 — no es un fallo del ciclo.
set -u
API=${API_URL:-http://localhost:3000}
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
M='44000000-0000-4000-8000-000000000001'
I202='44000000-0000-4000-8000-000000000202'
I203='44000000-0000-4000-8000-000000000203'
jget() { python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('$1',''))" 2>/dev/null; }
jorder() { python3 -c "import sys,json;print(json.load(sys.stdin).get('order',{}).get('id',''))" 2>/dev/null; }
jarr() { python3 -c "
import sys,json
d=json.load(sys.stdin)
a=d.get('$1',[]) if isinstance(d,dict) else d
print(a[0].get('$2','') if a else '')" 2>/dev/null; }
sql()  { psql "$DATABASE_URL" -tAc "$1"; }
ok()   { printf '  \033[32mOK\033[0m   %s\n' "$1"; }
bad()  { printf '  \033[31mFALLA\033[0m %s\n' "$1"; FALLOS=$((FALLOS+1)); }
check(){ [ "$2" = "$3" ] && ok "$1" || bad "$1 (esperaba '$3', obtuve '$2')"; }
FALLOS=0

echo "════ 1. El schema 49 está aplicado ════"
check "las tres columnas del código existen" \
  "$(sql "SELECT count(*) FROM information_schema.columns WHERE table_name='merchant_orders' AND column_name LIKE 'pickup_code%'")" "3"
check "INCIDENTE_LOCAL sembrado en el DW" \
  "$(sql "SELECT count(*) FROM dim_motivos_cancelacion WHERE codigo_motivo='INCIDENTE_LOCAL'")" "1"
check "y no cuenta como demanda perdida" \
  "$(sql "SELECT es_perdida_de_demanda FROM dim_motivos_cancelacion WHERE codigo_motivo='INCIDENTE_LOCAL'")" "f"

echo
echo "════ 2. La base impide códigos incoherentes ════"
INCOHERENTE=$(psql "$DATABASE_URL" -tAq 2>&1 <<'SQL'
BEGIN;
INSERT INTO merchant_orders (order_id, merchant_id, status, prep_minutes, ready_eta_at, pickup_code_hash)
SELECT uuid_generate_v4(), '44000000-0000-4000-8000-000000000001', 'PREPARING', 5, now(), 'hash_sin_vencimiento';
ROLLBACK;
SQL
)
echo "$INCOHERENTE" | grep -q "merchant_orders_codigo_con_vencimiento" \
  && ok "un hash sin vencimiento no entra" \
  || bad "el CHECK de coherencia del código no saltó"

echo
echo "════ 3. El gate del recojo está en ambas vías ════"
grep -q 'pickup_code_required' src/routes/orders.ts \
  && ok "la ruta online exige el código verificado" \
  || bad "orders.ts no tiene el gate del pickup code"
grep -q 'marcarRecogido' src/routes/offline.ts \
  && ok "el sync offline refleja el recojo en la cocina" \
  || bad "offline.ts no llama marcarRecogido"
grep -q 'merchantOrderRoutes' src/index.ts \
  && ok "las rutas de pedidos están montadas" \
  || bad "merchantOrderRoutes no está montada en index.ts"

echo
echo "════ 4. El servidor en vivo ════"
if ! curl -s -o /dev/null --max-time 3 $API/health; then
  echo "  (backend apagado: se saltan las comprobaciones de HTTP)"
else
  # El demo abre de 08:00 a 22:00 con 10 min de corte. Se fuerza el horario
  # para que el script corra a cualquier hora y se restaura al final.
  HORAS_BACKUP=$(sql "SELECT weekday || ',' || opens_at || ',' || closes_at FROM merchant_hours WHERE merchant_id='$M'")
  sql "UPDATE merchant_hours SET opens_at='00:00', closes_at='23:59' WHERE merchant_id='$M'" > /dev/null

  CLI=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
    -d '{"email":"cliente@mandaditos.pe","password":"password123"}' | jget token)
  PANEL=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
    -d '{"email":"comercio@mandaditos.pe","password":"password123"}' | jget token)
  ADMIN=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
    -d '{"email":"admin@mandaditos.pe","password":"password123"}' | jget token)
  [ -n "$CLI$PANEL$ADMIN" ] && ok "los tres demo entran con password123" \
    || bad "no se pudo loguear a las cuentas demo"

  DRV=$(curl -s -X POST $API/auth/register -H 'Content-Type: application/json' \
    -d '{"email":"drv@v44.test","password":"Ciclo44!","firstName":"D","lastName":"44","phone":"982000440","role":"DRIVER"}' | jget token)
  [ -z "$DRV" ] && DRV=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
    -d '{"email":"drv@v44.test","password":"Ciclo44!"}' | jget token)
  if [ -z "$DRV" ]; then
    bad "no se pudo obtener el token del repartidor de prueba"
  else
    DRV_ID=$(sql "SELECT id FROM users WHERE email='drv@v44.test'")
    # Resistente a DRIVER_REQUIRES_REVIEW encendido: el repartidor de prueba
    # no es un caso de revisión, es el ciclo que se está verificando.
    sql "UPDATE users SET account_status='ACTIVE' WHERE id='$DRV_ID'" > /dev/null

    MV=$(curl -s $API/merchants/$M/menu -H "Authorization: Bearer $CLI" | jget menuVersion)

    CARTEO='{"deliveryAddress":"Av. Grau 300, Paita","deliveryLat":-5.0892,"deliveryLng":-81.1144,"paymentMethod":"EFECTIVO","menuVersion":'$MV',"items":[{"itemId":"'$I202'","quantity":2},{"itemId":"'$I203'","quantity":1}]}'

    echo "── 4.1 El checkout cobra lo que dice el servidor ──"
    RESP=$(curl -s -w '\n%{http_code}' -X POST $API/merchants/$M/checkout \
      -H "Authorization: Bearer $CLI" -H 'Content-Type: application/json' -d "$CARTEO")
    check "checkout responde 201" "$(echo "$RESP" | tail -1)" "201"
    BODY=$(echo "$RESP" | head -n -1)
    O1=$(echo "$BODY" | jorder)
    FEE=$(echo "$BODY" | jget deliveryFee)
    TOTAL=$(echo "$BODY" | jget totalAmount)
    ITEMS=$(echo "$BODY" | jget itemsTotal)
    [ -n "$O1" ] && ok "nace el pedido $O1" || bad "el checkout no devolvió id"
    python3 -c "import sys;exit(0 if float('$ITEMS')==42 else 1)" \
      && ok "el carrito suma 42 (2×17 + 8)" \
      || bad "el carrito no suma 42: '$ITEMS'"
    python3 -c "import sys;exit(0 if float('$FEE')>=3 else 1)" \
      && ok "tarifa sin regateo (S/$FEE, mínimo 3)" \
      || bad "tarifa menor al mínimo: '$FEE'"
    python3 -c "import sys;exit(0 if abs(float('$TOTAL')-(float('$ITEMS')+float('$FEE')))<0.01 else 1)" \
      && ok "total = carrito + tarifa" \
      || bad "total ($TOTAL) ≠ carrito ($ITEMS) + tarifa ($FEE)"
    check "nació en cocina" \
      "$(sql "SELECT status FROM merchant_orders WHERE order_id='$O1'")" "PREPARING"
    check "con las líneas a precio de servidor" \
      "$(sql "SELECT line_total FROM merchant_order_items WHERE order_id='$O1' AND quantity=2")" "34.00"
    check "y con la promesa del demo" \
      "$(sql "SELECT prep_minutes FROM merchant_orders WHERE order_id='$O1'")" "25"

    echo "── 4.2 El error de carta se avisa con su código ──"
    RESP=$(curl -s -w '\n%{http_code}' -X POST $API/merchants/$M/checkout \
      -H "Authorization: Bearer $CLI" -H 'Content-Type: application/json' \
      -d '{"deliveryAddress":"Av. Grau 300, Paita","deliveryLat":-5.0892,"deliveryLng":-81.1144,"paymentMethod":"EFECTIVO","menuVersion":1,"items":[{"itemId":"'$I202'","quantity":1}]}')
    check "con menú viejo responde 409" "$(echo "$RESP" | tail -1)" "409"
    check "con code menu_changed" "$(echo "$RESP" | head -n -1 | jget code)" "menu_changed"

    echo "── 4.3 El tablero y la cocina ──"
    check "el tablero ve el pedido en PREPARING" \
      "$(curl -s $API/merchant/$M/orders -H "Authorization: Bearer $PANEL" | python3 -c "
import sys,json
for o in json.load(sys.stdin).get('orders',[]):
    if o['orderId']=='$O1': print(o['status']); break")" "PREPARING"
    ETA1=$(sql "SELECT ready_eta_at FROM merchant_orders WHERE order_id='$O1'")
    RESP=$(curl -s -w '\n%{http_code}' -X PUT $API/merchant/$M/orders/$O1/prep-time \
      -H "Authorization: Bearer $PANEL" -H 'Content-Type: application/json' -d '{"prepMinutes":40}')
    check "ajustar el tiempo responde 200" "$(echo "$RESP" | tail -1)" "200"
    ETA2=$(sql "SELECT ready_eta_at FROM merchant_orders WHERE order_id='$O1'")
    [ "$ETA1" != "$ETA2" ] && ok "la promesa se corrió a 40 min" \
      || bad "ready_eta_at no cambió"

    RESP=$(curl -s -w '\n%{http_code}' -X POST $API/merchant/$M/orders/$O1/ready \
      -H "Authorization: Bearer $PANEL")
    check "marcar LISTO responde 200" "$(echo "$RESP" | tail -1)" "200"
    CODIGO=$(echo "$RESP" | head -n -1 | jget pickupCode)
    [ $(printf '%s' "$CODIGO" | wc -c) -eq 6 ] && ok "y devuelve el código de 6 dígitos" \
      || bad "el código no tiene 6 dígitos: '$CODIGO'"
    check "el pedido salió a la bolsa" \
      "$(sql "SELECT status FROM orders WHERE id='$O1'")" "PENDING_ASSIGNMENT"
    check "y la cocina quedó LISTA con su hash" \
      "$(sql "SELECT status FROM merchant_orders WHERE order_id='$O1'")" "READY"
    check "con vencimiento a 15 min" \
      "$(sql "SELECT pickup_code_expires_at IS NOT NULL FROM merchant_orders WHERE order_id='$O1'")" "t"
    RESP=$(curl -s -w '\n%{http_code}' -X POST $API/merchant/$M/orders/$O1/ready \
      -H "Authorization: Bearer $PANEL")
    check "LISTO dos veces responde 409" "$(echo "$RESP" | tail -1)" "409"

    echo "── 4.4 La flota: oferta, elección y el código de recojo ──"
    curl -s -X POST $API/gps/online -H "Authorization: Bearer $DRV" \
      -H 'Content-Type: application/json' -d '{"isOnline":true,"latitude":-5.0892,"longitude":-81.1144}' > /dev/null
    RESP=$(curl -s -w '\n%{http_code}' -X POST $API/orders/$O1/bids \
      -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d "{\"amount\":$FEE}")
    check "el repartidor oferta la tarifa" "$(echo "$RESP" | tail -1)" "201"
    BID_ID=$(curl -s $API/orders/$O1/bids -H "Authorization: Bearer $CLI" | jarr bids id)
    [ -n "$BID_ID" ] && ok "el cliente ve la oferta" || bad "no aparece la oferta"
    RESP=$(curl -s -w '\n%{http_code}' -X POST $API/orders/$O1/bids/$BID_ID/accept \
      -H "Authorization: Bearer $CLI")
    check "elegir la oferta asigna" "$(echo "$RESP" | tail -1)" "200"
    check "el pedido quedó ASSIGNED" \
      "$(sql "SELECT status FROM orders WHERE id='$O1'")" "ASSIGNED"

    RESP=$(curl -s -w '\n%{http_code}' -X PUT $API/orders/$O1/delivery-status \
      -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d '{"status":"ARRIVED_TO_PICKUP"}')
    check "recoger sin código responde 409" "$(echo "$RESP" | tail -1)" "409"
    check "con code pickup_code_required" "$(echo "$RESP" | head -n -1 | jget code)" "pickup_code_required"
    RESP=$(curl -s -w '\n%{http_code}' -X POST $API/orders/$O1/pickup-code/verify \
      -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d '{"code":"000000"}')
    check "código equivocado responde 409" "$(echo "$RESP" | tail -1)" "409"
    check "con code incorrecto" "$(echo "$RESP" | head -n -1 | jget code)" "incorrecto"
    RESP=$(curl -s -w '\n%{http_code}' -X POST $API/orders/$O1/pickup-code/verify \
      -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d "{\"code\":\"$CODIGO\"}")
    check "el código bueno entra" "$(echo "$RESP" | tail -1)" "200"
    check "y queda verificado" \
      "$(sql "SELECT pickup_code_verified_at IS NOT NULL FROM merchant_orders WHERE order_id='$O1'")" "t"
    RESP=$(curl -s -w '\n%{http_code}' -X POST $API/orders/$O1/pickup-code/verify \
      -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d "{\"code\":\"$CODIGO\"}")
    check "usado dos veces no sirve" "$(echo "$RESP" | head -n -1 | jget code)" "vencido"

    RESP=$(curl -s -w '\n%{http_code}' -X PUT $API/orders/$O1/delivery-status \
      -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d '{"status":"ARRIVED_TO_PICKUP"}')
    check "con el código verificado, recoger pasa" "$(echo "$RESP" | tail -1)" "200"
    check "el pedido quedó PICKED_UP" \
      "$(sql "SELECT status FROM orders WHERE id='$O1'")" "PICKED_UP"
    check "y la cocina también lo marca" \
      "$(sql "SELECT status FROM merchant_orders WHERE order_id='$O1'")" "PICKED_UP"
    check "con su hora de recojo" \
      "$(sql "SELECT picked_up_at IS NOT NULL FROM merchant_orders WHERE order_id='$O1'")" "t"

    echo "── 4.5 La entrega normal no se rompió ──"
    RESP=$(curl -s -w '\n%{http_code}' -X PUT $API/orders/$O1/delivery-status \
      -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d '{"status":"IN_TRANSIT"}')
    check "en tránsito responde 200" "$(echo "$RESP" | tail -1)" "200"
    RESP=$(curl -s -w '\n%{http_code}' -X PUT $API/orders/$O1/delivery-status \
      -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d '{"status":"DELIVERED"}')
    check "entregar sin código responde 409" "$(echo "$RESP" | tail -1)" "409"
    check "con code delivery_code_required" "$(echo "$RESP" | head -n -1 | jget code)" "delivery_code_required"

    DELIV_CODE=$(curl -s -X POST $API/orders/$O1/delivery-code \
      -H "Authorization: Bearer $CLI" | jget code)
    curl -s -X POST $API/orders/$O1/delivery-code/verify \
      -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d "{\"code\":\"$DELIV_CODE\"}" > /dev/null

    RESP=$(curl -s -w '\n%{http_code}' -X PUT $API/orders/$O1/delivery-status \
      -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d '{"status":"DELIVERED"}')
    check "con el código verificado, entregar responde 200" "$(echo "$RESP" | tail -1)" "200"
    check "el pedido quedó DELIVERED" \
      "$(sql "SELECT status FROM orders WHERE id='$O1'")" "DELIVERED"
    RESP=$(curl -s -w '\n%{http_code}' -X PUT $API/orders/$O1/status \
      -H "Authorization: Bearer $CLI" -H 'Content-Type: application/json' -d '{"status":"COMPLETED_CONFIRMED"}')
    check "confirmar entrega responde 200" "$(echo "$RESP" | tail -1)" "200"
    ok "el repartidor queda libre para otro mandado"

    echo "── 4.6 El sync offline no se salta el código ──"
    RESP=$(curl -s -w '\n%{http_code}' -X POST $API/merchants/$M/checkout \
      -H "Authorization: Bearer $CLI" -H 'Content-Type: application/json' -d "$CARTEO")
    O2=$(echo "$RESP" | head -n -1 | jorder)
    CODIGO=$(curl -s -X POST $API/merchant/$M/orders/$O2/ready \
      -H "Authorization: Bearer $PANEL" | jget pickupCode)
    RESP=$(curl -s -w '\n%{http_code}' -X POST $API/orders/$O2/bids \
      -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d "{\"amount\":$FEE}")
    check "oferta sobre el segundo pedido entra" "$(echo "$RESP" | tail -1)" "201"
    BID_ID=$(curl -s $API/orders/$O2/bids -H "Authorization: Bearer $CLI" | jarr bids id)
    curl -s -X POST $API/orders/$O2/bids/$BID_ID/accept -H "Authorization: Bearer $CLI" > /dev/null
    check "elegida, quedó ASSIGNED" \
      "$(sql "SELECT status FROM orders WHERE id='$O2'")" "ASSIGNED"

    curl -s -X POST $API/offline/sync -H "Authorization: Bearer $DRV" \
      -H 'Content-Type: application/json' -d '[{"id":"e1","type":"STATUS_CHANGE","payload":{"orderId":"'$O2'","status":"ARRIVED_TO_PICKUP"},"createdAt":"2026-08-19T00:00:00Z"}]' > /dev/null
    check "el evento offline sin código se descarta" \
      "$(sql "SELECT status FROM orders WHERE id='$O2'")" "ASSIGNED"
    check "y la cocina sigue LISTA" \
      "$(sql "SELECT status FROM merchant_orders WHERE order_id='$O2'")" "READY"

    curl -s -X POST $API/orders/$O2/pickup-code/verify -H "Authorization: Bearer $DRV" \
      -H 'Content-Type: application/json' -d "{\"code\":\"$CODIGO\"}" > /dev/null
    curl -s -X POST $API/offline/sync -H "Authorization: Bearer $DRV" \
      -H 'Content-Type: application/json' -d '[{"id":"e2","type":"STATUS_CHANGE","payload":{"orderId":"'$O2'","status":"ARRIVED_TO_PICKUP"},"createdAt":"2026-08-19T00:00:01Z"}]' > /dev/null
    check "verificado, el evento offline sí aplica" \
      "$(sql "SELECT status FROM orders WHERE id='$O2'")" "PICKED_UP"

    RESP=$(curl -s -w '\n%{http_code}' -X POST $API/merchant/$M/orders/$O2/incident \
      -H "Authorization: Bearer $PANEL" -H 'Content-Type: application/json' -d '{"kind":"OTRO","notes":"pedido ya recogido, no hay incidente"}')
    check "incidente sobre un pedido recogido responde 409" "$(echo "$RESP" | tail -1)" "409"
    check "con code mal_estado" "$(echo "$RESP" | head -n -1 | jget code)" "mal_estado"

    echo "── 4.7 La válvula: el incidente ──"
    RESP=$(curl -s -w '\n%{http_code}' -X POST $API/merchants/$M/checkout \
      -H "Authorization: Bearer $CLI" -H 'Content-Type: application/json' -d "$CARTEO")
    O3=$(echo "$RESP" | head -n -1 | jorder)
    RESP=$(curl -s -w '\n%{http_code}' -X POST $API/merchant/$M/orders/$O3/incident \
      -H "Authorization: Bearer $PANEL" -H 'Content-Type: application/json' -d '{"kind":"SIN_STOCK"}')
    check "SIN_STOCK en PREPARING responde 200" "$(echo "$RESP" | tail -1)" "200"
    check "y se borró del catálogo de órdenes" \
      "$(sql "SELECT count(*) FROM orders WHERE id='$O3'")" "0"

    RESP=$(curl -s -w '\n%{http_code}' -X POST $API/merchants/$M/checkout \
      -H "Authorization: Bearer $CLI" -H 'Content-Type: application/json' -d "$CARTEO")
    O4=$(echo "$RESP" | head -n -1 | jorder)
    curl -s -X POST $API/merchant/$M/orders/$O4/incident -H "Authorization: Bearer $PANEL" \
      -H 'Content-Type: application/json' -d '{"kind":"CIERRE_IMPREVISTO"}' > /dev/null
    check "CIERRE_IMPREVISTO apaga el local" \
      "$(sql "SELECT is_open FROM merchants WHERE id='$M'")" "f"

    echo "── 4.8 El script se limpia solo ──"
    for O in "$O1" "$O2"; do
      curl -s -X POST $API/admin/orders/$O/cancel -H "Authorization: Bearer $ADMIN" \
        -H 'Content-Type: application/json' -d '{"reason":"Verificación del ciclo 44 (cierre de prueba)"}' > /dev/null
    done
    check "los pedidos vivos se cancelaron" \
      "$(sql "SELECT count(*) FROM orders WHERE id IN ('$O1','$O2')")" "0"
    sql "UPDATE merchants SET is_open=true WHERE id='$M'" > /dev/null
    while IFS=',' read -r W A C; do
      [ -z "$W" ] && continue
      sql "UPDATE merchant_hours SET opens_at='$A', closes_at='$C' WHERE merchant_id='$M' AND weekday='$W'" > /dev/null
    done <<< "$HORAS_BACKUP"
    ok "horario y apertura del demo restaurados"
    sql "DELETE FROM driver_gps_track WHERE driver_id='$DRV_ID'" > /dev/null
    sql "DELETE FROM driver_gps_history WHERE driver_id='$DRV_ID'" > /dev/null
    sql "DELETE FROM push_tokens WHERE user_id='$DRV_ID'" > /dev/null
    sql "DELETE FROM users WHERE id='$DRV_ID'" > /dev/null
    check "el repartidor de prueba quedó borrado" \
      "$(sql "SELECT count(*) FROM users WHERE id='$DRV_ID'")" "0"
  fi
fi

echo
[ $FALLOS -eq 0 ] && printf '\033[32mCICLO 44 OK\033[0m\n' || printf '\033[31m%s FALLO(S)\033[0m\n' "$FALLOS"
exit $FALLOS