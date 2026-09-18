-- ============================================================
-- 64 — COURIER: Pedido rápido (ciclo 63)
-- ============================================================
-- El pedido de Courier nace en PREPARING y solo sale a la flota cuando el
-- comercio lo marca listo. El cliente espera dos tramos en serie: la
-- preparación y, recién después, la búsqueda de repartidor.
--
-- Para un restaurante está bien: publicar antes sería mandar a alguien a
-- esperar parado, y la comida se enfría en la moto. Para una farmacia, una
-- licorería o una bodega no hay nada que preparar —se baja el producto de la
-- estantería y se embolsa—, así que ese primer tramo es una ficción que le
-- cuesta minutos al cliente.
--
-- Con `immediate_dispatch` el pedido sale a la flota al confirmarse, y el
-- comercio embolsa mientras se busca repartidor en vez de antes.

ALTER TABLE merchants
  ADD COLUMN IF NOT EXISTS immediate_dispatch BOOLEAN NOT NULL DEFAULT false;

-- Siembra por rubro: lo que no tiene cocina despacha de inmediato. Es un punto
-- de partida, no una regla. Cada comercio puede corregirlo: una farmacia que
-- prepara fórmulas magistrales necesita su tiempo, y una sanguchería puede no
-- necesitarlo.
UPDATE merchants SET immediate_dispatch = true WHERE kind <> 'RESTAURANTE';

COMMENT ON COLUMN merchants.immediate_dispatch IS
  'Ciclo 63. El pedido sale a la flota al confirmarse, sin esperar a que el comercio lo marque listo. Para rubros sin preparación real.';
