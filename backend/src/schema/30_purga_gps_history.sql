-- ============================================================
-- 30 — EL RASTRO DEL REPARTIDOR SE BORRA SOLO A LOS 30 DÍAS
-- ============================================================
-- `driver_gps_history` guardaba cada posición reportada y nada la borraba
-- nunca. Ningún endpoint la expone —solo se escribe, comprobado sobre todo el
-- backend— pero existe en la base, y es el registro de por dónde anduvo una
-- persona, minuto a minuto, mientras trabajaba.
--
-- La Ley 29733 y su reglamento (D.S. 016-2024-JUS) exigen conservar los datos
-- solo el tiempo necesario para la finalidad declarada. La finalidad acá es
-- acreditar la ejecución del servicio y permitir el seguimiento en vivo; para
-- eso no hacen falta los recorridos del mes pasado.
--
-- 30 días deja margen de sobra para resolver un reclamo por una entrega —los
-- mandados se cierran el mismo día— y evita acumular un historial de
-- movimientos que nadie consulta y que, si la base se filtrara, sería lo más
-- sensible que hay en ella.
--
-- `driver_gps_track` NO se toca: es la ÚLTIMA posición conocida, estado actual
-- y no historial. Sin ella no funcionan "repartidores cerca" ni la geocerca.
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;

/**
 * Borra el rastro más viejo que la retención y devuelve cuántos puntos se fueron.
 *
 * En una función y no en el `cron.schedule` directamente para poder ejecutarla
 * a mano —y ver el resultado— sin esperar a que el trabajo programado corra.
 */
CREATE OR REPLACE FUNCTION fn_purgar_gps_history(dias INTEGER DEFAULT 30)
RETURNS INTEGER AS $$
DECLARE
    borrados INTEGER;
BEGIN
    DELETE FROM driver_gps_history
     WHERE recorded_at < now() - (dias || ' days')::interval;

    GET DIAGNOSTICS borrados = ROW_COUNT;

    IF borrados > 0 THEN
        RAISE NOTICE 'Purga de GPS: % punto(s) con más de % días', borrados, dias;
    END IF;

    RETURN borrados;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION fn_purgar_gps_history IS
    'Ciclo 37: borra el historial de posiciones más viejo que N días (30 por defecto). Lo llama el trabajo purge-gps-history.';

-- Índice para que el DELETE no recorra la tabla entera. Sin él, la purga
-- diaria haría un scan completo que crece con el uso.
CREATE INDEX IF NOT EXISTS idx_gps_history_recorded_at
    ON driver_gps_history (recorded_at);

-- ============================================================
-- Trabajo programado: todos los días a las 03:30 UTC
-- ============================================================
-- POR QUÉ pg_cron Y NO UN BARRIDO EN NODE
--
-- El proyecto ya tiene dos barridos con `setInterval` en el servidor
-- —`presence.ts` y `bidSweep.ts`— así que la pregunta es legítima. La
-- diferencia está en si el trabajo tiene que HABLAR con alguien conectado:
--
--   · `sweepStaleDrivers` emite `driver:offline` al repartidor que apaga.
--   · `sweepExpiredBids` emite `bid:gone` y `bid:rejected` a los dos lados.
--
-- Los dos necesitan `getIo()`, que solo existe dentro del proceso del servidor.
-- Esta purga no le habla a nadie: es un DELETE y punto.
--
-- Y ahí gana la base:
--
--   · Corre aunque el backend esté caído, desplegándose o recién reiniciado.
--     Un `setInterval` se pierde la ejecución en cualquiera de esos casos y
--     nadie se entera — con una purga diaria, un despliegue a la hora
--     equivocada la salta hasta el día siguiente.
--   · No depende de que haya UNA sola instancia del servidor: con dos
--     procesos, cada uno correría su propio `setInterval` y el DELETE se
--     ejecutaría dos veces. `cron.job` vive una vez en la base.
--   · Se programa de madrugada sin ocupar al servidor en horas de uso.
--
-- 03:30 UTC son las 22:30 en Perú (UTC-5): ya no hay mandados en curso y el
-- DELETE no compite con el tráfico real. pg_cron trabaja siempre en UTC.
--
-- `unschedule` antes de programar hace el script idempotente: correrlo dos
-- veces no deja dos trabajos haciendo lo mismo.

SELECT cron.unschedule('purge-gps-history')
 WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'purge-gps-history');

SELECT cron.schedule(
    'purge-gps-history',
    '30 3 * * *',
    $$SELECT fn_purgar_gps_history(30)$$
);
