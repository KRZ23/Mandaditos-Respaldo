-- ============================================================
-- 18 — Llegar al punto de recojo no es tener el encargo
-- ============================================================
-- El repartidor reporta dos momentos distintos:
--
--   "Llegué al punto de recojo"      → ARRIVED_TO_PICKUP
--   "Encargo recogido, en camino"    → IN_TRANSIT
--
-- pero `picked_up_at` se escribía en el PRIMERO. Entre uno y otro está la
-- espera en el punto —que le atiendan, que le entreguen el paquete—, y esa
-- espera terminaba contada como tiempo de entrega:
--
--   · `tiempo_compra_min` = picked_up_at − assigned_at
--     medía asignación → LLEGADA, aunque su comentario diga "a RECOJO".
--   · `tiempo_entrega_min` = delivered_at − picked_up_at
--     medía LLEGADA → entrega, o sea espera en el punto + trayecto.
--
-- Con `arrived_at` para la llegada y `picked_up_at` movido al momento en que
-- el repartidor sale con el encargo, los dos cálculos del trigger pasan a medir
-- lo que sus nombres afirman, sin tocar el trigger.
--
-- Además queda registrada la espera en el punto (`picked_up_at − arrived_at`),
-- que hasta ahora no se medía en ninguna parte.
-- ============================================================

ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS arrived_at TIMESTAMP;

COMMENT ON COLUMN deliveries.arrived_at IS
  'Ciclo 22: el repartidor llegó al punto de recojo. Todavía no tiene el encargo.';

COMMENT ON COLUMN deliveries.picked_up_at IS
  'Ciclo 22: el repartidor tiene el encargo y sale hacia la entrega. Antes se escribía al llegar al punto.';

-- Los datos existentes no se tocan: las cuatro entregas de la base tienen
-- `picked_up_at` en NULL —ninguna avanzó nunca de ASSIGNED, ver el punto 5 de
-- plan/22-coherencia-datos.md—, así que no hay nada que reinterpretar.
