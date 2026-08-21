-- ============================================================
-- 52 — COURIER: Reembolsos (ciclo 44, fase 8)
-- ============================================================

CREATE TABLE IF NOT EXISTS refunds (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES orders(id),
    amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
    kind VARCHAR(10) NOT NULL CHECK (kind IN ('TOTAL','PARCIAL')),
    reason VARCHAR(40) NOT NULL,
    notes TEXT NOT NULL,
    fault VARCHAR(10) NOT NULL CHECK (fault IN ('MERCHANT','DRIVER','PLATFORM')),
    borne_by VARCHAR(10) NOT NULL CHECK (borne_by IN ('MERCHANT','PLATFORM')),
    method VARCHAR(10) NOT NULL CHECK (method IN ('TARJETA','YAPE','PLIN')),
    proof_file_name VARCHAR(255),
    requested_by UUID NOT NULL REFERENCES users(id),
    executed_by UUID REFERENCES users(id),
    provider_ref VARCHAR(120) UNIQUE,
    status VARCHAR(12) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING','SENT','DONE','FAILED')),
    recovered_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT refunds_manual_con_comprobante
        CHECK (status <> 'DONE' OR method = 'TARJETA' OR proof_file_name IS NOT NULL)
);

CREATE UNIQUE INDEX refunds_uno_total ON refunds (order_id) WHERE kind = 'TOTAL';
CREATE UNIQUE INDEX refunds_una_por_linea ON refunds (order_id, reason) WHERE kind = 'PARCIAL';

COMMENT ON TABLE refunds IS
    'Ciclo 44. Reembolsos de pedidos de comercio. fault = quién la embarró; borne_by = quién paga.';
