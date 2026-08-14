#!/usr/bin/env bash
# ============================================================
# Verificación de las sanciones con plazo (ciclo 43)
# ============================================================
# Comprueba las tres cosas que el ciclo promete:
#
#   · Que el repartidor que abandona paga un cooldown escalonado, y que
#     desaparecer (DRIVER_INACTIVO) cuesta el doble que avisar (DRIVER_PERCANCE).
#   · Que una suspensión con plazo se levanta sola, y que una vencida no
#     bloquea aunque el barrido no haya pasado todavía.
#   · Que el registro dejó de compartir contador con el login.
#
# Lo que toca la base lo hace dentro de BEGIN/ROLLBACK: al terminar, la fila de
# `users` que se inventa no existe. Lo que necesita servidor usa cuentas bajo
# @v43.test y las borra `verificar-ciclo-43-limpiar.sh`.
#
# Uso:
#   1. Arranca el backend    → npm run dev
#   2. Corre la verificación → bash scripts/verificar-ciclo-43.sh
#   3. Borra lo que dejó     → bash scripts/verificar-ciclo-43-limpiar.sh
#
# Ojo con `registerLimiter`: 5 registros por hora y por IP desde este mismo
# ciclo. Esto hace dos. Correrlo tres veces seguidas agota la ventana y los
# registros empiezan a volver 429 — no es un fallo del ciclo.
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

echo "════ 1. Los escalones, sin tocar la base ════"
node -e '
const { cooldownAbandonoMinutos } = require("./dist/config/sanctions.js")
const casos = [[0,0],[1,0],[2,15],[3,60],[4,240],[9,240]]
let malos = 0
for (const [peso, esperado] of casos) {
  const real = cooldownAbandonoMinutos(peso)
  if (real !== esperado) { console.log(`FALLA peso ${peso}: esperaba ${esperado}, obtuvo ${real}`); malos++ }
}
process.exit(malos)
' 2>/dev/null && ok "los escalones dan [0,0,15,60,240,240]" \
  || bad "los escalones no cuadran (¿compilaste? npm run build)"

echo
echo "════ 2. El conteo con peso, contra datos reales ════"
# Todo dentro de una transacción que se deshace: se fabrica un repartidor, se le
# cuelgan abandonos en `order_audit` y se comprueba qué peso sale.
PESOS=$(psql "$DATABASE_URL" -tAq <<'SQL'
BEGIN;
INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role)
VALUES ('00000000-0000-0000-0000-0000000043a1', 'peso@v43.test', 'x', 'P', 'V43', '999000431', 'DRIVER');

-- Uno declarado: pesa 1.
INSERT INTO order_audit (order_id, client_id, driver_id, action, reason_code, snapshot, created_at)
SELECT '00000000-0000-0000-0000-0000000043b1', '00000000-0000-0000-0000-0000000043a1',
       '00000000-0000-0000-0000-0000000043a1', 'DELIVERY_RELEASED', 'DRIVER_PERCANCE', '{}'::jsonb,
       (now() AT TIME ZONE 'UTC') - INTERVAL '1 hour';
SELECT COALESCE(peso, 0) FROM (SELECT 1) z
  LEFT JOIN v_abandonos_por_repartidor ON driver_id = '00000000-0000-0000-0000-0000000043a1';

-- Uno por desaparecer: pesa 2, así que el total sube a 3.
INSERT INTO order_audit (order_id, client_id, driver_id, action, reason_code, snapshot, created_at)
SELECT '00000000-0000-0000-0000-0000000043b2', '00000000-0000-0000-0000-0000000043a1',
       '00000000-0000-0000-0000-0000000043a1', 'DELIVERY_RELEASED', 'DRIVER_INACTIVO', '{}'::jsonb,
       (now() AT TIME ZONE 'UTC') - INTERVAL '30 minutes';
SELECT COALESCE(peso, 0) FROM (SELECT 1) z
  LEFT JOIN v_abandonos_por_repartidor ON driver_id = '00000000-0000-0000-0000-0000000043a1';

-- Uno de hace 30 horas: fuera de la ventana, no cuenta. El total sigue en 3.
INSERT INTO order_audit (order_id, client_id, driver_id, action, reason_code, snapshot, created_at)
SELECT '00000000-0000-0000-0000-0000000043b3', '00000000-0000-0000-0000-0000000043a1',
       '00000000-0000-0000-0000-0000000043a1', 'DELIVERY_RELEASED', 'DRIVER_PERCANCE', '{}'::jsonb,
       (now() AT TIME ZONE 'UTC') - INTERVAL '30 hours';
SELECT COALESCE(peso, 0) FROM (SELECT 1) z
  LEFT JOIN v_abandonos_por_repartidor ON driver_id = '00000000-0000-0000-0000-0000000043a1';

-- Uno que le quitó el admin: no cuenta contra él. Sigue en 3.
INSERT INTO order_audit (order_id, client_id, driver_id, action, reason_code, snapshot, created_at)
SELECT '00000000-0000-0000-0000-0000000043b4', '00000000-0000-0000-0000-0000000043a1',
       '00000000-0000-0000-0000-0000000043a1', 'DELIVERY_RELEASED', 'ADMIN', '{}'::jsonb,
       (now() AT TIME ZONE 'UTC') - INTERVAL '10 minutes';
SELECT COALESCE(peso, 0) FROM (SELECT 1) z
  LEFT JOIN v_abandonos_por_repartidor ON driver_id = '00000000-0000-0000-0000-0000000043a1';
ROLLBACK;
SQL
)
check "un abandono declarado pesa 1"        "$(echo "$PESOS" | sed -n 1p)" "1"
check "desaparecer pesa 2 (total 3)"        "$(echo "$PESOS" | sed -n 2p)" "3"
check "fuera de 24 h no cuenta"             "$(echo "$PESOS" | sed -n 3p)" "3"
check "lo que quitó el admin no cuenta"     "$(echo "$PESOS" | sed -n 4p)" "3"

echo
echo "════ 3. La base impide estados incoherentes ════"
INCOHERENTE=$(psql "$DATABASE_URL" -tAq 2>&1 <<'SQL'
BEGIN;
INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role, account_status, suspended_until)
VALUES ('00000000-0000-0000-0000-0000000043c1', 'inc@v43.test', 'x', 'I', 'V43', '999000432', 'CLIENT',
        'ACTIVE', now() + INTERVAL '1 day');
ROLLBACK;
SQL
)
echo "$INCOHERENTE" | grep -q "users_suspension_coherente" \
  && ok "una cuenta activa no puede llevar fecha de fin" \
  || bad "el CHECK de coherencia no saltó"

echo
echo "════ 4. La suspensión vencida se levanta sola ════"
VENCIDA=$(psql "$DATABASE_URL" -tAq <<'SQL'
BEGIN;
INSERT INTO users (id, email, password_hash, first_name, last_name, phone, role,
                   account_status, suspended_at, suspended_until, suspended_reason)
VALUES ('00000000-0000-0000-0000-0000000043d1', 'venc@v43.test', 'x', 'V', 'V43', '999000433', 'DRIVER',
        'SUSPENDED', now() - INTERVAL '2 days', now() - INTERVAL '1 hour', 'prueba del ciclo 43'),
       ('00000000-0000-0000-0000-0000000043d2', 'viva@v43.test', 'x', 'W', 'V43', '999000434', 'DRIVER',
        'SUSPENDED', now(), now() + INTERVAL '20 hours', 'prueba del ciclo 43'),
       ('00000000-0000-0000-0000-0000000043d3', 'perm@v43.test', 'x', 'X', 'V43', '999000435', 'DRIVER',
        'SUSPENDED', now(), NULL, 'prueba del ciclo 43');

-- Lo mismo que hace `restaurarSuspensionesVencidas`.
UPDATE users SET account_status = 'ACTIVE', suspended_until = NULL,
                 suspended_reason = NULL, suspended_at = NULL, suspended_by = NULL
 WHERE account_status = 'SUSPENDED' AND suspended_until IS NOT NULL AND suspended_until <= now();

SELECT account_status FROM users WHERE id = '00000000-0000-0000-0000-0000000043d1';
SELECT account_status FROM users WHERE id = '00000000-0000-0000-0000-0000000043d2';
SELECT account_status FROM users WHERE id = '00000000-0000-0000-0000-0000000043d3';
ROLLBACK;
SQL
)
check "la cumplida vuelve a ACTIVE"          "$(echo "$VENCIDA" | sed -n 1p)" "ACTIVE"
check "la que sigue corriendo no se toca"    "$(echo "$VENCIDA" | sed -n 2p)" "SUSPENDED"
check "la indefinida no se levanta sola"     "$(echo "$VENCIDA" | sed -n 3p)" "SUSPENDED"

echo
echo "════ 5. La base quedó como estaba ════"
# Solo lo que se creó dentro de las transacciones deshechas. `drv@v43.test` NO
# entra acá: es la cuenta que usa la parte de HTTP, existe a propósito hasta que
# corra el script de limpieza.
check "no quedó nada de las transacciones deshechas" \
  "$(sql "SELECT count(*) FROM users WHERE email IN ('peso@v43.test','inc@v43.test','venc@v43.test','viva@v43.test','perm@v43.test')")" "0"
check "no quedó ninguna auditoría de prueba" \
  "$(sql "SELECT count(*) FROM order_audit WHERE driver_id = '00000000-0000-0000-0000-0000000043a1'")" "0"

echo
echo "════ 6. Contra el servidor ════"
if ! curl -s -o /dev/null --max-time 3 $API/health; then
  echo "  (backend apagado: se saltan las comprobaciones de HTTP)"
else
  # La corrida anterior deja esta cuenta suspendida a propósito —es lo que se
  # comprueba—, y una cuenta suspendida no puede iniciar sesión. Sin este
  # reseteo, el script solo funciona la primera vez.
  sql "UPDATE users SET account_status='ACTIVE', suspended_until=NULL, suspended_at=NULL,
         suspended_reason=NULL, suspended_by=NULL WHERE email='drv@v43.test'" > /dev/null
  sql "DELETE FROM order_audit WHERE driver_id IN (SELECT id FROM users WHERE email='drv@v43.test')" > /dev/null
  sql "DELETE FROM sanction_log WHERE user_id IN (SELECT id FROM users WHERE email='drv@v43.test')" > /dev/null

  DRV=$(curl -s -X POST $API/auth/register -H 'Content-Type: application/json' \
    -d '{"email":"drv@v43.test","password":"Sanciones43!","firstName":"D","lastName":"43","phone":"982000431","role":"DRIVER"}' | jget token)
  [ -z "$DRV" ] && DRV=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
    -d '{"email":"drv@v43.test","password":"Sanciones43!"}' | jget token)

  if [ -z "$DRV" ]; then
    bad "no se pudo obtener token (¿registerLimiter agotado?)"
  else
    DRV_ID=$(sql "SELECT id FROM users WHERE email = 'drv@v43.test'")

    # Se le cuelgan dos abandonos reales para empujarlo al escalón de 15 min.
    sql "INSERT INTO order_audit (order_id, client_id, driver_id, action, reason_code, snapshot, created_at)
         VALUES (uuid_generate_v4(), '$DRV_ID', '$DRV_ID', 'DELIVERY_RELEASED', 'DRIVER_PERCANCE', '{}'::jsonb, (now() AT TIME ZONE 'UTC')),
                (uuid_generate_v4(), '$DRV_ID', '$DRV_ID', 'DELIVERY_RELEASED', 'DRIVER_PERCANCE', '{}'::jsonb, (now() AT TIME ZONE 'UTC'))" > /dev/null

    RESP=$(curl -s -w '\n%{http_code}' -X POST $API/orders/00000000-0000-0000-0000-000000000000/bids \
      -H "Authorization: Bearer $DRV" -H 'Content-Type: application/json' -d '{"amount":10}')
    CODIGO=$(echo "$RESP" | tail -1)
    CUERPO=$(echo "$RESP" | head -n -1)

    check "ofertar con dos abandonos devuelve 429" "$CODIGO" "429"
    check "y con el código del ciclo 43" "$(echo "$CUERPO" | jget code)" "abandon_cooldown"
    ESPERA=$(echo "$CUERPO" | jget retryAfterMinutes)
    [ "$ESPERA" -ge 1 ] 2>/dev/null && [ "$ESPERA" -le 15 ] \
      && ok "dice cuántos minutos faltan ($ESPERA)" \
      || bad "retryAfterMinutes fuera de rango: '$ESPERA'"

    check "el rechazo quedó registrado" \
      "$(sql "SELECT count(*) FROM sanction_log WHERE user_id = '$DRV_ID' AND kind = 'ABANDON_COOLDOWN'")" "1"

    # Suspensión vencida: la sesión tiene que seguir sirviendo.
    sql "UPDATE users SET account_status='SUSPENDED', suspended_at=now(),
           suspended_until = now() - INTERVAL '1 minute', suspended_reason='prueba 43'
         WHERE id = '$DRV_ID'" > /dev/null
    CODIGO=$(curl -s -o /dev/null -w '%{http_code}' $API/orders/custody -H "Authorization: Bearer $DRV")
    check "una suspensión ya cumplida no bloquea" "$CODIGO" "200"

    # Suspensión viva: 403 con su código, no 401 (que haría a la app renovar en bucle).
    sql "UPDATE users SET suspended_until = now() + INTERVAL '2 hours' WHERE id = '$DRV_ID'" > /dev/null
    RESP=$(curl -s -w '\n%{http_code}' $API/orders/custody -H "Authorization: Bearer $DRV")
    check "una suspensión viva devuelve 403" "$(echo "$RESP" | tail -1)" "403"
    check "con code account_suspended" "$(echo "$RESP" | head -n -1 | jget code)" "account_suspended"
    echo "$RESP" | head -n -1 | grep -q '"suspendedUntil":"' \
      && ok "y dice hasta cuándo" || bad "no manda suspendedUntil"

    # El login del suspendido no entrega token, pero sí después de comprobar la
    # contraseña: con la contraseña mal tiene que dar 401 y no 403, o sería un
    # oráculo de qué cuentas están suspendidas.
    CODIGO=$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/auth/login \
      -H 'Content-Type: application/json' -d '{"email":"drv@v43.test","password":"loQueSea1!"}')
    check "contraseña mala en cuenta suspendida da 401" "$CODIGO" "401"
  fi
fi

echo
echo "════ 7. Los límites de tasa ════"
check "el registro tiene su propio limitador" \
  "$(grep -c 'registerLimiter' ../backend/src/routes/auth.ts 2>/dev/null || grep -c 'registerLimiter' src/routes/auth.ts)" "2"
grep -q 'writeLimiter(req, res, next)' src/index.ts \
  && ok "writeLimiter está montado" || bad "writeLimiter sigue sin montarse"

echo
[ $FALLOS -eq 0 ] && printf '\033[32mCICLO 43 OK\033[0m\n' || printf '\033[31m%s FALLO(S)\033[0m\n' "$FALLOS"
exit $FALLOS
