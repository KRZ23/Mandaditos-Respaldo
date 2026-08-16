#!/usr/bin/env bash
# ============================================================
# Verificación end-to-end del ciclo 39 (panel de administración)
# ============================================================
# Comprueba las cuatro cosas que el panel promete: que solo entra un admin, que
# suspender corta de verdad, que toda acción deja rastro, y que sin papeles en
# regla no se reparte.
#
# Uso:
#   1. Arranca el backend    → npm run dev
#   2. Corre la verificación → bash scripts/verificar-ciclo-39.sh
#   3. Borra lo que dejó     → bash scripts/verificar-ciclo-39-limpiar.sh
#
# Todo lo que crea vive bajo @v39.test. El admin se inserta directo en la base
# porque el registro público NO permite crear PLATFORM_ADMIN — y eso está bien.
#
# Ojo con `authLimiter`: 10 intentos por IP cada 15 minutos. Este script hace
# varios registros; repetirlo sin reiniciar el backend devuelve 401 en todo. No
# es un fallo del ciclo, es el límite haciendo su trabajo.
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
    -d "{\"email\":\"$1\",\"password\":\"Verif39!\",\"firstName\":\"V\",\"lastName\":\"39\",\"phone\":\"$3\",\"role\":\"$2\"}")
  tok=$(echo "$out" | jget token)
  [ -z "$tok" ] && tok=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
    -d "{\"email\":\"$1\",\"password\":\"Verif39!\"}" | jget token)
  echo "$tok"
}

echo "════ Preparando ════"
HASH=$(node -e "console.log(require('bcryptjs').hashSync('Verif39!', 12))")
sql "INSERT INTO users (email, password_hash, first_name, last_name, phone, role)
     VALUES ('admin@v39.test', '$HASH', 'Admin', 'V39', '985000001', 'PLATFORM_ADMIN')
     ON CONFLICT (email) DO NOTHING" > /dev/null
ADM=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@v39.test","password":"Verif39!"}' | jget token)
CLI=$(reg cliente@v39.test CLIENT 985000002)
DRV=$(reg driver@v39.test DRIVER 985000003)
[ -z "$ADM" ] && { echo "no hay servidor o el admin no pudo entrar"; exit 1; }
DID=$(sql "SELECT id FROM users WHERE email='driver@v39.test'")

echo
echo "════ 1. Solo entra un admin ════"
for r in resumen-diario demanda-perdida ofertas categorias destinatarios; do
  C=$(curl -s -o /dev/null -w '%{http_code}' $API/admin/reports/$r -H "Authorization: Bearer $ADM")
  [ "$C" = "200" ] || bad "reporte $r (HTTP $C)"
done
ok "las rutas de reportes responden al admin"
check "un cliente recibe 403 en los reportes" \
  "$(curl -s -o /dev/null -w '%{http_code}' $API/admin/reports/demanda-perdida -H "Authorization: Bearer $CLI")" "403"
check "un cliente recibe 403 en las acciones" \
  "$(curl -s -o /dev/null -w '%{http_code}' $API/admin/users -H "Authorization: Bearer $CLI")" "403"
check "sin sesión recibe 401" \
  "$(curl -s -o /dev/null -w '%{http_code}' $API/admin/users)" "401"

echo
echo "════ 2. Toda acción exige motivo ════"
check "motivo de un carácter rechazado" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/admin/users/$DID/suspend \
     -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' -d '{"reason":"x"}')" "400"
check "sin motivo rechazado" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/admin/users/$DID/suspend \
     -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' -d '{}')" "400"

echo
echo "════ 3. Suspender corta de verdad ════"
curl -s -o /dev/null -X POST $API/gps/online -H "Authorization: Bearer $DRV" \
  -H 'Content-Type: application/json' -d '{"isOnline":true,"latitude":-5.089,"longitude":-81.114}'
check "antes de suspender, entra" \
  "$(curl -s -o /dev/null -w '%{http_code}' $API/orders/available -H "Authorization: Bearer $DRV")" "200"

curl -s -o /dev/null -X POST $API/admin/users/$DID/suspend -H "Authorization: Bearer $ADM" \
  -H 'Content-Type: application/json' -d '{"reason":"Verificacion automatica del ciclo 39"}'
check "su token deja de servir" \
  "$(curl -s -o /dev/null -w '%{http_code}' $API/orders/available -H "Authorization: Bearer $DRV")" "401"
check "y tampoco puede volver a iniciar sesión" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/auth/login -H 'Content-Type: application/json' \
     -d '{"email":"driver@v39.test","password":"Verif39!"}')" "403"
check "quedó registrado quién y por qué" \
  "$(sql "SELECT count(*) FROM admin_audit WHERE action='USER_SUSPENDED' AND target_id='$DID' AND reason IS NOT NULL")" "1"

ADMID=$(sql "SELECT id FROM users WHERE email='admin@v39.test'")
check "un admin no puede suspenderse a sí mismo" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/admin/users/$ADMID/suspend \
     -H "Authorization: Bearer $ADM" -H 'Content-Type: application/json' -d '{"reason":"probando la guarda de autosuspension"}')" "409"

curl -s -o /dev/null -X POST $API/admin/users/$DID/restore -H "Authorization: Bearer $ADM" \
  -H 'Content-Type: application/json' -d '{"reason":"Fin de la verificacion automatica"}'
check "restaurar lo devuelve a ACTIVE" "$(sql "SELECT account_status FROM users WHERE id='$DID'")" "ACTIVE"
check "restaurar también queda registrado" \
  "$(sql "SELECT count(*) FROM admin_audit WHERE action='USER_RESTORED' AND target_id='$DID'")" "1"

echo
echo "════ 4. Sin papeles no se reparte ════"
DRV=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"driver@v39.test","password":"Verif39!"}' | jget token)
echo "prueba" > /tmp/v39doc.jpg
check "SOAT sin fecha de vencimiento rechazado" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/documents -H "Authorization: Bearer $DRV" \
     -F "kind=SOAT" -F "file=@/tmp/v39doc.jpg;type=image/jpeg")" "400"
check "SOAT ya vencido rechazado" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/documents -H "Authorization: Bearer $DRV" \
     -F "kind=SOAT" -F "expiresAt=2020-01-01" -F "file=@/tmp/v39doc.jpg;type=image/jpeg")" "400"

for k in DNI TARJETA_PROPIEDAD; do
  curl -s -o /dev/null -X POST $API/documents -H "Authorization: Bearer $DRV" \
    -F "kind=$k" -F "file=@/tmp/v39doc.jpg;type=image/jpeg"
done
curl -s -o /dev/null -X POST $API/documents -H "Authorization: Bearer $DRV" \
  -F "kind=LICENCIA" -F "expiresAt=2028-06-30" -F "file=@/tmp/v39doc.jpg;type=image/jpeg"
DOC=$(curl -s -X POST $API/documents -H "Authorization: Bearer $DRV" \
  -F "kind=SOAT" -F "expiresAt=2027-12-31" -F "file=@/tmp/v39doc.jpg;type=image/jpeg" | jget id)

OTRO=$(reg otro@v39.test DRIVER 985000004)
check "otro repartidor no ve el documento ajeno" \
  "$(curl -s -o /dev/null -w '%{http_code}' $API/documents/$DOC/file -H "Authorization: Bearer $OTRO")" "403"
check "el admin sí lo ve" \
  "$(curl -s -o /dev/null -w '%{http_code}' $API/documents/$DOC/file -H "Authorization: Bearer $ADM")" "200"

sql "UPDATE users SET account_status='PENDING_REVIEW' WHERE id='$DID'" > /dev/null
check "en revisión no puede ponerse en línea" \
  "$(curl -s -X POST $API/gps/online -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' \
     -d '{"isOnline":true,"latitude":-5.089,"longitude":-81.114}' | jget code)" "pending_review"

echo "  aprobando los cuatro documentos..."
curl -s $API/admin/documents/pending -H "Authorization: Bearer $ADM" \
  | python3 -c "import sys,json;[print(x['id']) for x in json.load(sys.stdin) if x['driver_id']=='$DID']" \
  | while read id; do curl -s -o /dev/null -X POST $API/admin/documents/$id/approve -H "Authorization: Bearer $ADM"; done
check "con todo aprobado, la cuenta se activa sola" "$(sql "SELECT account_status FROM users WHERE id='$DID'")" "ACTIVE"

# El vencimiento no se puede provocar por API: se adelanta la fecha a mano y se
# espera al barrido, que corre al arrancar y luego cada hora.
sql "UPDATE driver_documents SET expires_at = current_date - 1 WHERE driver_id='$DID' AND kind='SOAT'" > /dev/null
curl -s -o /dev/null -X POST $API/gps/online -H "Authorization: Bearer $DRV" \
  -H 'Content-Type: application/json' -d '{"isOnline":true,"latitude":-5.089,"longitude":-81.114}'
echo
echo "  Falta una comprobación que necesita reiniciar el backend:"
echo "    1. reinicia el servidor (el barrido corre al arrancar)"
echo "    2. comprueba que quedó fuera:"
echo "       psql \"\$DATABASE_URL\" -tAc \"SELECT u.account_status, g.is_online"
echo "         FROM users u LEFT JOIN driver_gps_track g ON g.driver_id=u.id"
echo "         WHERE u.email='driver@v39.test'\""
echo "       Debe decir PENDING_REVIEW y is_online = false."

rm -f /tmp/v39doc.jpg
echo
echo "════════════════════════════"
[ "$FALLOS" = "0" ] && printf '\033[32mTODO OK\033[0m\n' || printf '\033[31m%s FALLO(S)\033[0m\n' "$FALLOS"
exit $FALLOS
