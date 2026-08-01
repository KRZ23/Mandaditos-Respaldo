-- ============================================================
-- MANDADITOS SAC - orders.payment_status
-- ============================================================
-- Deriva del ciclo 09 (Stripe): los webhooks de Supabase la escriben y
-- `mapOrder` la lee, pero la columna nunca se agregó a los scripts del
-- esquema. La base real la tiene; este script existe para que una base
-- levantada desde cero desde `backend/src/schema/` sea idéntica a la real.
--
-- Sin esto, un entorno nuevo arranca sin la columna y `paymentStatus` llega
-- siempre `undefined` al cliente: el badge "Pago pendiente" se muestra en
-- todos los pedidos, incluso en los pagados.

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS payment_status TEXT DEFAULT 'pending';

COMMENT ON COLUMN orders.payment_status IS
  'pending | paid | failed. Lo escriben los webhooks de las pasarelas (stripe-webhook, taypi-webhook).';
