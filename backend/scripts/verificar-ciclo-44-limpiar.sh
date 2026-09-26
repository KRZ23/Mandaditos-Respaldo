#!/usr/bin/env bash
# ============================================================
# Borra lo que pudo dejar la verificación del ciclo 44
# ============================================================
# El script principal se limpia solo cuando termina; este es el salvavidas para
# una corrida interrumpida a mitad:
#
#   · la cuenta drv@v44.test y sus filas (gps, push),
#   · los pedidos MERCHANT del comercio demo creados en las últimas 48 h
#     (las tablas de cocina caen con él; los audits son historia y se quedan),
#   · el horario y la apertura del comercio demo, por si murió tras forzarlos.
#
# Uso: bash scripts/verificar-ciclo-44-limpiar.sh
set -u
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
sql() { psql "$DATABASE_URL" -tAq -c "$1"; }
M='44000000-0000-4000-8000-000000000001'

echo "── Cuentas de prueba ──"
ANTES=$(sql "SELECT count(*) FROM users WHERE email LIKE '%@v44.test'")
sql "DELETE FROM driver_gps_track  WHERE driver_id IN (SELECT id FROM users WHERE email LIKE '%@v44.test')" > /dev/null
sql "DELETE FROM driver_gps_history WHERE driver_id IN (SELECT id FROM users WHERE email LIKE '%@v44.test')" > /dev/null
sql "DELETE FROM order_audit       WHERE driver_id IN (SELECT id FROM users WHERE email LIKE '%@v44.test')" > /dev/null
sql "DELETE FROM push_tokens       WHERE user_id   IN (SELECT id FROM users WHERE email LIKE '%@v44.test')" > /dev/null
sql "DELETE FROM users WHERE email LIKE '%@v44.test'" > /dev/null
DESPUES=$(sql "SELECT count(*) FROM users WHERE email LIKE '%@v44.test'")
echo "  $ANTES → $DESPUES"

echo "── Pedidos de cocina del demo en 48 h ──"
CLI=$(sql "SELECT id FROM users WHERE email='cliente@mandaditos.pe'")
ORS=$(sql "SELECT id FROM orders WHERE order_kind='MERCHANT' AND client_id='$CLI' AND created_at >= now() - INTERVAL '2 days'")
if [ -z "$ORS" ]; then
  echo "  (no hay ninguno)"
else
  for O in $ORS; do
    sql "DELETE FROM merchant_incidents   WHERE order_id='$O'" > /dev/null
    sql "DELETE FROM merchant_order_items WHERE order_id='$O'" > /dev/null
    sql "DELETE FROM merchant_orders      WHERE order_id='$O'" > /dev/null
    sql "DELETE FROM orders               WHERE id='$O'" > /dev/null
  done
  echo "  borrados: $(echo "$ORS" | wc -l)"
fi

echo "── Comercio demo vuelto a su horario ──"
sql "UPDATE merchants SET is_open=true WHERE id='$M'" > /dev/null
sql "UPDATE merchant_hours SET opens_at='08:00', closes_at='22:00'
     WHERE merchant_id='$M' AND opens_at='00:00' AND closes_at='23:59'" > /dev/null
echo "  is_open=true, franja 08:00–22:00 (si estaba forzada)"

printf '\033[32mLIMPIO\033[0m\n'