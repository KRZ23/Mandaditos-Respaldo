-- ============================================================
-- 48 — COURIER: CARTA DEMO (ciclo 44)
-- ============================================================
-- La carta del comercio del archivo 42. Mismo criterio que el resto del seed:
-- que se pueda abrir la app y ver algo, en vez de una pantalla vacía que no
-- distingue "este comercio no cargó su carta" de "la consulta está rota".
--
-- Sirve además como caso de prueba de las dos reglas que no se ven a simple
-- vista: la promoción por categoría —que baja el precio de todo lo que cuelga
-- de ella— y la franja de venta de alcohol, que NO es el horario del local.
--
-- Ids fijos para que el archivo sea idempotente: correrlo dos veces no duplica
-- la carta.
-- ============================================================

INSERT INTO menu_categories (id, merchant_id, name, sort_order) VALUES
    ('44000000-0000-4000-8000-000000000101', '44000000-0000-4000-8000-000000000001', 'Pollos a la brasa', 1),
    ('44000000-0000-4000-8000-000000000102', '44000000-0000-4000-8000-000000000001', 'Bebidas', 2)
ON CONFLICT (id) DO NOTHING;

INSERT INTO menu_items (id, merchant_id, category_id, name, description, price, prep_minutes_override, sort_order) VALUES
    ('44000000-0000-4000-8000-000000000201', '44000000-0000-4000-8000-000000000001',
     '44000000-0000-4000-8000-000000000101', 'Pollo entero',
     'Con papas fritas, ensalada y sus cremas.', 58.00, 35, 1),
    ('44000000-0000-4000-8000-000000000202', '44000000-0000-4000-8000-000000000001',
     '44000000-0000-4000-8000-000000000101', 'Un cuarto de pollo',
     'Con papas y ensalada.', 17.00, 20, 2),
    ('44000000-0000-4000-8000-000000000203', '44000000-0000-4000-8000-000000000001',
     '44000000-0000-4000-8000-000000000102', 'Chicha morada 1L',
     'Hecha en casa.', 8.00, NULL, 1)
ON CONFLICT (id) DO NOTHING;

-- El pollo entero tarda 35 minutos y el cuarto 20: el CORTE de pedidos usa el
-- tiempo del producto, así que el entero deja de venderse antes que el cuarto.

-- Cerveza: el caso que justifica las dos banderas de rubro regulado.
-- `requires_age_check` obliga al repartidor a ver documento al entregar, y la
-- franja de venta es del PRODUCTO, no del local — la bodega puede estar abierta
-- y el alcohol no poder venderse igual.
INSERT INTO menu_items (id, merchant_id, category_id, name, description, price,
                        requires_age_check, sale_starts_at, sale_ends_at, sort_order) VALUES
    ('44000000-0000-4000-8000-000000000204', '44000000-0000-4000-8000-000000000001',
     '44000000-0000-4000-8000-000000000102', 'Cerveza Pilsen 650ml',
     'Bien helada. Venta solo a mayores de edad.', 9.00,
     true, TIME '08:00', TIME '23:00', 2)
ON CONFLICT (id) DO NOTHING;

INSERT INTO menu_option_groups (id, item_id, name, min_select, max_select) VALUES
    ('44000000-0000-4000-8000-000000000301', '44000000-0000-4000-8000-000000000201',
     'Elige tu bebida', 1, 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO menu_options (id, group_id, name, price_delta, sort_order) VALUES
    ('44000000-0000-4000-8000-000000000401', '44000000-0000-4000-8000-000000000301', 'Chicha morada 1L', 0, 1),
    ('44000000-0000-4000-8000-000000000402', '44000000-0000-4000-8000-000000000301', 'Gaseosa 1.5L', 4.00, 2)
ON CONFLICT (id) DO NOTHING;

-- Promoción por CATEGORÍA: alcanza a todo lo que cuelgue de ella, incluido lo
-- que se agregue mañana. `conditions_text` es obligatorio — la app publica la
-- promoción, así que responde por informarla completa aunque el descuento lo
-- cubra el comercio.
INSERT INTO menu_promotions (id, merchant_id, name, kind, value, scope, target_id,
                             weekdays, conditions_text, is_active) VALUES
    ('44000000-0000-4000-8000-000000000501', '44000000-0000-4000-8000-000000000001',
     'Martes de pollo', 'PORCENTAJE', 20, 'CATEGORIA',
     '44000000-0000-4000-8000-000000000101',
     ARRAY[2]::smallint[],
     'Solo los martes. No acumulable con otras promociones.', true)
ON CONFLICT (id) DO NOTHING;
