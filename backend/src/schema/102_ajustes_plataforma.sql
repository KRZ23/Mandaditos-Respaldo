-- ============================================================
-- Ajustes de la plataforma (2026-11-30)
-- ============================================================
-- Interruptores que el admin cambia desde la app sin desplegar nada. El
-- primero: si Courier (pedidos a comercios) está abierto a los clientes. Por
-- ahora solo se ofrece Mandaditos, así que nace apagado.
--
-- Un valor por clave, en JSONB para que el próximo ajuste no necesite otra
-- tabla. Quién lo cambió y por qué queda en `admin_audit` (target 'SETTING').
BEGIN;

CREATE TABLE IF NOT EXISTS platform_settings (
    key VARCHAR(60) PRIMARY KEY,
    value JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by UUID REFERENCES users(id)
);

-- Solo el backend la toca (patrón de las tablas nuevas, 46_rls_deny_all_newer).
ALTER TABLE platform_settings ENABLE ROW LEVEL SECURITY;

INSERT INTO platform_settings (key, value)
VALUES ('courier_enabled', 'false'::jsonb)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE admin_audit DROP CONSTRAINT IF EXISTS admin_audit_target_type_check;
ALTER TABLE admin_audit ADD CONSTRAINT admin_audit_target_type_check
    CHECK (target_type IN ('ORDER', 'USER', 'DOCUMENT', 'MERCHANT', 'BADGE', 'SETTING'));

COMMIT;
