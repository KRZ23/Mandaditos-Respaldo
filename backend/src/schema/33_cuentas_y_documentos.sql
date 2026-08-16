-- ============================================================
-- 33 — ESTADO DE CUENTA, DOCUMENTOS Y AUDITORÍA DEL ADMIN (ciclo 39)
-- ============================================================
-- El panel de administración necesita tres cosas que la base no tenía:
--
--   1. Poder decir que una cuenta está suspendida. `users` tenía once columnas
--      y ninguna hablaba del estado de la cuenta, así que "suspender" no era
--      representable — lo más parecido era borrar al usuario.
--   2. Guardar los papeles del repartidor. El DS 006-2025-MTC exige licencia y
--      SOAT vigentes para operar (ver `plan/33`), y hoy no se comprueba ninguno.
--   3. Dejar constancia de lo que hace el admin. Un panel que suspende cuentas
--      y cancela pedidos sin rastro concentra poder sin contrapeso; el día que
--      haya una disputa, la única versión sería la de quien apretó el botón.
-- ============================================================

-- ── Estado de la cuenta ──
--
-- `ACTIVE` por defecto a propósito: los usuarios que ya existen son el piloto
-- en marcha, y hacerlos pasar por revisión los dejaría fuera sin avisar.
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS account_status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    ADD COLUMN IF NOT EXISTS suspended_reason TEXT,
    ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS suspended_by UUID REFERENCES users(id);

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_account_status_check;
ALTER TABLE users
    ADD CONSTRAINT users_account_status_check
    CHECK (account_status IN ('ACTIVE', 'PENDING_REVIEW', 'SUSPENDED'));

COMMENT ON COLUMN users.account_status IS
    'Ciclo 39. ACTIVE: opera normal. PENDING_REVIEW: le falta un documento o se le venció uno; puede entrar pero no ponerse en línea. SUSPENDED: decisión del admin, no entra.';

-- El login mira esta columna en cada petición (`requireAuth`), así que va en el
-- mismo índice que ya se recorre por id.
CREATE INDEX IF NOT EXISTS users_cuentas_no_activas_idx
    ON users (account_status) WHERE account_status <> 'ACTIVE';

-- ── Documentos del repartidor ──

CREATE TABLE IF NOT EXISTS driver_documents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    driver_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind VARCHAR(20) NOT NULL
        CHECK (kind IN ('DNI', 'LICENCIA', 'SOAT', 'TARJETA_PROPIEDAD')),
    -- Solo el nombre del archivo, como los recibos del ciclo 28: la ruta se
    -- arma en el servidor y se sirve con autenticación. Nunca una URL pública —
    -- acá hay documentos de identidad.
    file_name VARCHAR(255) NOT NULL,
    -- La licencia y el SOAT vencen; el DNI, para este uso, no. NULL significa
    -- "no caduca", no "no se sabe".
    expires_at DATE,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    reviewed_by UUID REFERENCES users(id),
    reviewed_at TIMESTAMPTZ,
    reject_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Un documento vigente por tipo y repartidor. Los rechazados quedan fuera del
-- índice para que pueda volver a subir el mismo tipo — mismo patrón que
-- `deliveries_una_activa_por_pedido` del ciclo 38: el histórico se conserva,
-- pero solo uno cuenta.
CREATE UNIQUE INDEX IF NOT EXISTS driver_documents_uno_vigente
    ON driver_documents (driver_id, kind) WHERE status <> 'REJECTED';

-- El barrido de vencimientos busca por acá.
CREATE INDEX IF NOT EXISTS driver_documents_vencimiento_idx
    ON driver_documents (expires_at) WHERE status = 'APPROVED' AND expires_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS driver_documents_pendientes_idx
    ON driver_documents (created_at) WHERE status = 'PENDING';

COMMENT ON TABLE driver_documents IS
    'Ciclo 39: papeles del repartidor (DS 006-2025-MTC). El archivo se sirve con autenticación, nunca por URL pública: son documentos de identidad.';

-- ── Auditoría del panel ──
--
-- Toda escritura del admin pasa por acá, con motivo obligatorio. Es la misma
-- regla que obliga al repartidor a escribir su percance (ciclo 38): quien tiene
-- poder de decidir sobre otros deja dicho por qué.

CREATE TABLE IF NOT EXISTS admin_audit (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    admin_id UUID NOT NULL REFERENCES users(id),
    action VARCHAR(40) NOT NULL,
    target_type VARCHAR(20) NOT NULL CHECK (target_type IN ('ORDER', 'USER', 'DOCUMENT')),
    target_id UUID NOT NULL,
    reason TEXT,
    -- Cómo estaba la cosa antes de tocarla. Con los pedidos importa de verdad:
    -- cancelar los borra (ciclo 18), así que esto es lo único que queda.
    snapshot JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS admin_audit_por_objetivo_idx
    ON admin_audit (target_type, target_id, created_at DESC);

CREATE INDEX IF NOT EXISTS admin_audit_por_admin_idx
    ON admin_audit (admin_id, created_at DESC);

-- Deny-all para PostgREST, como `order_audit` y `order_messages`: el acceso es
-- exclusivo del backend por el pool de pg.
ALTER TABLE driver_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_audit ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE admin_audit IS
    'Ciclo 39: todo lo que el admin escribe, con motivo. RLS habilitado sin políticas a propósito (deny-all para PostgREST).';
