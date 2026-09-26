-- ============================================================
-- 59 — COURIER: el cobro en la app es SOLO la comida
-- ============================================================
-- El ciclo 44 parte el pago en dos y el ciclo 45 lo había juntado sin querer:
--
--   La comida       → prepago en la app, split directo a la cuenta del comercio
--   La tarifa de reparto → en la puerta, efectivo o Yape al repartidor
--
-- Cobrar las dos cosas juntas hacía que la plataforma le debiera dinero al
-- repartidor, que es exactamente lo que ese diseño evita para no necesitar el
-- ledger del ciclo 21.
--
-- `merchant_charges` (migración 51) es la tabla del cobro de la comida y hasta
-- hoy no la escribía nadie. Pasa a escribirse en el checkout, cuando todavía no
-- existe ningún identificador en la pasarela: la fila nace con el importe y sin
-- `provider_ref`, y ese campo se rellena cuando Culqi devuelve el cargo o la
-- orden QR. Por eso deja de ser obligatorio.
--
-- El UNIQUE se conserva: en Postgres admite varios NULL, así que sigue
-- impidiendo dos cobros con el mismo identificador de pasarela.

ALTER TABLE merchant_charges ALTER COLUMN provider_ref DROP NOT NULL;

COMMENT ON COLUMN merchant_charges.provider_ref IS
    'Cargo (chr_…) u orden QR (ord_…) en la pasarela. NULL entre que se crea el pedido y que se emite el cobro.';
COMMENT ON COLUMN merchant_charges.charged_amount IS
    'Lo que se cobra EN LA APP: solo la comida (subtotal menos descuentos). La tarifa de reparto se paga en la puerta y vive en payments.total_amount.';
