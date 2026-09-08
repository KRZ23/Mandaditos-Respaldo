#!/usr/bin/env bash
# ============================================================
# Limpieza después de la verificación del ciclo 60
# ============================================================
# Borra los usuarios de prueba y sus suscripciones de turno.
#
# Uso: bash scripts/verificar-ciclo-60-limpiar.sh
set -u
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a

sql() { psql "$DATABASE_URL" -tAc "$1"; }

echo "Limpiando datos de prueba del ciclo 60..."

# Suscripciones de turno de los usuarios de prueba
sql "DELETE FROM driver_shift_subscriptions
      WHERE driver_id IN (SELECT id FROM users WHERE email LIKE '%@v60.test')" > /dev/null

# GPS track de los usuarios de prueba
sql "DELETE FROM driver_gps_track
      WHERE driver_id IN (SELECT id FROM users WHERE email LIKE '%@v60.test')" > /dev/null

# Usuarios de prueba
sql "DELETE FROM users WHERE email LIKE '%@v60.test'" > /dev/null

echo "Listo. Todos los datos @v60.test fueron eliminados."
