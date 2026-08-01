-- ============================================================
-- MANDADITOS SAC - Ciclo 19: modelo de recojo
-- ============================================================
-- El repartidor ya no compra nada con su propio dinero: solo recoge y
-- traslada. El cliente paga una sola cosa, la tarifa del repartidor, así que
-- `delivery_fee` deja de ser un accesorio y pasa a ser el precio del servicio.
--
-- Migración aditiva y reversible: no borra columnas todavía. El DROP de
-- `estimated_budget` / `actual_product_cost` va en `14_drop_columnas_compra.sql`,
-- cuando ningún pedido vivo las use y las Edge Functions ya no las lean.

BEGIN;

-- La tarifa pasa a ser el precio total. Los históricos con tarifa nula o cero
-- (modelo viejo: la tarifa era opcional encima del producto) suben al default.
UPDATE orders SET delivery_fee = 5.00 WHERE delivery_fee IS NULL OR delivery_fee < 3.00;
ALTER TABLE orders ALTER COLUMN delivery_fee SET DEFAULT 5.00;
ALTER TABLE orders ALTER COLUMN delivery_fee SET NOT NULL;

-- D2: mínimo S/3, sin tope. El techo de S/50 tenía sentido cuando la tarifa era
-- el extra sobre una compra; como precio del servicio solo impediría que
-- alguien pague más por un encargo urgente o pesado.
--
-- NOT VALID + VALIDATE en dos pasos: si algún histórico quedó fuera de rango,
-- el error sale en el VALIDATE y no a mitad de la migración.
ALTER TABLE orders
  ADD CONSTRAINT orders_delivery_fee_range
  CHECK (delivery_fee >= 3.00) NOT VALID;
ALTER TABLE orders VALIDATE CONSTRAINT orders_delivery_fee_range;

-- Deuda declarada, no silenciosa.
COMMENT ON COLUMN orders.estimated_budget IS
  'OBSOLETA (ciclo 19). Presupuesto del modelo "compra por mí". NULL en pedidos nuevos.';
COMMENT ON COLUMN orders.actual_product_cost IS
  'OBSOLETA (ciclo 19). Costo real del producto en el modelo "compra por mí".';
COMMENT ON COLUMN orders.receipt_image_url IS
  'Ciclo 19: dormida. La foto vuelve como prueba de recojo dentro del chat (D3), no acá — /uploads se sirve sin auth.';
COMMENT ON COLUMN orders.delivery_fee IS
  'Ciclo 19: precio TOTAL del mandado, lo único que paga el cliente. Negociable mientras esté en PENDING_ASSIGNMENT.';
COMMENT ON COLUMN orders.item_description IS
  'Ciclo 19: qué hay que recoger, no qué hay que comprar.';
COMMENT ON COLUMN orders.pickup_address IS
  'Ciclo 19: punto de recojo, ya no "dirección de compra".';

COMMIT;
