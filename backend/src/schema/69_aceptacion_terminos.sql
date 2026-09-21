-- ============================================================
-- Ciclo 71 — Queda constancia de que aceptó los términos
-- ============================================================
-- La casilla del registro vivía solo en la pantalla: se validaba en el cliente
-- y no viajaba a ninguna parte. Eso deja dos agujeros.
--
-- El primero es legal. Ante un reclamo —"yo nunca acepté que se quedaran con mi
-- encargo"— no había nada que mostrar. La Ley 29733 pide consentimiento
-- probado, no marcado; y el Código de Protección al Consumidor exige poder
-- acreditar qué aceptó y cuándo.
--
-- El segundo es simple: quien llamara a `POST /auth/register` directo se
-- saltaba la casilla entera, porque el servidor no la pedía.
--
-- Se guarda también la VERSIÓN. Sin ella, el día que cambien los términos no
-- hay forma de saber quién aceptó cuáles, y volver a pedir la aceptación a
-- todos sería la única salida.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS terms_version VARCHAR(20);

COMMENT ON COLUMN users.terms_accepted_at IS
  'Ciclo 71. Cuándo aceptó los términos. NULL en las cuentas anteriores y en las que crea el panel.';
COMMENT ON COLUMN users.terms_version IS
  'Ciclo 71. Qué versión aceptó (TERMS_VERSION de config/legal.ts). Sin esto, cambiar los términos obligaría a repreguntar a todos.';

-- Buscar a quién le falta aceptar la versión vigente es cosa del panel, no del
-- camino normal.
CREATE INDEX IF NOT EXISTS users_terms_version_idx
  ON users (terms_version) WHERE terms_version IS NOT NULL;
