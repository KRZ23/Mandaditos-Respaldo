-- ============================================================
-- 57 — Endurecimiento RLS (ciclo 44)
-- ============================================================
-- Patrón: RLS enabled + 0 policies = deny-all para PostgREST.
-- El backend accede por pool pg (bypass RLS).

-- 1. RLS en tablas que lo tenían deshabilitado
ALTER TABLE claim_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE claim_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE merchant_charges ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE dim_motivos_cancelacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE dim_merchant ENABLE ROW LEVEL SECURITY;
ALTER TABLE dim_menu_item ENABLE ROW LEVEL SECURITY;

-- 2. Revoke EXECUTE de funciones internas (triggers + backend-only)
REVOKE EXECUTE ON FUNCTION fn_sincronizar_pedido() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_sincronizar_pago() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_sincronizar_entrega() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_sincronizar_usuario() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_pago_a_pedido() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_pedido_a_pago() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_purgar_gps_history(dias integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_purgar_chat(dias integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_sincronizar_merchant_data() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_sync_dim_merchant() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_sync_dim_menu_item() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fn_subir_menu_version() FROM PUBLIC;

-- 3. Vistas DW: SECURITY INVOKER para que respeten RLS de tablas subyacentes
-- (SECURITY DEFINER bypass RLS y permitía lectura por anon)
ALTER VIEW v_resumen_diario SET (security_invoker = true);
ALTER VIEW v_abandonos_por_repartidor SET (security_invoker = true);
ALTER VIEW v_analisis_ubicaciones SET (security_invoker = true);
ALTER VIEW v_auditoria_pedidos SET (security_invoker = true);
ALTER VIEW v_categorias_populares SET (security_invoker = true);
ALTER VIEW v_demanda_perdida SET (security_invoker = true);
ALTER VIEW v_destinatario_resumen SET (security_invoker = true);
ALTER VIEW v_flujo_financiero SET (security_invoker = true);
ALTER VIEW v_hora_pico SET (security_invoker = true);
ALTER VIEW v_ofertas_resumen SET (security_invoker = true);
ALTER VIEW v_rendimiento_conductores SET (security_invoker = true);
