-- ============================================================
-- Ciclo 66 — Borrado de cuenta
-- ============================================================
-- Google Play exige, desde que la app permite crear cuentas, dos caminos para
-- borrarlas: uno dentro de la app y una URL pública donde pedirlo sin tenerla
-- instalada. Sin los dos, las actualizaciones se rechazan.
--
-- El borrado NO es un DELETE. La tabla `users` la referencian 29 claves
-- foráneas y casi todas son NO ACTION a propósito: pedidos, entregas,
-- reembolsos, reclamos y la auditoría del panel son registros contables y
-- legales que tienen que sobrevivir a la cuenta. Borrar la fila reventaría, y
-- forzar CASCADE borraría la contabilidad.
--
-- Lo que se borra son los datos personales: la fila queda como lápida —sin
-- nombre, sin correo, sin teléfono, sin foto— y los registros que la apuntan
-- siguen cuadrando.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

COMMENT ON COLUMN users.deleted_at IS
  'Ciclo 66. Cuenta borrada por su dueño: la fila sigue por los registros que la referencian, pero ya no tiene datos personales y no puede iniciar sesión.';

-- Buscar lápidas es cosa del panel, no del camino normal: índice parcial.
CREATE INDEX IF NOT EXISTS users_borradas_idx
  ON users (deleted_at) WHERE deleted_at IS NOT NULL;

-- ── La vía sin la app ──
--
-- Play pide que se pueda **pedir** el borrado desde la web; no que la web lo
-- ejecute sola. Ejecutarlo con solo escribir un correo sería regalarle a
-- cualquiera el borrado de la cuenta ajena. Así que la web deja una solicitud
-- y el panel la resuelve, comprobando antes que quien pide es quien dice.
CREATE TABLE IF NOT EXISTS account_deletion_requests (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  email         VARCHAR(255) NOT NULL,
  notes         TEXT,
  requested_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  requester_ip  VARCHAR(45),
  handled_at    TIMESTAMPTZ,
  handled_by    UUID REFERENCES users(id),
  outcome       VARCHAR(20),
  CONSTRAINT account_deletion_requests_outcome_check
    CHECK (outcome IS NULL OR outcome IN ('DELETED', 'NOT_FOUND', 'REJECTED')),
  -- Resuelta es resuelta: no hay `handled_at` sin desenlace ni al revés.
  CONSTRAINT account_deletion_requests_coherente
    CHECK ((handled_at IS NULL) = (outcome IS NULL))
);

COMMENT ON TABLE account_deletion_requests IS
  'Ciclo 66. Solicitudes de borrado hechas desde la web pública (requisito de Google Play). El panel las resuelve; la web no borra nada por sí sola.';

-- La bandeja del panel son las pendientes, y son pocas.
CREATE INDEX IF NOT EXISTS account_deletion_requests_pendientes_idx
  ON account_deletion_requests (requested_at) WHERE handled_at IS NULL;
