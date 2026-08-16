#!/usr/bin/env bash
# Borra todo lo que la verificación del ciclo 38 deja en la base.
# Sentencia a sentencia: psql agrupa varias en una transacción implícita y un
# fallo de FK al final revierte incluso lo que ya había borrado.
set -u
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
S() { psql "$DATABASE_URL" -tAc "$1" >/dev/null; }
U="SELECT id FROM users WHERE email LIKE '%@v38.test'"

S "DELETE FROM order_audit WHERE cancelled_by IN ($U)"
S "DELETE FROM order_audit WHERE order_id IN (SELECT id FROM orders WHERE client_id IN ($U))"
S "DELETE FROM order_audit WHERE order_id IN (SELECT pedido_id_original FROM fact_pedidos WHERE usuario_key IN (SELECT usuario_key FROM dim_usuarios WHERE usuario_id IN ($U)))"
S "DELETE FROM order_bids WHERE driver_id IN ($U)"
S "DELETE FROM order_bids WHERE order_id IN (SELECT id FROM orders WHERE client_id IN ($U))"
S "DELETE FROM deliveries WHERE driver_id IN ($U)"
S "DELETE FROM payments WHERE order_id IN (SELECT id FROM orders WHERE client_id IN ($U))"
S "DELETE FROM orders WHERE client_id IN ($U)"
S "DELETE FROM driver_gps_track WHERE driver_id IN ($U)"
S "DELETE FROM driver_gps_history WHERE driver_id IN ($U)"
S "DELETE FROM push_tokens WHERE user_id IN ($U)"
S "DELETE FROM fact_pedidos WHERE usuario_key IN (SELECT usuario_key FROM dim_usuarios WHERE usuario_id IN ($U))"
S "DELETE FROM dim_usuarios WHERE usuario_id IN ($U)"
S "DELETE FROM users WHERE email LIKE '%@v38.test'"

psql "$DATABASE_URL" -tAc "SELECT 'usuarios de prueba: ' || count(*) FROM users WHERE email LIKE '%@v38.test'"
