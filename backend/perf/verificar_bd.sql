-- ============================================================
-- MANDADITOS SAC - Capas de seguridad dentro de la base
-- ============================================================
-- Solo lecturas del catálogo. Se corre contra la base de pruebas
-- (mandaditos_k6, reconstruida desde src/schema/) y contra la copia local de
-- producción (railway), para mostrar que las dos tienen el mismo estado.
--
--   psql "$URL" -f perf/verificar_bd.sql
\pset footer off
\echo '== 1. Tablas de public SIN Row Level Security (debe salir vacío) =='
SELECT c.relname AS tabla
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity
 ORDER BY 1;

\echo '== 2. Tablas con RLS activado / total =='
SELECT count(*) FILTER (WHERE c.relrowsecurity) AS con_rls, count(*) AS total
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind = 'r';

\echo '== 3. Políticas RLS (0 = deny-all para cualquier rol que no sea el dueño) =='
SELECT count(*) AS politicas FROM pg_policies WHERE schemaname = 'public';

\echo '== 4. Vistas de reportes: security_invoker (respetan el RLS de sus tablas) =='
SELECT c.relname AS vista,
       coalesce(array_to_string(c.reloptions, ','), '(sin opciones)') AS opciones
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind = 'v'
 ORDER BY 1;

\echo '== 5. Funciones internas que PUBLIC no puede ejecutar =='
SELECT p.proname AS funcion,
       has_function_privilege('public', p.oid, 'EXECUTE') AS public_puede_ejecutar
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname LIKE 'fn\_%'
 ORDER BY 1;

\echo '== 6. Funciones SECURITY DEFINER sin search_path fijo (debe salir vacío) =='
SELECT p.proname
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.prosecdef
   AND NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%');

\echo '== 7. Contraseñas: todas con bcrypt ($2a/$2b), costo >= 10 =='
SELECT substring(password_hash from 1 for 4) AS algoritmo,
       substring(password_hash from 5 for 2)::int AS costo,
       count(*) AS usuarios
  FROM users WHERE password_hash IS NOT NULL
 GROUP BY 1, 2 ORDER BY 1, 2;

\echo '== 8. Secretos guardados como hash SHA-256 (64 hex), nunca en claro =='
SELECT 'refresh_tokens.token_hash' AS columna,
       count(*) FILTER (WHERE token_hash ~ '^[0-9a-f]{64}$') AS hash_ok, count(*) AS total
  FROM refresh_tokens
UNION ALL
SELECT 'password_resets.token_hash',
       count(*) FILTER (WHERE token_hash ~ '^[0-9a-f]{64}$'), count(*)
  FROM password_resets
UNION ALL
SELECT 'deliveries.handoff_code_hash',
       count(*) FILTER (WHERE handoff_code_hash ~ '^[0-9a-f]{64}$'), count(*)
  FROM deliveries WHERE handoff_code_hash IS NOT NULL;

\echo '== 9. Integridad: restricciones CHECK, claves foráneas y únicas =='
SELECT CASE contype WHEN 'c' THEN 'CHECK' WHEN 'f' THEN 'FOREIGN KEY'
                    WHEN 'u' THEN 'UNIQUE' WHEN 'p' THEN 'PRIMARY KEY' END AS tipo,
       count(*)
  FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
 WHERE n.nspname = 'public' AND contype IN ('c', 'f', 'u', 'p')
 GROUP BY 1 ORDER BY 1;

\echo '== 10. Retención automática de datos personales (pg_cron) =='
SELECT jobname, schedule, command FROM cron.job ORDER BY 1;

\echo '== 11. Conexiones: SSL del servidor =='
SHOW ssl;
