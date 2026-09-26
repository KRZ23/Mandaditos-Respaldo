-- ============================================================
-- Ciclo 69 — Las ofertas guardaban la hora sin zona
-- ============================================================
-- `order_bids.expires_at` y `created_at` eran `timestamp` a secas. La sesión
-- de Postgres corre en UTC, así que el valor guardado es hora UTC; el backend
-- corre en America/Lima, y `new Date(valor)` lo leía como hora de Lima. El
-- resultado viajaba a la app cinco horas en el futuro.
--
-- El servidor nunca se equivocó —compara en SQL, donde los dos lados son
-- naive—, pero la app sí: la cuenta atrás de una oferta de dos minutos
-- mostraba "301:59", y la poda local de ofertas vencidas no se disparaba
-- nunca. Una oferta muerta seguía ofreciendo el botón de elegir.
--
-- `AT TIME ZONE 'UTC'` reinterpreta lo ya guardado como lo que de verdad es.
-- Las filas existentes son ofertas de dos minutos, así que no hay historia
-- que preservar; se convierten igual para no dejar dos criterios conviviendo.

ALTER TABLE order_bids
  ALTER COLUMN created_at TYPE TIMESTAMPTZ USING created_at AT TIME ZONE 'UTC',
  ALTER COLUMN expires_at TYPE TIMESTAMPTZ USING expires_at AT TIME ZONE 'UTC';

COMMENT ON COLUMN order_bids.expires_at IS
  'Ciclo 69. TIMESTAMPTZ: antes era naive y la app lo leía con el desfase del servidor, mostrando cuentas atrás de horas.';
