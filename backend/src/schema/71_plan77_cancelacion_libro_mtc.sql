-- ============================================================
-- Ciclo 77 — Términos 2026-09-25
-- ============================================================
-- Tres cosas que los términos nuevos prometen y la base no podía sostener.

-- ── 1. Constancia de que el cliente aceptó perder el encargo ──
--
-- La cláusula 5 dice que, si cancelas con el encargo ya recogido, la tarifa se
-- devenga y el encargo queda para el repartidor. La app lo advierte en el modal
-- de cancelar, pero el servidor no sabía si ese aviso se vio: guardaba solo el
-- motivo. `plan/33` §3 lo pedía "aceptado en el momento de cancelar, con
-- registro".
--
-- Va en `order_audit` y no en `orders` porque un pedido cancelado se BORRA
-- (`10_cancel_audit.sql`): lo único que sobrevive es la fila de auditoría.
ALTER TABLE order_audit
    ADD COLUMN IF NOT EXISTS late_cancel_ack_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS late_cancel_terms_version VARCHAR(20);

COMMENT ON COLUMN order_audit.late_cancel_ack_at IS
  'Ciclo 77. Cuándo confirmó el cliente el aviso de cancelación tardía (cláusula 5). Solo en ORDER_CANCELLED con reason_code CLIENTE_DESISTIO_CON_ENCARGO.';
COMMENT ON COLUMN order_audit.late_cancel_terms_version IS
  'Ciclo 77. TERMS_VERSION vigente cuando aceptó el aviso: qué texto de la cláusula 5 le aplica.';

-- ── 2. Libro de Reclamaciones: reclamante menor de edad ──
--
-- La hoja de reclamación pide los datos del padre, madre o apoderado cuando
-- quien reclama es menor. Antes no había dónde guardarlos, y el zod del POST
-- descartaba en silencio cualquier llave que no conociera.
ALTER TABLE claims
    ADD COLUMN IF NOT EXISTS claimant_is_minor BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS guardian_name VARCHAR(120),
    ADD COLUMN IF NOT EXISTS guardian_doc VARCHAR(20);

ALTER TABLE claims DROP CONSTRAINT IF EXISTS claims_apoderado_si_es_menor;
ALTER TABLE claims
    ADD CONSTRAINT claims_apoderado_si_es_menor
    CHECK (NOT claimant_is_minor OR (guardian_name IS NOT NULL AND guardian_doc IS NOT NULL));

-- ── 3. Registro de repartidores del D.S. 006-2025-MTC ──
--
-- Un documento más, revisado a mano como los otros. La constancia de
-- inscripción no vence, así que va sin `expires_at` igual que el DNI.
ALTER TABLE driver_documents DROP CONSTRAINT IF EXISTS driver_documents_kind_check;
ALTER TABLE driver_documents
    ADD CONSTRAINT driver_documents_kind_check
    CHECK (kind IN ('DNI', 'LICENCIA', 'SOAT', 'TARJETA_PROPIEDAD', 'REGISTRO_MTC'));
