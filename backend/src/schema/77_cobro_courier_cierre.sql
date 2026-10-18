-- ============================================================
-- 77 — Cierre del cobro de Courier (ciclo 81)
-- ============================================================
-- Lo que el cobro con Mercado Pago necesitaba para no dejar cabos sueltos:
-- el motivo con que se cancela un pedido que nunca se pagó, y reembolsos que
-- se hacen por la pasarela sin un comprobante que subir.
--
-- Idempotente: se puede correr de nuevo sin efecto.
-- ============================================================

-- ── 1. Motivo SIN_PAGO en el DW ──
--
-- `fn_sincronizar_pedido` busca el motivo por código; sin esta fila el hecho de
-- un pedido cancelado por falta de pago quedaría sin motivo. No es demanda
-- perdida: había comercio y había flota, faltó que el cliente pagara.
INSERT INTO dim_motivos_cancelacion
    (codigo_motivo, nombre_motivo, responsable, categoria, es_perdida_de_demanda, descripcion)
VALUES
    ('SIN_PAGO', 'El cliente no pagó', 'CLIENTE', 'ABANDONO_CLIENTE', false,
     'Pedido de comercio que venció sin que el cliente completara el pago. La cocina y la flota nunca lo vieron.')
ON CONFLICT (codigo_motivo) DO NOTHING;

-- ── 2. Reembolsos por la pasarela ──
--
-- El CHECK del ciclo 44 pedía comprobante para dar por hecho un reembolso que
-- no fuera con tarjeta, porque Yape y Plin se devolvían a mano. Con Mercado
-- Pago un Yape también se devuelve por API, y el comprobante es el id del
-- reembolso que devuelve la pasarela (`provider_ref`).
ALTER TABLE refunds DROP CONSTRAINT IF EXISTS refunds_manual_con_comprobante;
ALTER TABLE refunds ADD CONSTRAINT refunds_manual_con_comprobante
    CHECK (status <> 'DONE' OR method = 'TARJETA' OR proof_file_name IS NOT NULL OR provider_ref IS NOT NULL);

-- ── 3. El barrido de pedidos sin pagar ──
CREATE INDEX IF NOT EXISTS idx_orders_comercio_sin_pagar
    ON orders (published_at)
 WHERE order_kind = 'MERCHANT'
   AND payment_status IS DISTINCT FROM 'paid'
   AND status IN ('PENDING_ASSIGNMENT', 'PREPARING');
