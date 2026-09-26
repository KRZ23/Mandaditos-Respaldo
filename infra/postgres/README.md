# Postgres con pg_cron para Railway

El Postgres oficial de Railway no trae extensiones, y la retención que promete `/privacidad` —GPS 30
días, chat 7— la ejecuta `pg_cron`. Esta imagen es la oficial (`postgres-ssl:17`) más un solo
paquete.

**Probada en local** (2026-09-25): arranca con la base `railway`, `CREATE EXTENSION pg_cron`
funciona, un job programado se ejecuta (`succeeded`), SSL activo, y la configuración sobrevive a un
reinicio. Postgres 17.11, pg_cron 1.6.

## Por qué no una plantilla del marketplace

Las que hay (`postgresql-with-pgcron`, `pgcron-railway`) son de terceros, sin verificar, con 0 a 4
despliegues, y usan imágenes con tag `:latest`. Si esa imagen salta de versión mayor, Postgres no
arranca sobre el volumen viejo. Para una base con pagos no vale la pena.

## Desplegar

1. En el proyecto de Railway: **+ New → GitHub Repo**, este repositorio.
2. En el servicio: **Settings → Source → Root Directory** = `infra/postgres`. Railway detecta el
   `Dockerfile`.
3. **Volumen** montado en `/var/lib/postgresql/data`. Sin volumen, cada deploy borra la base.
4. Variables:

   ```env
   POSTGRES_USER=postgres
   POSTGRES_PASSWORD=<generada, larga>
   POSTGRES_DB=railway
   PGDATA=/var/lib/postgresql/data/pgdata
   ```

5. En el servicio del backend:
   `DATABASE_URL=postgresql://postgres:${{Postgres.POSTGRES_PASSWORD}}@${{Postgres.RAILWAY_PRIVATE_DOMAIN}}:5432/railway`
6. Activar **Backups** en el volumen. Supabase los hacía solo; Railway no.

## Migrar los datos desde Supabase

```bash
# 1) Solo el esquema public: auth, storage y el resto son de Supabase. Con el pg_dump 17 de la
#    imagen (el 18 del sistema genera un dump que un servidor 17 no lee); --entrypoint evita el
#    arranque propio de la imagen.
docker run --rm --network host --entrypoint bash -e SRC="$SUPABASE_URL" -v "$PWD":/w \
  mandaditos-postgres-cron:17 \
  -c 'pg_dump "$SRC" --schema=public --no-owner --no-privileges -Fc -f /w/mandaditos.dump'

# 2) En Supabase uuid-ossp vive en el esquema `extensions` y los ids usan
#    DEFAULT extensions.uuid_generate_v4(). El dump no trae ese esquema: se crea antes.
psql "$RAILWAY_PUBLIC_URL" -v ON_ERROR_STOP=1 \
  -c 'CREATE SCHEMA IF NOT EXISTS extensions' \
  -c 'CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions' \
  -c 'ALTER DATABASE railway SET search_path = "$user", public, extensions'

# 3) Restore sin la entrada "SCHEMA public" (ya existe; es el único error, inofensivo).
pg_restore -l mandaditos.dump | grep -v 'SCHEMA - public pg_database_owner$' > toc.list
pg_restore -d "$RAILWAY_PUBLIC_URL" --no-owner --no-privileges -L toc.list mandaditos.dump
```

Tiene que restaurar **sin errores** (exit 0). Sin el paso 2 fallan 326 sentencias y 33 tablas no
se crean; lo encontró el ensayo del ciclo 78, porque `replay_schema.sh` compara el tipo de las
columnas y no sus defaults. Las tres políticas con `auth.uid()` que lo rompían se borraron
en producción con el `70` (2026-09-25), y el esquema completo se probó sobre esta misma imagen:
`scripts/replay_schema.sh` reconstruye producción con 0 fallos y 665 objetos idénticos —columnas,
funciones, triggers y políticas—. Para repetir la prueba:

```bash
docker run -d --name pg-replay -p 55432:5432 -e POSTGRES_PASSWORD=prueba \
  -e POSTGRES_DB=railway -e PGDATA=/var/lib/postgresql/data/pgdata mandaditos-postgres-cron:17
cd backend && PGPORT=55432 PGPASSWORD=prueba bash scripts/replay_schema.sh
```

Los jobs viven en el esquema `cron`, que no entra en el dump. Se recrean a mano, con los mismos
horarios que tienen hoy en Supabase:

```sql
CREATE EXTENSION IF NOT EXISTS pg_cron;
SELECT cron.schedule('purge-gps-history', '30 3 * * *', $$SELECT fn_purgar_gps_history(30)$$);
SELECT cron.schedule('purge-chat',        '0 4 * * *',  $$SELECT count(*) FROM fn_purgar_chat(7)$$);
SELECT jobname, schedule, database FROM cron.job;   -- los dos, en "railway"
```

Al día siguiente, confirmar que corrieron:

```sql
SELECT jobid, status, return_message, start_time
FROM cron.job_run_details ORDER BY start_time DESC LIMIT 5;
```

## Si el volumen ya existía

`10-pg-cron.sh` corre **una sola vez**, con el volumen vacío. Si la base se creó antes con otra
imagen, hay que aplicar la configuración a mano y reiniciar el servicio:

```sql
ALTER SYSTEM SET shared_preload_libraries = 'pg_cron';
ALTER SYSTEM SET cron.database_name = 'railway';
ALTER SYSTEM SET cron.timezone = 'UTC';
```

## Al subir de versión mayor

`postgresql-17-cron` va atado a la mayor. Pasar a 18 es cambiar las dos cosas juntas —el `FROM` y el
paquete— y seguir la guía de upgrade de Railway, no solo cambiar el tag.
