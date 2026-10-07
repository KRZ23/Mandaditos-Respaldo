#!/usr/bin/env bash
# ============================================================
# MANDADITOS SAC - Backend de pruebas para k6
# ============================================================
# El mismo build que corre Railway (`npm run build` + `node dist/index.js`),
# en el puerto 3100 y contra la base aislada `mandaditos_k6`.
#
# Las variables puestas acá ganan a las de backend/.env: dotenv no pisa lo que
# ya está en el entorno. Así el `.env` del dueño no se toca y ninguna prueba
# llega a otra base que no sea la de k6.
#
# TRUST_PROXY=1: cada usuario virtual de k6 manda su propia IP en
# X-Forwarded-For, como en producción cada teléfono llega con la suya (allá el
# proxy de Railway la escribe y TRUST_PROXY=2). Sin esto, los 200 usuarios
# virtuales saldrían de 127.0.0.1 y compartirían UN contador de los límites.
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env.docker; set +a

export DATABASE_URL="${DATABASE_URL%/*}/${K6_DB:-mandaditos_k6}"
export PORT="${K6_PORT:-3100}"
export JWT_SECRET="$(node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))")"
export TRUST_PROXY=1
export NODE_ENV=production
export TZ=America/Lima
export RESEND_API_KEY=""
export DRIVER_REQUIRES_REVIEW=false
export GEOFENCE_ENABLED=false
# Sin la ventana de gracia de 30 s: los casos funcionales (07) crean un mandado
# y el repartidor tiene que verlo en la bolsa enseguida.
export PUBLISH_DELAY_SECONDS=0

npm run build --silent
exec node dist/index.js
