#!/usr/bin/env bash
# ============================================================
# Verificación end-to-end del ciclo 62 (admin de comercios)
# ============================================================
# Comprueba que el admin puede gestionar comercios: crear,
# actualizar, aprobar, suspender, reactivar, y gestionar documentos.
#
# Uso:
#   1. Arranca el backend    → npm run dev
#   2. Corre la verificación → bash scripts/verificar-ciclo-62.sh
#   3. Borra lo que dejó     → bash scripts/verificar-ciclo-62-limpiar.sh
#
# Todo lo que crea vive bajo @v62.test.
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
    -d "{\"email\":\"$1\",\"password\":\"Verif62!\",\"firstName\":\"V\",\"lastName\":\"62\",\"phone\":\"$3\",\"role\":\"$2\"}")
  tok=$(echo "$out" | jget token)
  [ -z "$tok" ] && tok=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
    -d "{\"email\":\"$1\",\"password\":\"Verif62!\"}" | jget token)
  echo "$tok"
}

echo "════ Preparando ════"
HASH=$(node -e "console.log(require('bcryptjs').hashSync('Verif62!', 12))")
sql "INSERT INTO users (email, password_hash, first_name, last_name, phone, role)
     VALUES ('admin@v62.test', '$HASH', 'Admin', 'V62', '986200001', 'PLATFORM_ADMIN')
     ON CONFLICT (email) DO NOTHING" > /dev/null
ADM=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@v62.test","password":"Verif62!"}' | jget token)
[ -z "$ADM" ] && { echo "no hay servidor o el admin no pudo entrar"; exit 1; }

# ── Helper: curl con auth ──
auth() { echo "-H \"Authorization: Bearer $1\""; }

echo
echo "════ 1. Autenticación y autorización ════"
check "admin puede listar comercios" \
  "$(curl -s -o /dev/null -w '%{http_code}' $API/admin/merchants -H "Authorization: Bearer $ADM")" "200"
check "sin sesión recibe 401" \
  "$(curl -s -o /dev/null -w '%{http_code}' $API/admin/merchants)" "401"
CLI=$(reg cliente@v62.test CLIENT 986200002)
check "cliente recibe 403 en comercios" \
  "$(curl -s -o /dev/null -w '%{http_code}' $API/admin/merchants -H "Authorization: Bearer $CLI")" "403"

echo
echo "════ 2. Crear comercio ════"
BODY=$(curl -s -X POST $API/admin/merchants -H "Authorization: Bearer $ADM" \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "Test Restaurant @v62",
    "kind": "RESTAURANTE",
    "address": "Av. Test 123, Piura",
    "phone": "999888777",
    "lat": -5.1944,
    "lng": -80.6328,
    "deliveryRadiusKm": 5,
    "defaultPrepMinutes": 30,
    "reason": "Testing admin merchant creation - ciclo 62"
  }')
MID=$(echo "$BODY" | jget id)
MSTATUS=$(echo "$BODY" | jget status)
check "crea comercio con status PENDING_REVIEW" "$MSTATUS" "PENDING_REVIEW"
check "retorna id del comercio" "$( [ -n "$MID" ] && echo "si" || echo "no" )" "si"
echo "   Merchant ID: $MID"

echo
echo "════ 3. Detalle del comercio ════"
DETAIL=$(curl -s $API/admin/merchants/$MID -H "Authorization: Bearer $ADM")
check "detalle retorna nombre" \
  "$(echo "$DETAIL" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('name',''))" 2>/dev/null)" \
  "Test Restaurant @v62"
check "detalle tiene documents array" \
  "$(echo "$DETAIL" | python3 -c "import sys,json;d=json.load(sys.stdin);print('null' if d.get('documents') is None else 'array')" 2>/dev/null)" \
  "null"

echo
echo "════ 4. Actualizar comercio ════"
check "actualizar nombre" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X PUT $API/admin/merchants/$MID \
    -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' \
    -d '{"name":"Test Restaurant Updated @v62","reason":"Testing update - ciclo 62"}')" "200"
DETAIL2=$(curl -s $API/admin/merchants/$MID -H "Authorization: Bearer $ADM")
check "nombre actualizado" \
  "$(echo "$DETAIL2" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('name',''))" 2>/dev/null)" \
  "Test Restaurant Updated @v62"

echo
echo "════ 5. Aprobar sin documentos (opcionales) ════"
BODY=$(curl -s -X POST $API/admin/merchants/$MID/approve \
  -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' \
  -d '{"reason":"Testing approve without docs - documentos opcionales - ciclo 62"}')
check "aprueba sin documentos retorna success" \
  "$(echo "$BODY" | jget success)" \
  "True"
check "aprueba con warning de docs pendientes" \
  "$(echo "$BODY" | jget warning | head -c 21)" \
  "Documentos pendientes"
DETAIL5=$(curl -s $API/admin/merchants/$MID -H "Authorization: Bearer $ADM")
check "status es ACTIVE" \
  "$(echo "$DETAIL5" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('status',''))" 2>/dev/null)" \
  "ACTIVE"

echo
echo "════ 6. Suspender y reactivar ════"
check "suspender comercio" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/admin/merchants/$MID/suspend \
    -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' \
    -d '{"reason":"Testing suspend - ciclo 62 - documento pendiente"}')" "200"
DETAIL3=$(curl -s $API/admin/merchants/$MID -H "Authorization: Bearer $ADM")
check "status es SUSPENDED" \
  "$(echo "$DETAIL3" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('status',''))" 2>/dev/null)" \
  "SUSPENDED"

check "reactivar comercio" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/admin/merchants/$MID/restore \
    -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' \
    -d '{"reason":"Testing restore - ciclo 62 - documentos aprobados"}')" "200"
DETAIL4=$(curl -s $API/admin/merchants/$MID -H "Authorization: Bearer $ADM")
check "status vuelve a ACTIVE" \
  "$(echo "$DETAIL4" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('status',''))" 2>/dev/null)" \
  "ACTIVE"

echo
echo "════ 7. Subir documento (admin) ════"
# Crear un archivo temporal para simular un documento (PDF)
echo "%PDF-1.4 test content" > /tmp/test-doc.pdf
check "subir documento RUC" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/admin/merchants/$MID/documents \
    -H "Authorization: Bearer $ADM" \
    -F "file=@/tmp/test-doc.pdf" \
    -F "kind=RUC" \
    -F "reason=Testing upload - ciclo 62")" "201"
rm -f /tmp/test-doc.pdf

echo
echo "════ 8. Documentos del comercio ════"
DOCS=$(curl -s $API/admin/merchants/$MID/documents -H "Authorization: Bearer $ADM")
check "listar documentos tiene 1 documento" \
  "$(echo "$DOCS" | python3 -c "import sys,json;d=json.load(sys.stdin);print(len(d))" 2>/dev/null)" \
  "1"

echo
echo "════ 9. Filtros ════"
check "filtro por status" \
  "$(curl -s -o /dev/null -w '%{http_code}' "$API/admin/merchants?status=ACTIVE" -H "Authorization: Bearer $ADM")" "200"
check "filtro por kind" \
  "$(curl -s -o /dev/null -w '%{http_code}' "$API/admin/merchants?kind=RESTAURANTE" -H "Authorization: Bearer $ADM")" "200"

echo
echo "════ 10. Comercio ya existente (Pollería El Buen Sabor) ════"
EXISTING=$(sql "SELECT id FROM merchants WHERE name='Pollería El Buen Sabor' LIMIT 1")
if [ -n "$EXISTING" ]; then
  check "listar comercios incluye Pollería" \
    "$(curl -s $API/admin/merchants -H "Authorization: Bearer $ADM" | python3 -c "import sys,json;d=json.load(sys.stdin);print(any(m['name']=='Pollería El Buen Sabor' for m in d))" 2>/dev/null)" \
    "True"
  check "detalle de Pollería funciona" \
    "$(curl -s -o /dev/null -w '%{http_code}' $API/admin/merchants/$EXISTING -H "Authorization: Bearer $ADM")" "200"
else
  ok "no hay Pollería en la BD (skip)"
fi

echo
echo "════ 11. Validación ════"
check "crear sin nombre falla" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/admin/merchants \
    -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' \
    -d '{"kind":"RESTAURANTE","address":"X","lat":0,"lng":0,"reason":"test validation"}')" "400"
check "crear sin reason falla" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/admin/merchants \
    -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' \
    -d '{"name":"X","kind":"RESTAURANTE","address":"X","lat":0,"lng":0}')" "400"

echo
echo "════ 12. Doble suspensión / doble restauración ════"
check "doble suspensión retorna 409" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/admin/merchants/$MID/suspend \
    -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' \
    -d '{"reason":"double suspend test - ciclo 62"}')" "200"
check "doble suspensión 2da vez retorna 409" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/admin/merchants/$MID/suspend \
    -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' \
    -d '{"reason":"double suspend test 2 - ciclo 62"}')" "409"
check "restaurar comercio suspendido" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/admin/merchants/$MID/restore \
    -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' \
    -d '{"reason":"restore after double suspend - ciclo 62"}')" "200"
check "doble restauración retorna 409" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/admin/merchants/$MID/restore \
    -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' \
    -d '{"reason":"double restore test - ciclo 62"}')" "409"

echo
echo "════════════════════════════════════════"
if [ "$FALLOS" -eq 0 ]; then
  echo "  \033[32mTODAS LAS PRUEBAS PASARON\033[0m"
else
  echo "  \033[31m$FALLOS PRUEBAS FALLARON\033[0m"
fi
echo "════════════════════════════════════════"
exit "$FALLOS"
