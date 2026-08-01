-- ============================================================
-- MANDADITOS SAC - AUDITORÍA Y CANCELACIÓN DEFINITIVA
-- Historial solo alberga pedidos completados (y por ende pagados).
-- Los cancelados se BORRAN de la BD (payments/deliveries caen por
-- CASCADE) pero antes se archiva un snapshot en order_audit para
-- trazabilidad.
-- ============================================================

-- Auditoría: snapshot de órdenes en estados terminales.
CREATE TABLE IF NOT EXISTS order_audit (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL,
    client_id UUID NOT NULL,
    driver_id UUID,
    action VARCHAR(30) NOT NULL CHECK (action IN ('ORDER_CANCELLED', 'ORDER_COMPLETED')),
    snapshot JSONB NOT NULL,
    cancelled_by UUID,
    created_at TIMESTAMP DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_audit_order_id ON order_audit (order_id);
CREATE INDEX IF NOT EXISTS idx_order_audit_client_id ON order_audit (client_id);
CREATE INDEX IF NOT EXISTS idx_order_audit_created_at ON order_audit (created_at);

-- CASCADE para permitir borrar órdenes canceladas.
ALTER TABLE payments DROP CONSTRAINT payments_order_id_fkey,
  ADD CONSTRAINT payments_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE;

ALTER TABLE deliveries DROP CONSTRAINT deliveries_order_id_fkey,
  ADD CONSTRAINT deliveries_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE;
