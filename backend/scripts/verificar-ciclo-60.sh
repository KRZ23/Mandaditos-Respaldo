#!/usr/bin/env bash
# ============================================================
# Verificación end-to-end del ciclo 60 (suscripción de turnos)
# ============================================================
# Comprueba que un repartidor no puede ponerse en línea sin un turno
# activo, que el admin puede asignar turnos, y que la verificación
# de turno bloquea/desbloquea correctamente el online.
#
# Uso:
#   1. Arranca el backend    → npm run dev
#   2. Corre la verificación → bash scripts/verificar-ciclo-60.sh
#   3. Borra lo que dejó     → bash scripts/verificar-ciclo-60-limpiar.sh
#
# Todo lo que crea vive bajo @v60.test.
set -u
API=${API_URL:-http://localhost:3000}
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a

jget() { python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('$1',''))" 2>/dev/null; }
jget_nested() { python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('$1',{}).get('$2',''))" 2>/dev/null; }
jcode() { python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('code',''))" 2>/dev/null; }
sql()  { psql "$DATABASE_URL" -tAc "$1"; }
ok()   { printf '  \033[32mOK\033[0m   %s\n' "$1"; }
bad()  { printf '  \033[31mFALLA\033[0m %s\n' "$1"; FALLOS=$((FALLOS+1)); }
check(){ [ "$2" = "$3" ] && ok "$1" || bad "$1 (esperaba '$3', obtuve '$2')"; }
FALLOS=0

reg() {
  local out tok
  out=$(curl -s -X POST $API/auth/register -H 'Content-Type: application/json' \
    -d "{\"email\":\"$1\",\"password\":\"Verif60!\",\"firstName\":\"V\",\"lastName\":\"60\",\"phone\":\"$3\",\"role\":\"$2\"}")
  tok=$(echo "$out" | jget token)
  [ -z "$tok" ] && tok=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
    -d "{\"email\":\"$1\",\"password\":\"Verif60!\"}" | jget token)
  echo "$tok"
}

# Detectar turno actual: si estamos en 06:00-18:00 Perú (11:00-23:00 UTC)
# es MORNING, si no NIGHT.
CURRENT_HOUR_UTC=$(TZ=UTC date +%H)
CURRENT_HOUR_PERU=$(( (CURRENT_HOUR_UTC - 5 + 24) % 24 ))
if [ "$CURRENT_HOUR_PERU" -ge 6 ] && [ "$CURRENT_HOUR_PERU" -lt 18 ]; then
  CURRENT_SHIFT="MORNING"
  WRONG_SHIFT="NIGHT"
else
  CURRENT_SHIFT="NIGHT"
  WRONG_SHIFT="MORNING"
fi

echo "════ Preparando ════"
echo "Hora Peru: ${CURRENT_HOUR_PERU}:00 → turno actual: $CURRENT_SHIFT"
HASH=$(node -e "console.log(require('bcryptjs').hashSync('Verif60!', 12))")
sql "INSERT INTO users (email, password_hash, first_name, last_name, phone, role)
     VALUES ('admin@v60.test', '$HASH', 'Admin', 'V60', '986000001', 'PLATFORM_ADMIN')
     ON CONFLICT (email) DO NOTHING" > /dev/null
ADM=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@v60.test","password":"Verif60!"}' | jget token)
DRV=$(reg driver@v60.test DRIVER 986000002)
[ -z "$ADM" ] && { echo "no hay servidor o el admin no pudo entrar"; exit 1; }
DID=$(sql "SELECT id FROM users WHERE email='driver@v60.test'")

# ── Helper: curl con auth ──
auth() { echo "-H \"Authorization: Bearer $1\""; }

echo
echo "════ 1. Admin solo puede gestionar turnos ════"
check "admin puede listar suscripciones" \
  "$(curl -s -o /dev/null -w '%{http_code}' $API/admin/driver-shifts -H "Authorization: Bearer $ADM")" "200"
check "cliente recibe 403 en turnos" \
  "$(curl -s -o /dev/null -w '%{http_code}' $API/admin/driver-shifts -H "Authorization: Bearer $(reg cliente@v60.test CLIENT 986000003)")" "403"
check "sin sesión recibe 401" \
  "$(curl -s -o /dev/null -w '%{http_code}' $API/admin/driver-shifts)" "401"

echo
echo "════ 2. Sin turno activo, no puede ponerse en línea ════"
check "driver sin turno recibe 403 al ponerse en línea" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/gps/online -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d '{"isOnline":true,"latitude":-5.089,"longitude":-81.114}')" "403"
BODY=$(curl -s -X POST $API/gps/online -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d '{"isOnline":true,"latitude":-5.089,"longitude":-81.114}')
check "respuesta dice shift_required" "$(echo "$BODY" | jcode)" "shift_required"

echo
echo "════ 3. Driver puede ver configuración de turnos ════"
CFG=$(curl -s $API/driver/shifts/config -H "Authorization: Bearer $DRV")
check "config trae turnos" \
  "$(echo "$CFG" | python3 -c "import sys,json;d=json.load(sys.stdin);print(len(d.get('shifts',[])))")" "3"
check "turno actual es MORNING o NIGHT" \
  "$(echo "$CFG" | python3 -c "import sys,json;d=json.load(sys.stdin);cs=d.get('currentShift','');print('ok' if cs in ('MORNING','NIGHT') else cs)")" "ok"

echo
echo "════ 4. Driver sin suscripción, canGoOnline=false ════"
ACTIVE=$(curl -s $API/driver/shifts/active -H "Authorization: Bearer $DRV")
check "no tiene suscripción activa" \
  "$(echo "$ACTIVE" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('hasActiveSubscription'))")" "False"
check "canGoOnline es false" \
  "$(echo "$ACTIVE" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('canGoOnline'))")" "False"

echo
echo "════ 5. Admin asigna turno WRONG (el que no cubre ahora) ════"
check "asignar turno $WRONG_SHIFT (no cubre el actual)" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/admin/driver-shifts -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' -d "{\"driverId\":\"$DID\",\"shiftType\":\"$WRONG_SHIFT\",\"paidAmount\":20}")" "201"

echo
echo "════ 6. Con turno que no cubre el actual, sigue bloqueado ════"
check "driver con turno $WRONG_SHIFT recibe 403 (turno no cubre)" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/gps/online -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d '{"isOnline":true,"latitude":-5.089,"longitude":-81.114}')" "403"
BODY2=$(curl -s -X POST $API/gps/online -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d '{"isOnline":true,"latitude":-5.089,"longitude":-81.114}')
check "respuesta dice shift_mismatch" "$(echo "$BODY2" | jcode)" "shift_mismatch"

ACTIVE2=$(curl -s $API/driver/shifts/active -H "Authorization: Bearer $DRV")
check "tiene suscripción pero no cubre" \
  "$(echo "$ACTIVE2" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('hasActiveSubscription'))")" "True"
check "canGoOnline sigue en false" \
  "$(echo "$ACTIVE2" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('canGoOnline'))")" "False"

echo
echo "════ 7. Admin reasigna con turno correcto (reemplaza el viejo) ════"
check "asignar turno $CURRENT_SHIFT (cubre el actual)" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/admin/driver-shifts -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' -d "{\"driverId\":\"$DID\",\"shiftType\":\"$CURRENT_SHIFT\",\"paidAmount\":20}")" "201"

check "la suscripción aparece en la lista" \
  "$(curl -s "$API/admin/driver-shifts?driverId=$DID" -H "Authorization: Bearer $ADM" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('total'))")" "1"

echo
echo "════ 8. Con turno que cubre el actual, puede ponerse en línea ════"
check "driver con turno $CURRENT_SHIFT puede ponerse en línea" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/gps/online -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d '{"isOnline":true,"latitude":-5.089,"longitude":-81.114}')" "200"

echo
echo "════ 9. Driver ve su suscripción activa ════"
ACTIVE3=$(curl -s $API/driver/shifts/active -H "Authorization: Bearer $DRV")
check "tiene suscripción activa" \
  "$(echo "$ACTIVE3" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('hasActiveSubscription'))")" "True"
check "canGoOnline es true" \
  "$(echo "$ACTIVE3" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('canGoOnline'))")" "True"
SHIFT_TYPE=$(echo "$ACTIVE3" | python3 -c "import sys,json;d=json.load(sys.stdin);s=d.get('subscription');print(s.get('shiftType') if s else '')")
check "tipo de turno es correcto" "$SHIFT_TYPE" "$CURRENT_SHIFT"

echo
echo "════ 10. Historial del driver ════"
HIST=$(curl -s $API/driver/shifts/history -H "Authorization: Bearer $DRV")
check "historial tiene 2 suscripciones" \
  "$(echo "$HIST" | python3 -c "import sys,json;d=json.load(sys.stdin);print(len(d.get('subscriptions',[])))")" "2"

echo
echo "════ 11. Admin cancela la suscripción ════"
SUB_ID=$(sql "SELECT id FROM driver_shift_subscriptions WHERE driver_id='$DID' AND status='ACTIVE' LIMIT 1")
check "cancelar suscripción" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X DELETE "$API/admin/driver-shifts/$SUB_ID" -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' -d '{"reason":"Verificacion automatica del ciclo 60"}')" "200"

check "la suscripción quedó CANCELLED" \
  "$(sql "SELECT status FROM driver_shift_subscriptions WHERE id='$SUB_ID'")" "CANCELLED"

echo
echo "════ 12. Sin turno, vuelve a bloquearse en línea ════"
check "driver sin turno recibe 403 al ponerse en línea" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/gps/online -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d '{"isOnline":true,"latitude":-5.089,"longitude":-81.114}')" "403"

echo
echo "════ 13. Asignar turno BOTH cubre todo ════"
check "asignar turno BOTH" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/admin/driver-shifts -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' -d "{\"driverId\":\"$DID\",\"shiftType\":\"BOTH\",\"paidAmount\":30}")" "201"

check "tiene 1 suscripción activa" \
  "$(sql "SELECT count(*) FROM driver_shift_subscriptions WHERE driver_id='$DID' AND status='ACTIVE'")" "1"

check "el turno activo es BOTH" \
  "$(sql "SELECT shift_type FROM driver_shift_subscriptions WHERE driver_id='$DID' AND status='ACTIVE'")" "BOTH"

check "driver con turno BOTH puede ponerse en línea" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/gps/online -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d '{"isOnline":true,"latitude":-5.089,"longitude":-81.114}')" "200"

echo
echo "════ 14. Asignar turno a driver inexistente ════"
check "asignar a driver inexistente da 404" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/admin/driver-shifts -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' -d '{"driverId":"00000000-0000-0000-0000-000000000000","shiftType":"MORNING"}')" "404"

echo
echo "════ 15. Asignar turno inválido ════"
INVALID_BODY="{\"driverId\":\"$DID\",\"shiftType\":\"INVALIDO\"}"
check "shiftType inválido da 400" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/admin/driver-shifts -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' -d "$INVALID_BODY")" "400"

echo
echo "════ 16. Driver sin turno propio ════"
DRV2=$(reg driver2@v60.test DRIVER 986000004)
check "driver2 sin turno recibe 403" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/gps/online -H "Authorization: Bearer $DRV2" -H 'Content-Type: application/json' -d '{"isOnline":true,"latitude":-5.089,"longitude":-81.114}')" "403"

echo
echo "════ 17. Historial completo ════"
HIST2=$(curl -s $API/driver/shifts/history -H "Authorization: Bearer $DRV")
TOTAL=$(echo "$HIST2" | python3 -c "import sys,json;d=json.load(sys.stdin);print(len(d.get('subscriptions',[])))")
if [ "$TOTAL" -ge 3 ]; then HIST_OK="ok"; else HIST_OK="$TOTAL"; fi
check "historial tiene 3 o mas suscripciones" "$HIST_OK" "ok"

echo
echo "════ 18. Asignar turno no solapado → PENDING ════"
# Driver tiene ACTIVE BOTH. Asignar MORNING (no cubre si es NIGHT, o viceversa)
# Si el turno asignado NO cubre el actual y NO se superpone → PENDING
NON_CURRENT=$([ "$CURRENT_SHIFT" = "MORNING" ] && echo "NIGHT" || echo "MORNING")
# BOTH se superpone con todo, así que si hay un BOTH activo hay que cancelarlo primero
BOTH_ID=$(sql "SELECT id FROM driver_shift_subscriptions WHERE driver_id='$DID' AND status='ACTIVE' AND shift_type='BOTH' LIMIT 1")
if [ -n "$BOTH_ID" ]; then
  curl -s -o /dev/null -X DELETE "$API/admin/driver-shifts/$BOTH_ID" -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' -d '{"reason":"Limpiar para test PENDING"}'
fi
# Ahora asignamos el turno correcto (ACTIVE)
curl -s -o /dev/null -X POST $API/admin/driver-shifts -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' -d "{\"driverId\":\"$DID\",\"shiftType\":\"$CURRENT_SHIFT\",\"paidAmount\":20}"
# Ahora asignamos el turno que NO cubre → debe ser PENDING
PENDING_RESULT=$(curl -s -X POST $API/admin/driver-shifts -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' -d "{\"driverId\":\"$DID\",\"shiftType\":\"$NON_CURRENT\",\"paidAmount\":20}")
PENDING_STATUS=$(echo "$PENDING_RESULT" | jget_nested subscription status)
check "turno $NON_CURRENT asignado sobre $CURRENT_SHIFT activo → PENDING" "$PENDING_STATUS" "PENDING"

echo
echo "════ 19. Driver sigue en línea con turno PENDING ════"
check "driver con turno $CURRENT_SHIFT sigue online" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/gps/online -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d '{"isOnline":true,"latitude":-5.089,"longitude":-81.114}')" "200"
ACTIVE4=$(curl -s $API/driver/shifts/active -H "Authorization: Bearer $DRV")
check "sigue teniendo suscripción activa" \
  "$(echo "$ACTIVE4" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('hasActiveSubscription'))")" "True"
check "tiene pendingSubscription" \
  "$(echo "$ACTIVE4" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('pendingSubscription') is not None)")" "True"

echo
echo "════ 20. Cancelar ACTIVE, PENDING sigue ahí ════"
ACTIVE_ID=$(sql "SELECT id FROM driver_shift_subscriptions WHERE driver_id='$DID' AND status='ACTIVE' LIMIT 1")
curl -s -o /dev/null -X DELETE "$API/admin/driver-shifts/$ACTIVE_ID" -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' -d '{"reason":"Test: cancelar ACTIVE no borra PENDING"}'
check "ACTIVE quedó CANCELLED" \
  "$(sql "SELECT status FROM driver_shift_subscriptions WHERE id='$ACTIVE_ID'")" "CANCELLED"
PENDING_COUNT=$(sql "SELECT count(*) FROM driver_shift_subscriptions WHERE driver_id='$DID' AND status='PENDING'")
check "PENDING sigue existiendo" "$PENDING_COUNT" "1"

echo
echo "════ 21. PENDING no desbloquea online ════"
check "driver con solo PENDING recibe 403" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/gps/online -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d '{"isOnline":true,"latitude":-5.089,"longitude":-81.114}')" "403"

echo
echo "════ 22. Asignar turno que solapa cancela ACTIVE y crea ACTIVE ════"
# Asignar MORNING (ACTIVE, porque no hay otro ACTIVE) y luego BOTH (se superpone)
curl -s -o /dev/null -X POST $API/admin/driver-shifts -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' -d "{\"driverId\":\"$DID\",\"shiftType\":\"$CURRENT_SHIFT\",\"paidAmount\":20}"
BOTH_RESULT=$(curl -s -X POST $API/admin/driver-shifts -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' -d "{\"driverId\":\"$DID\",\"shiftType\":\"BOTH\",\"paidAmount\":30}")
BOTH_STATUS=$(echo "$BOTH_RESULT" | jget_nested subscription status)
check "BOTH sobre $CURRENT_SHIFT → ACTIVE (reemplazo)" "$BOTH_STATUS" "ACTIVE"
check "solo 1 ACTIVE" \
  "$(sql "SELECT count(*) FROM driver_shift_subscriptions WHERE driver_id='$DID' AND status='ACTIVE'")" "1"

# ── Resumen ──
echo
if [ "$FALLOS" -eq 0 ]; then
  printf '\033[32mCICLO 60 OK\033[0m — 22 checks pasaron\n'
else
  printf '\033[31m%s FALLO(S)\033[0m en la verificación del ciclo 60\n' "$FALLOS"
fi
exit "$FALLOS"
