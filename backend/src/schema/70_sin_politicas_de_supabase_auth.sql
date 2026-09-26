-- ============================================================
-- 70 — Fuera las políticas que dependen de Supabase Auth
-- ============================================================
-- Las tres políticas de merchant_documents (ver el 62) llamaban a auth.uid()
-- y auth.role(), que solo existen en Supabase. Rompían cualquier restauración
-- en un Postgres normal —Railway incluido— con `schema "auth" does not exist`.
--
-- No cambia ningún comportamiento: el backend nunca pasó por ellas (entra como
-- dueño de la tabla), y para PostgREST la tabla sigue cerrada porque RLS queda
-- activado sin políticas: deny-all.
--
-- En una base reconstruida desde el repo esto no hace nada: el 62 ya no las
-- crea. Existe para producción, que las tiene desde antes.
-- ============================================================
DROP POLICY IF EXISTS merchant_documents_select_owner  ON merchant_documents;
DROP POLICY IF EXISTS merchant_documents_insert_service ON merchant_documents;
DROP POLICY IF EXISTS merchant_documents_update_service ON merchant_documents;
