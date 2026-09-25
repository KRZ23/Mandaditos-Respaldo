#!/bin/bash
# Habilita pg_cron en una base recién creada.
#
# Dos ajustes que pg_cron exige y que ninguna plantilla de Railway trae:
#
#   shared_preload_libraries  pg_cron tiene que cargarse al arrancar el
#                             servidor; sin esto CREATE EXTENSION falla.
#
#   cron.database_name        pg_cron vive en UNA base, y por defecto es
#                             "postgres". Railway crea la suya como "railway",
#                             así que sin esto CREATE EXTENSION falla con
#                             "can only create extension in database postgres".
#
# Con ALTER SYSTEM y no escribiendo postgresql.conf: queda en
# postgresql.auto.conf, dentro del volumen, y no depende de cómo el wrapper de
# Railway arme su configuración. Toma efecto cuando el entrypoint reinicia el
# servidor al terminar la inicialización.
#
# Ojo: los scripts de /docker-entrypoint-initdb.d/ corren UNA sola vez, con el
# volumen vacío. Sobre un volumen ya inicializado hay que correr estas dos
# sentencias a mano y reiniciar.
set -euo pipefail

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<SQL
ALTER SYSTEM SET shared_preload_libraries = 'pg_cron';
ALTER SYSTEM SET cron.database_name = '${POSTGRES_DB}';
-- Explícito aunque sea el valor por defecto de pg_cron (GMT): los horarios de
-- los jobs se copian tal cual desde Supabase, que también corre en GMT.
-- '30 3 * * *' = 03:30 UTC = 22:30 en Lima.
ALTER SYSTEM SET cron.timezone = 'UTC';
SQL
