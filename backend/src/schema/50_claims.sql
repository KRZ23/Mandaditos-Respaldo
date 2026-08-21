-- ============================================================
-- MANDADITOS SAC - Libro de Reclamaciones Virtual
-- ============================================================
-- Obligatorio por D.S. 011-2011-PCM y Ley 32495. Sanción:
-- multa de 1 a 10 UIT si no existe el libro o no se entrega
-- la constancia de recepción al reclamante.
--
-- Retención mínima: 2 años calendario. Nunca se purgan.

-- Contador secuencial por año para generar códigos LR-YYYY-NNNNNN.
-- ON CONFLICT en el INSERT del service crea la fila si falta.
CREATE TABLE IF NOT EXISTS claim_codes (
    year INTEGER PRIMARY KEY,
    counter INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS claims (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),

    -- Código secuencial visible al reclamante: LR-2026-000184.
    -- El reclamante lo usa para dar seguimiento.
    code VARCHAR(20) NOT NULL UNIQUE,

    -- RECLAMO (discrepancia con el servicio) o QUEJA (descontento).
    kind VARCHAR(10) NOT NULL CHECK (kind IN ('RECLAMO','QUEJA')),

    -- Opcional: el reclamante puede no estar registrado.
    user_id UUID REFERENCES users(id),
    order_id UUID REFERENCES orders(id),

    -- Datos del reclamante (PII, nunca se borra).
    claimant_name VARCHAR(120) NOT NULL,
    claimant_doc VARCHAR(20) NOT NULL,
    claimant_email VARCHAR(255) NOT NULL,
    claimant_phone VARCHAR(20),
    claimant_address TEXT,

    -- Descripción del servicio (qué se contrató).
    service_detail TEXT NOT NULL,

    -- Monto reclamado, si aplica.
    amount NUMERIC(10,2),

    -- Hechos: qué pasó.
    detail TEXT NOT NULL,

    -- Qué pide el reclamante.
    request TEXT NOT NULL,

    -- Responsabilidad (se asigna al resolver, puede quedar NULL).
    fault VARCHAR(10) CHECK (fault IN ('MERCHANT','DRIVER','PLATFORM','NINGUNO')),

    -- Respuesta de la plataforma.
    resolution TEXT,
    resolved_by UUID REFERENCES users(id),
    resolved_at TIMESTAMPTZ,

    -- Plazo legal: 30 días hábiles desde la recepción.
    due_at TIMESTAMPTZ NOT NULL,

    -- ABIERTO → RESPONDIDO → CERRADO
    status VARCHAR(12) NOT NULL DEFAULT 'ABIERTO'
        CHECK (status IN ('ABIERTO','RESPONDIDO','CERRADO')),

    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Búsqueda por código (el reclamante lo usa para dar seguimiento).
CREATE INDEX IF NOT EXISTS claims_code_idx ON claims (code);

-- Panel admin: filtrar por estado.
CREATE INDEX IF NOT EXISTS claims_status_idx ON claims (status);

-- Adjuntos del reclamo (fotos, documentos, etc.). Solo file_name;
-- el contenido se sirve con autenticación, igual que los recibos
-- y documentos del repartidor.
CREATE TABLE IF NOT EXISTS claim_attachments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    claim_id UUID NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
    file_name VARCHAR(255) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
