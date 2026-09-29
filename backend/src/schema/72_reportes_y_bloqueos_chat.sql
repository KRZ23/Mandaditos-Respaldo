-- ============================================================
-- Ciclo 79 — Reportar y bloquear en el chat
-- ============================================================
-- La política de contenido generado por usuarios de Google Play pide que, si
-- dos usuarios se escriben o se mandan fotos, cada uno pueda reportar al otro
-- y bloquearlo desde la app. El chat existe desde el ciclo 15 y no tenía
-- ninguna de las dos cosas (declarado así en Play Console, plan 79 §1.1).

-- ── 1. Bloqueos ──
--
-- Dirigido: A bloquea a B. Se consulta en los dos sentidos —si cualquiera de
-- los dos bloqueó al otro, no se escriben ni se vuelven a cruzar en un pedido—
-- pero solo quien bloqueó puede deshacerlo.
CREATE TABLE IF NOT EXISTS user_blocks (
    blocker_id  UUID NOT NULL REFERENCES users(id),
    blocked_id  UUID NOT NULL REFERENCES users(id),
    -- El pedido desde el que se bloqueó: contexto para soporte, nada más.
    order_id    UUID REFERENCES orders(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (blocker_id, blocked_id),
    CONSTRAINT user_blocks_not_self CHECK (blocker_id <> blocked_id)
);

-- La PK cubre "¿a quién bloqueé?"; este cubre "¿quién me bloqueó?".
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON user_blocks (blocked_id);

COMMENT ON TABLE user_blocks IS
  'Ciclo 79. A bloqueó a B: no se escriben en el chat y el matching no los vuelve a cruzar, en ningún sentido.';

-- ── 2. Reportes ──
--
-- El chat va cifrado de punta a punta (ciclo 15): el servidor no puede leer lo
-- que se reporta. Por eso quien reporta puede adjuntar, si quiere, el texto de
-- los últimos mensajes que su teléfono ya descifró. Es la única copia en claro
-- que existe, y existe porque el usuario decidió mandarla.
CREATE TABLE IF NOT EXISTS chat_reports (
    id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    reporter_id      UUID NOT NULL REFERENCES users(id),
    reported_id      UUID NOT NULL REFERENCES users(id),
    -- Un pedido cancelado se borra (10_cancel_audit.sql); el reporte se queda.
    order_id         UUID REFERENCES orders(id) ON DELETE SET NULL,
    reason           VARCHAR(20) NOT NULL
                     CHECK (reason IN ('ACOSO', 'CONTENIDO_SEXUAL', 'VIOLENCIA', 'ESTAFA', 'SPAM', 'OTRO')),
    details          TEXT CHECK (char_length(details) <= 1000),
    -- Mensajes descifrados que el usuario decidió adjuntar, uno por línea.
    message_excerpt  TEXT CHECK (char_length(message_excerpt) <= 4000),
    status           VARCHAR(12) NOT NULL DEFAULT 'OPEN'
                     CHECK (status IN ('OPEN', 'RESOLVED', 'DISMISSED')),
    resolution_note  TEXT CHECK (char_length(resolution_note) <= 1000),
    reviewed_by      UUID REFERENCES users(id),
    reviewed_at      TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chat_reports_not_self CHECK (reporter_id <> reported_id),
    CONSTRAINT chat_reports_revisado_completo
        CHECK ((status = 'OPEN') = (reviewed_at IS NULL))
);

-- La bandeja del admin: abiertos primero, más viejos primero.
CREATE INDEX IF NOT EXISTS idx_chat_reports_bandeja ON chat_reports (status, created_at);
CREATE INDEX IF NOT EXISTS idx_chat_reports_reported ON chat_reports (reported_id);

COMMENT ON TABLE chat_reports IS
  'Ciclo 79. Reportes de un usuario sobre otro desde el chat. message_excerpt es texto que el propio usuario descifró y decidió mandar.';

-- Mismo criterio que el resto de las tablas: el backend entra como dueño y no
-- pasa por RLS; cualquier otro rol queda afuera.
ALTER TABLE user_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_reports ENABLE ROW LEVEL SECURITY;
