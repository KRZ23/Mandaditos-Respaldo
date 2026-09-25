# Postgres de Railway + pg_cron.
#
# Base: la imagen OFICIAL de Railway (postgres-ssl), no una de terceros. Así se
# conserva todo lo que Railway espera de su Postgres —SSL, el wrapper de
# arranque, el panel de datos, backups— y lo único que cambia es un paquete.
#
# Versión mayor FIJA. Supabase corre 17.6: un pg_dump se restaura en la misma
# mayor o en una más nueva, nunca en una vieja. Y nunca `:latest`: si la mayor
# cambia bajo los pies, Postgres no arranca sobre el volumen de datos viejo.
FROM ghcr.io/railwayapp-templates/postgres-ssl:17

# La imagen base ya trae configurado el repositorio de PGDG (apt.postgresql.org),
# que es de donde sale el paquete. Misma mayor que el servidor, siempre.
RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql-17-cron \
 && rm -rf /var/lib/apt/lists/*

# Solo corre la primera vez, con el volumen vacío. Ver el script.
COPY 10-pg-cron.sh /docker-entrypoint-initdb.d/
