-- ============================================================
-- 62 — MERCHANT_DOCUMENTS: Documentos de comercios (ciclo 44)
-- ============================================================
-- Al igual que los repartidores (ciclo 39), los comercios necesitan
-- presentar documentos para ser aprobados: RUC, licencia de
-- funcionamiento, carné sanitario, etc.
--
-- El admin revisa estos documentos y aprueba/rechaza cada uno.
-- Cuando se aprueban los documentos requeridos (RUC + licencia),
-- el comercio se activa automáticamente.
-- ============================================================

CREATE TABLE IF NOT EXISTS merchant_documents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
    kind VARCHAR(30) NOT NULL
        CHECK (kind IN ('RUC', 'LICENCIA_FUNCIONAMIENTO', 'CARNE_SANITARIO', 'OTRO')),
    file_name VARCHAR(255) NOT NULL,
    expires_at DATE,                     -- Licencia y carné vencen; el RUC no
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    reviewed_by UUID REFERENCES users(id),
    reviewed_at TIMESTAMPTZ,
    reject_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Un documento vigente por tipo por comercio; los rechazados quedan fuera
-- para poder volver a subir.
CREATE UNIQUE INDEX IF NOT EXISTS merchant_documents_uno_vigente
    ON merchant_documents (merchant_id, kind) WHERE status <> 'REJECTED';

CREATE INDEX IF NOT EXISTS merchant_documents_por_comercio_idx
    ON merchant_documents (merchant_id, status);

COMMENT ON TABLE merchant_documents IS
    'Ciclo 44. Documentos de los comercios: RUC, licencia, carné sanitario. El admin revisa y aprueba/rechaza.';

COMMENT ON COLUMN merchant_documents.kind IS
    'Tipo de documento: RUC, LICENCIA_FUNCIONAMIENTO, CARNE_SANITARIO, OTRO';

COMMENT ON COLUMN merchant_documents.status IS
    'PENDING → APPROVED o REJECTED. El admin decide.';

COMMENT ON COLUMN merchant_documents.expires_at IS
    'Fecha de vencimiento. Licencia y carné vencen; el RUC no.';

-- ============================================================
-- RLS: solo el backend escribe; el comercio puede leer los suyos
-- ============================================================
ALTER TABLE merchant_documents ENABLE ROW LEVEL SECURITY;

-- El comercio puede ver sus propios documentos
CREATE POLICY merchant_documents_select_owner
    ON merchant_documents FOR SELECT
    USING (
        merchant_id IN (
            SELECT merchant_id FROM merchant_users
            WHERE user_id = auth.uid()
        )
    );

-- Solo el backend (service_role) puede insertar/actualizar
CREATE POLICY merchant_documents_insert_service
    ON merchant_documents FOR INSERT
    WITH CHECK (auth.role() = 'service_role');

CREATE POLICY merchant_documents_update_service
    ON merchant_documents FOR UPDATE
    USING (auth.role() = 'service_role');
