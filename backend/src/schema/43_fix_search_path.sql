-- ============================================================
-- 43 — 07 FIX SEARCH PATH (recuperada)
-- ============================================================
-- ⚠ Este archivo NO se escribió acá: se RECUPERÓ de la historia de migraciones
-- de Supabase el 2026-08-18. Se había aplicado por MCP y nunca llegó al repo,
-- así que vivía en un solo sitio — si el proyecto de Supabase desaparecía, se
-- perdía con él.
--
-- Fija el search_path de las funciones. Sin esto, una función SECURITY DEFINER puede resolver nombres contra un esquema que controle otro.
--
-- Va al final de la numeración a propósito: activar RLS sobre una tabla exige
-- que la tabla exista, y al final existen todas. El estado que deja es el mismo
-- que tenía la base, y así el orden de los archivos vuelve a ser replayable de
-- principio a fin.
-- ============================================================

ALTER FUNCTION public.fn_sincronizar_usuario() SET search_path = public;
ALTER FUNCTION public.fn_sincronizar_pedido() SET search_path = public;
ALTER FUNCTION public.fn_sincronizar_entrega() SET search_path = public;
ALTER FUNCTION public.fn_sincronizar_pago() SET search_path = public;
