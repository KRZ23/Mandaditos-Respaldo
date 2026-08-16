#!/usr/bin/env bash
# Borra todo lo que la verificación del ciclo 39 deja en la base y en disco.
# Sentencia a sentencia: psql agrupa varias en una transacción implícita y un
# fallo de FK al final revierte incluso lo que ya había borrado.
set -u
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
S() { psql "$DATABASE_URL" -tAc "$1" >/dev/null; }
U="SELECT id FROM users WHERE email LIKE '%@v39.test'"

# Los archivos primero: después de borrar las filas ya no se sabe cuáles eran.
psql "$DATABASE_URL" -tAc "SELECT file_name FROM driver_documents WHERE driver_id IN ($U)" \
  | while read -r f; do [ -n "$f" ] && rm -f "uploads/$f"; done

S "DELETE FROM admin_audit WHERE admin_id IN ($U) OR target_id IN ($U)"
S "DELETE FROM driver_documents WHERE driver_id IN ($U)"
S "DELETE FROM order_audit WHERE cancelled_by IN ($U) OR driver_id IN ($U) OR client_id IN ($U)"
S "DELETE FROM order_bids WHERE driver_id IN ($U)"
S "DELETE FROM deliveries WHERE driver_id IN ($U)"
S "DELETE FROM payments WHERE order_id IN (SELECT id FROM orders WHERE client_id IN ($U))"
S "DELETE FROM orders WHERE client_id IN ($U)"
S "DELETE FROM driver_gps_track WHERE driver_id IN ($U)"
S "DELETE FROM driver_gps_history WHERE driver_id IN ($U)"
S "DELETE FROM push_tokens WHERE user_id IN ($U)"
S "DELETE FROM fact_pedidos WHERE usuario_key IN (SELECT usuario_key FROM dim_usuarios WHERE usuario_id IN ($U))"
S "DELETE FROM dim_usuarios WHERE usuario_id IN ($U)"
S "DELETE FROM users WHERE email LIKE '%@v39.test'"

psql "$DATABASE_URL" -tAc "SELECT 'usuarios de prueba: ' || count(*) FROM users WHERE email LIKE '%@v39.test'"
