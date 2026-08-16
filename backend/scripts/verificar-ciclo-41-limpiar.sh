#!/usr/bin/env bash
# Borra lo que la verificación del ciclo 41 deja en la base y en disco.
set -u
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
S() { psql "$DATABASE_URL" -tAc "$1" >/dev/null; }
U="SELECT id FROM users WHERE email LIKE '%@v41.test'"

psql "$DATABASE_URL" -tAc "SELECT file_name FROM order_attachments WHERE sender_id IN ($U)" \
  | while read -r f; do [ -n "$f" ] && rm -f "uploads/$f"; done

S "DELETE FROM order_attachments WHERE sender_id IN ($U)"
S "DELETE FROM order_messages WHERE sender_id IN ($U) OR recipient_id IN ($U)"
S "DELETE FROM order_bids WHERE driver_id IN ($U)"
S "DELETE FROM deliveries WHERE driver_id IN ($U)"
S "DELETE FROM payments WHERE order_id IN (SELECT id FROM orders WHERE client_id IN ($U))"
S "DELETE FROM order_audit WHERE client_id IN ($U) OR driver_id IN ($U)"
S "DELETE FROM orders WHERE client_id IN ($U)"
S "DELETE FROM driver_gps_track WHERE driver_id IN ($U)"
S "DELETE FROM fact_pedidos WHERE usuario_key IN (SELECT usuario_key FROM dim_usuarios WHERE usuario_id IN ($U))"
S "DELETE FROM dim_usuarios WHERE usuario_id IN ($U)"
S "DELETE FROM users WHERE email LIKE '%@v41.test'"

psql "$DATABASE_URL" -tAc "SELECT 'usuarios de prueba: ' || count(*) FROM users WHERE email LIKE '%@v41.test'"
