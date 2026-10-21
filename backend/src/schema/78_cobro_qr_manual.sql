-- ============================================================
-- 78 — Cobro con el QR de Yape del propio comercio (ciclo 81)
-- ============================================================
-- Para el comercio que no quiere afiliarse a Mercado Pago: sube el QR de su
-- Yape, el cliente le paga directo y sube la captura del pago, y el COMERCIO
-- confirma en el panel que el dinero le llegó. Recién ahí el pedido va a
-- cocina y a la flota. Es uno u otro: Mercado Pago (automático, con tarjeta)
-- o QR manual (solo Yape/Plin, verificado por el comercio).
--
-- Idempotente: se puede correr de nuevo sin efecto.
-- ============================================================

-- ── 1. Cómo cobra cada comercio ──
ALTER TABLE merchants
    ADD COLUMN IF NOT EXISTS payment_mode VARCHAR(20) NOT NULL DEFAULT 'MERCADOPAGO',
    -- El QR va como imagen de escaparate (`merchant-images`): un QR de cobro no
    -- es secreto, los locales lo imprimen y lo pegan en el mostrador.
    ADD COLUMN IF NOT EXISTS payment_qr_file_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS payment_qr_holder VARCHAR(100),
    ADD COLUMN IF NOT EXISTS payment_qr_phone VARCHAR(20);

ALTER TABLE merchants DROP CONSTRAINT IF EXISTS merchants_payment_mode_check;
ALTER TABLE merchants ADD CONSTRAINT merchants_payment_mode_check
    CHECK (payment_mode IN ('MERCADOPAGO', 'QR_MANUAL'));

COMMENT ON COLUMN merchants.payment_mode IS
  'Ciclo 81. MERCADOPAGO: Split 1:1, cobro automático. QR_MANUAL: el cliente paga al Yape del comercio y el comercio confirma en el panel.';

-- ── 2. El comprobante del cliente y la confirmación del comercio ──
--
-- La captura es OBLIGATORIA para auditoría: es lo único que queda si comercio y
-- cliente no se ponen de acuerdo. Se sirve con sesión, nunca por URL pública:
-- trae nombres, números y montos.
ALTER TABLE merchant_charges
    ADD COLUMN IF NOT EXISTS proof_file_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS proof_uploaded_at TIMESTAMPTZ,
    -- Hasta cuándo tiene el comercio para confirmar (20 min desde la captura).
    ADD COLUMN IF NOT EXISTS confirm_deadline_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS confirmed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS rejected_reason TEXT;

COMMENT ON COLUMN merchant_charges.proof_file_name IS
  'Ciclo 81, QR manual: captura del pago que subió el cliente (uploads/, servida con sesión).';

-- El panel busca los pagos por confirmar de su comercio, y el barrido los vencidos.
CREATE INDEX IF NOT EXISTS idx_mc_por_confirmar
    ON merchant_charges (confirm_deadline_at)
 WHERE provider = 'QR_MANUAL' AND status = 'PENDING' AND proof_file_name IS NOT NULL;

-- ── 3. Motivos en el DW ──
INSERT INTO dim_motivos_cancelacion
    (codigo_motivo, nombre_motivo, responsable, categoria, es_perdida_de_demanda, descripcion)
VALUES
    ('PAGO_NO_RECIBIDO', 'El local no recibió el pago', 'MERCHANT', 'OPERATIVO', false,
     'Cobro con QR manual: el comercio revisó su Yape y el pago del cliente no estaba.'),
    ('PAGO_SIN_CONFIRMAR', 'El local no confirmó el pago a tiempo', 'MERCHANT', 'OPERATIVO', false,
     'Cobro con QR manual: el cliente subió su comprobante y el comercio no lo confirmó en 20 minutos.')
ON CONFLICT (codigo_motivo) DO NOTHING;
