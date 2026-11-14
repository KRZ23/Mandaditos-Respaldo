-- Catálogo configurable de insignias y concesiones individuales.
CREATE TABLE IF NOT EXISTS badge_catalog (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code VARCHAR(40) NOT NULL UNIQUE,
    title VARCHAR(80) NOT NULL CHECK (length(trim(title)) BETWEEN 2 AND 80),
    description VARCHAR(280) NOT NULL CHECK (length(trim(description)) BETWEEN 2 AND 280),
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO badge_catalog (code, title, description)
VALUES ('TESTER_PRIVADO', 'Tester de la prueba privada', 'Fue parte de la prueba privada de Mandaditos.')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS user_badges (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    badge_id UUID NOT NULL REFERENCES badge_catalog(id) ON DELETE RESTRICT,
    granted_by UUID NOT NULL REFERENCES users(id),
    granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 10 AND 500),
    revoked_at TIMESTAMPTZ,
    revoked_by UUID REFERENCES users(id),
    CONSTRAINT user_badges_revocation_pair CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);

CREATE INDEX IF NOT EXISTS user_badges_user_id_idx ON user_badges (user_id);
CREATE INDEX IF NOT EXISTS user_badges_badge_id_idx ON user_badges (badge_id);
CREATE INDEX IF NOT EXISTS user_badges_granted_by_idx ON user_badges (granted_by);
CREATE INDEX IF NOT EXISTS user_badges_revoked_by_idx ON user_badges (revoked_by) WHERE revoked_by IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS user_badges_una_activa_por_usuario
    ON user_badges (user_id, badge_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS badge_catalog_created_by_idx
    ON badge_catalog (created_by) WHERE created_by IS NOT NULL;

ALTER TABLE user_badges ENABLE ROW LEVEL SECURITY;

-- Crear insignias también es una acción administrativa auditable.
ALTER TABLE admin_audit DROP CONSTRAINT IF EXISTS admin_audit_target_type_check;
ALTER TABLE admin_audit ADD CONSTRAINT admin_audit_target_type_check
    CHECK (target_type IN ('ORDER', 'USER', 'DOCUMENT', 'MERCHANT', 'BADGE'));
