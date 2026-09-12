#!/usr/bin/env bash
# ============================================================
# Limpieza de datos de prueba del ciclo 62 (admin de comercios)
# ============================================================
# Uso: bash scripts/verificar-ciclo-62-limpiar.sh
set -u
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a

sql() { psql "$DATABASE_URL" -tAc "$1"; }

echo "Limpiando datos de prueba del ciclo 62..."

# 1. Auditoría primero (referencia users)
DELETED=$(sql "DELETE FROM admin_audit WHERE admin_id IN (SELECT id FROM users WHERE email LIKE '%@v62.test') RETURNING id")
if [ -n "$DELETED" ]; then
  echo "  Auditoría borrada: $(echo "$DELETED" | wc -l)"
else
  echo "  No hay auditoría de prueba"
fi

# 2. Documentos (FK a merchants)
DELETED=$(sql "DELETE FROM merchant_documents WHERE merchant_id IN (SELECT id FROM merchants WHERE name LIKE '%@v62%' OR name LIKE '%@v62.test%') RETURNING id")
if [ -n "$DELETED" ]; then
  echo "  Documentos borrados: $(echo "$DELETED" | wc -l)"
fi

# 3. Merchant users (FK a merchants)
DELETED=$(sql "DELETE FROM merchant_users WHERE merchant_id IN (SELECT id FROM merchants WHERE name LIKE '%@v62%' OR name LIKE '%@v62.test%') RETURNING merchant_id")
if [ -n "$DELETED" ]; then
  echo "  Merchant users borrados: $(echo "$DELETED" | wc -l)"
fi

# 4. Comercios de prueba
DELETED=$(sql "DELETE FROM merchants WHERE name LIKE '%@v62%' OR name LIKE '%@v62.test%' RETURNING id")
if [ -n "$DELETED" ]; then
  echo "  Comercios borrados: $(echo "$DELETED" | wc -l)"
else
  echo "  No hay comercios de prueba"
fi

# 5. Usuarios de prueba (después de auditoría)
DELETED=$(sql "DELETE FROM users WHERE email LIKE '%@v62.test' RETURNING id")
if [ -n "$DELETED" ]; then
  echo "  Usuarios borrados: $(echo "$DELETED" | wc -l)"
else
  echo "  No hay usuarios de prueba"
fi

echo "Limpieza completada."
