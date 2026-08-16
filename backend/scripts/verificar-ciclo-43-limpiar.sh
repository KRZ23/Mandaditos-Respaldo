#!/usr/bin/env bash
# ============================================================
# Borra lo que dejó la verificación del ciclo 43
# ============================================================
# La parte de la base va en BEGIN/ROLLBACK y no deja nada; lo que sobrevive es
# la cuenta que necesita la parte de HTTP, porque para pedir un token hay que
# registrarse de verdad.
#
# Uso: bash scripts/verificar-ciclo-43-limpiar.sh
set -u
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
sql() { psql "$DATABASE_URL" -tAq -c "$1"; }

ANTES=$(sql "SELECT count(*) FROM users WHERE email LIKE '%@v43.test'")

# El orden importa: `order_audit` y `sanction_log` referencian al usuario.
sql "DELETE FROM order_audit  WHERE driver_id IN (SELECT id FROM users WHERE email LIKE '%@v43.test')" > /dev/null
sql "DELETE FROM order_audit  WHERE client_id IN (SELECT id FROM users WHERE email LIKE '%@v43.test')" > /dev/null
sql "DELETE FROM sanction_log WHERE user_id   IN (SELECT id FROM users WHERE email LIKE '%@v43.test')" > /dev/null
sql "DELETE FROM push_tokens  WHERE user_id   IN (SELECT id FROM users WHERE email LIKE '%@v43.test')" > /dev/null
sql "DELETE FROM users WHERE email LIKE '%@v43.test'" > /dev/null

DESPUES=$(sql "SELECT count(*) FROM users WHERE email LIKE '%@v43.test'")
echo "Cuentas de prueba: $ANTES → $DESPUES"
[ "$DESPUES" = "0" ] && printf '\033[32mLIMPIO\033[0m\n' || printf '\033[31mQUEDÓ ALGO\033[0m\n'
