-- ============================================================
-- Ciclo 70 — La distancia del pedido se guarda
-- ============================================================
-- El precio sugerido depende de los kilómetros, pero hasta acá no se guardaba
-- ninguna distancia. Sin esta columna los parámetros de `config/pricing.ts`
-- son estimaciones que nadie puede corregir: no hay con qué medir qué S/ por
-- km se acepta de verdad, ni a qué distancia los pedidos se quedan sin tomar.
--
-- Se guarda lo que el servidor usó para calcular, no lo que dibujó el mapa:
-- es el número con el que se sugirió el precio, y es el que hay que auditar.

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS route_km NUMERIC(6,2),
  ADD COLUMN IF NOT EXISTS route_min INTEGER;

COMMENT ON COLUMN orders.route_km IS
  'Ciclo 70. Distancia recojo -> entrega usada para sugerir la tarifa (haversine por ROAD_FACTOR). NULL en los pedidos anteriores al ciclo.';
COMMENT ON COLUMN orders.route_min IS
  'Ciclo 70. Minutos estimados a AVERAGE_SPEED_KMH. Hoy solo se registra; la fórmula no lo usa.';

-- Para recalibrar hace falta cruzar distancia con tarifa en los que SÍ se
-- tomaron. El índice parcial deja fuera el histórico sin distancia.
CREATE INDEX IF NOT EXISTS orders_route_km_idx
  ON orders (route_km) WHERE route_km IS NOT NULL;
