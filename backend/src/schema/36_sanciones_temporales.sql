-- ============================================================
-- 36 — SANCIONES CON FECHA DE FIN (ciclo 43)
-- ============================================================
-- El ciclo 39 dejó `account_status = 'SUSPENDED'` sin ninguna forma de decir
-- HASTA CUÁNDO. La única salida era que un admin entrara al panel y apretara
-- "restaurar", así que en la práctica había dos penas posibles: no hacer nada,
-- o expulsar para siempre.
--
-- Eso no es una escala, es un interruptor. Y cuando el único castigo
-- disponible es desproporcionado, lo que pasa es que las faltas leves se
-- quedan sin sancionar — nadie echa a un repartidor de por vida por contestar
-- mal en el chat, así que no se hace nada y la conducta sigue.
--
-- Con `suspended_until` la suspensión temporal existe y se levanta sola. La
-- indefinida sigue estando: es `suspended_until IS NULL` con la cuenta
-- suspendida, y ahora es una elección explícita del admin en lugar del único
-- camino.
-- ============================================================

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS suspended_until TIMESTAMPTZ;

COMMENT ON COLUMN users.suspended_until IS
    'Ciclo 43. Cuándo se levanta sola la suspensión. NULL con account_status=SUSPENDED significa INDEFINIDA (solo la quita un admin); NULL con la cuenta activa no significa nada. El barrido de sanciones restaura las vencidas.';

-- El barrido pregunta por esto cada minuto: cuentas suspendidas cuyo plazo ya
-- pasó. El índice es parcial porque las suspendidas son —y deben seguir
-- siendo— un puñado frente a la tabla entera.
CREATE INDEX IF NOT EXISTS users_suspension_vencida_idx
    ON users (suspended_until)
    WHERE account_status = 'SUSPENDED' AND suspended_until IS NOT NULL;

-- ============================================================
-- Coherencia: un plazo de fin solo tiene sentido en una cuenta suspendida
-- ============================================================
-- Sin esto, restaurar a alguien y olvidarse de limpiar la fecha deja una cuenta
-- activa con `suspended_until` en el futuro: nada la mira, pero el día que
-- alguien escriba una consulta que sí lo haga, se encontrará usuarios "activos
-- y suspendidos a la vez" y no habrá forma de saber cuál de los dos datos es el
-- bueno.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_suspension_coherente;
ALTER TABLE users
    ADD CONSTRAINT users_suspension_coherente
    CHECK (suspended_until IS NULL OR account_status = 'SUSPENDED');

-- ============================================================
-- Historial de sanciones automáticas
-- ============================================================
-- Las del admin ya quedan en `admin_audit`, pero el cooldown de abandono no lo
-- decide ninguna persona: lo calcula el sistema contando en `order_audit`. Sin
-- una tabla propia, la única forma de saber por qué un repartidor no pudo
-- ofertar el martes a las tres sería recalcularlo, y para entonces la ventana
-- de 24 h ya se movió y el número da distinto.
--
-- Se escribe cuando el freno REBOTA a alguien, no cuando se calcula: lo que
-- interesa es el efecto (no pudo trabajar), no la aritmética.

CREATE TABLE IF NOT EXISTS sanction_log (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    -- Qué freno actuó. Sin CHECK cerrado a propósito: acá se van a ir sumando
    -- frenos y un CHECK obligaría a una migración por cada uno.
    kind VARCHAR(40) NOT NULL,
    -- Cuántos minutos le quedaban de espera en ese momento.
    wait_minutes INTEGER NOT NULL,
    -- El conteo que produjo el escalón, para poder auditar el cálculo después.
    strikes INTEGER,
    detail TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sanction_log_por_usuario_idx
    ON sanction_log (user_id, created_at DESC);

COMMENT ON TABLE sanction_log IS
    'Ciclo 43: cada vez que un freno automático rechaza a alguien. Las sanciones que decide una persona van en admin_audit. RLS habilitado sin políticas (deny-all para PostgREST).';

ALTER TABLE sanction_log ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- El conteo de abandonos, en un solo sitio
-- ============================================================
-- La cuenta la hace el backend (`services/driverLimits.ts`), pero el panel de
-- incidentes necesita exactamente el mismo número, y dos consultas que tienen
-- que dar lo mismo terminan dando distinto. Acá vive la definición.
--
-- El peso es lo que distingue las dos formas de caerse de un mandado:
--
--   · `DRIVER_PERCANCE` — lo soltó él, eligiendo motivo y escribiendo qué pasó.
--     El cliente se entera enseguida y el mandado vuelve a la bolsa al momento.
--   · `DRIVER_INACTIVO` — no lo soltó nadie: el barrido se lo quitó porque
--     dejó de reportar posición o no llegó nunca. El mandado estuvo muerto
--     hasta doce minutos y el cliente esperando sin saber nada.
--
-- El segundo cuesta más, así que pesa el doble. Si pesaran igual, avisar del
-- percance sería tonto: sale más barato desaparecer.
--
-- `ADMIN` no cuenta: si el equipo le quitó el mandado, el motivo lo decidió una
-- persona y su sanción va aparte. Cobrarlo dos veces sería castigar al
-- repartidor por una decisión que no fue suya.
--
-- `order_audit.created_at` es `timestamp` SIN zona, así que hay que decirle a
-- Postgres que lo que guarda es UTC antes de compararlo con `now()`. Sin el
-- `AT TIME ZONE`, el cast implícito usa la zona de la sesión y en Perú (UTC-5)
-- la ventana se corre cinco horas — el mismo fallo que costó arreglar en el
-- cooldown del cliente (ciclo 38).
DROP VIEW IF EXISTS v_abandonos_por_repartidor;
CREATE VIEW v_abandonos_por_repartidor AS
SELECT
    a.driver_id,
    count(*)::int AS abandonos,
    sum(CASE WHEN a.reason_code = 'DRIVER_INACTIVO' THEN 2 ELSE 1 END)::int AS peso,
    max(a.created_at AT TIME ZONE 'UTC') AS ultimo
FROM order_audit a
WHERE a.action = 'DELIVERY_RELEASED'
  AND a.driver_id IS NOT NULL
  AND a.reason_code IN ('DRIVER_PERCANCE', 'DRIVER_INACTIVO')
  AND (a.created_at AT TIME ZONE 'UTC') > now() - INTERVAL '24 hours'
GROUP BY a.driver_id;

COMMENT ON VIEW v_abandonos_por_repartidor IS
    'Ciclo 43: abandonos de las últimas 24 h con su peso (DRIVER_INACTIVO cuenta doble). Es la definición que usa el cooldown de ofertas.';
