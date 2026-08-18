-- ============================================================
-- 44 — 08 ENABLE RLS (recuperada)
-- ============================================================
-- ⚠ Este archivo NO se escribió acá: se RECUPERÓ de la historia de migraciones
-- de Supabase el 2026-08-18. Se había aplicado por MCP y nunca llegó al repo,
-- así que vivía en un solo sitio — si el proyecto de Supabase desaparecía, se
-- perdía con él.
--
-- RLS en las tablas del núcleo. En Supabase una tabla sin RLS la publica PostgREST y la anon key la lee entera.
--
-- Va al final de la numeración a propósito: activar RLS sobre una tabla exige
-- que la tabla exista, y al final existen todas. El estado que deja es el mismo
-- que tenía la base, y así el orden de los archivos vuelve a ser replayable de
-- principio a fin.
-- ============================================================

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driver_gps_track ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driver_gps_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dim_usuarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dim_tiempo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dim_ubicaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dim_estados_pedido ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dim_estados_pago ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fact_pedidos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;
