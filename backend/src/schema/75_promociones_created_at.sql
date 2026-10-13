-- ============================================================
-- Promociones: la columna `created_at` que el código siempre dio por hecha
-- ============================================================
-- `src/routes/menu.ts` lee `p.created_at` en el listado (SELECT y ORDER BY) y
-- lo devuelve en los RETURNING de crear y editar, pero el DDL de
-- `38_courier_catalogo.sql` nunca declaró esa columna. O sea que las tres
-- operaciones de promociones respondían 500:
--
--     [Promos] listar: error: column p.created_at does not exist
--
-- El panel de comercios se tragaba el error y mostraba la lista vacía, así que
-- parecía "sin promociones" en vez de "roto". Se detectó el 2026-10-13
-- probando el panel contra producción con una cuenta de comercio real.
--
-- Se añade la columna en vez de quitar el `created_at` del código: el orden
-- "la más nueva primero" es el que espera quien administra su carta, y el
-- campo ya viaja en la respuesta de la API como `createdAt`.
--
-- DEFAULT now() para las filas que ya existen: no sabemos cuándo se crearon de
-- verdad, y la alternativa —dejarlas en NULL— obligaría a que todo el código
-- que ordena por esta columna supiera tratar el hueco.
ALTER TABLE menu_promotions
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

COMMENT ON COLUMN menu_promotions.created_at IS
  'Alta de la promoción. El listado del panel ordena por esta columna, de la más nueva a la más vieja.';
