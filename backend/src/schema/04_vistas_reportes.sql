-- ============================================================
-- VISTAS PARA REPORTES Y AUDITORÍA
-- ============================================================
-- Estas vistas simplifican las consultas comunes.
-- Combina dimensiones con la tabla de hechos.
-- ============================================================

-- ============================================================
-- VISTA: RESUMEN DIARIO DE PEDIDOS
-- Vista principal para el dashboard de administración.
-- Muestra un resumen por día con métricas clave.
-- ============================================================
CREATE OR REPLACE VIEW v_resumen_diario AS
SELECT
    t.fecha_completa,
    t.nombre_dia,
    t.nombre_mes,
    t.anio,
    t.trimestre,
    t.es_finde,
    
    -- Conteo de pedidos
    COUNT(*) AS total_pedidos,
    COUNT(*) FILTER (WHERE e.categoria = 'PENDIENTE') AS pedidos_pendientes,
    COUNT(*) FILTER (WHERE e.categoria = 'EN_PROCESO') AS pedidos_en_proceso,
    COUNT(*) FILTER (WHERE e.categoria = 'COMPLETADO') AS pedidos_completados,
    COUNT(*) FILTER (WHERE e.categoria = 'CANCELADO') AS pedidos_cancelados,
    
    -- Métricas financieras
    SUM(p.presupuesto_estimado) AS total_presupuesto,
    SUM(p.costo_real_producto) AS total_costo_real,
    SUM(p.monto_total) AS total_ventas,
    SUM(p.comision_plataforma) AS total_comisiones,
    SUM(p.ganancia_conductor) AS total_ganancias_conductores,
    
    -- Promedios
    AVG(p.monto_total) AS promedio_venta,
    AVG(p.tiempo_total_min) AS promedio_tiempo_entrega,
    
    -- Tasa de éxito
    ROUND(
        (COUNT(*) FILTER (WHERE e.categoria = 'COMPLETADO')::DECIMAL / 
         NULLIF(COUNT(*), 0)) * 100, 2
    ) AS tasa_exito_porcentaje,

    -- Ciclo 19: `total_presupuesto` y `total_costo_real` quedan NULL para los
    -- pedidos del modelo de recojo. La métrica viva de ingresos es esta.
    -- Va al final: CREATE OR REPLACE VIEW solo admite columnas nuevas al final.
    SUM(p.tarifa_delivery) AS total_tarifas

FROM fact_pedidos p
JOIN dim_tiempo t ON p.tiempo_creacion_key = t.tiempo_key
JOIN dim_estados_pedido e ON p.estado_pedido_key = e.estado_key
GROUP BY
    t.fecha_completa, t.nombre_dia, t.nombre_mes, t.anio,
    t.trimestre, t.es_finde
ORDER BY t.fecha_completa DESC;

-- ============================================================
-- VISTA: RENDIMIENTO POR CONDUCTOR
-- Vista para evaluar el desempeño de los conductores.
-- ============================================================
CREATE OR REPLACE VIEW v_rendimiento_conductores AS
SELECT
    u.usuario_key,
    u.nombres || ' ' || u.apellidos AS nombre_completo,
    u.correo,
    u.telefono,
    
    -- Estadísticas de entregas
    COUNT(*) AS total_entregas,
    COUNT(*) FILTER (WHERE e.categoria = 'COMPLETADO') AS entregas_exitosas,
    COUNT(*) FILTER (WHERE e.categoria = 'CANCELADO') AS entregas_canceladas,
    
    -- Métricas de tiempo
    AVG(p.tiempo_total_min) AS promedio_tiempo_entrega,
    MIN(p.tiempo_total_min) AS tiempo_minimo,
    MAX(p.tiempo_total_min) AS tiempo_maximo,
    
    -- Métricas financieras
    SUM(p.ganancia_conductor) AS ganancia_total,
    AVG(p.ganancia_conductor) AS ganancia_promedio,
    
    -- Tasa de éxito
    ROUND(
        (COUNT(*) FILTER (WHERE e.categoria = 'COMPLETADO')::DECIMAL / 
         NULLIF(COUNT(*), 0)) * 100, 2
    ) AS tasa_exito_porcentaje,
    
    -- Última actividad
    MAX(t.fecha_completa) AS ultima_fecha_actividad

FROM fact_pedidos p
JOIN dim_usuarios u ON p.usuario_key = u.usuario_key
JOIN dim_estados_pedido e ON p.estado_pedido_key = e.estado_key
LEFT JOIN dim_tiempo t ON p.tiempo_creacion_key = t.tiempo_key
WHERE u.rol = 'DRIVER'
GROUP BY
    u.usuario_key, u.nombres, u.apellidos, u.correo, u.telefono
ORDER BY total_entregas DESC;

-- ============================================================
-- VISTA: ANÁLISIS POR UBICACIÓN
-- Vista para entender las zonas de mayor demanda.
-- ============================================================
CREATE OR REPLACE VIEW v_analisis_ubicaciones AS
SELECT
    orig.distrito AS distrito_origen,
    dest.distrito AS destinos,
    dest.ciudad,
    
    -- Conteo de pedidos
    COUNT(*) AS total_pedidos,
    
    -- Métricas
    AVG(p.monto_total) AS promedio_monto,
    AVG(p.tiempo_total_min) AS promedio_tiempo,
    SUM(p.monto_total) AS volumen_total,
    
    -- Pedidos por estado
    COUNT(*) FILTER (WHERE e.categoria = 'COMPLETADO') AS completados,
    COUNT(*) FILTER (WHERE e.categoria = 'CANCELADO') AS cancelados

FROM fact_pedidos p
LEFT JOIN dim_ubicaciones orig ON p.ubicacion_origen_key = orig.ubicacion_key
LEFT JOIN dim_ubicaciones dest ON p.ubicacion_destino_key = dest.ubicacion_key
JOIN dim_estados_pedido e ON p.estado_pedido_key = e.estado_key
GROUP BY
    orig.distrito, dest.distrito, dest.ciudad
ORDER BY total_pedidos DESC;

-- ============================================================
-- VISTA: FLUJO FINANCIERO
-- Vista para el panel financiero de la plataforma.
-- ============================================================
CREATE OR REPLACE VIEW v_flujo_financiero AS
SELECT
    t.fecha_completa,
    t.nombre_mes,
    t.anio,
    t.mes,
    
    -- Ingresos
    SUM(p.monto_total) AS ingresos_brutos,
    SUM(p.comision_plataforma) AS comisiones_plataforma,
    
    -- Pagos a conductores
    SUM(p.ganancia_conductor) AS pagos_conductores,
    
    -- Ingreso neto
    SUM(p.comision_plataforma) - 0 AS ingreso_neto,  -- Restar costos operativos después
    
    -- Pedidos
    COUNT(*) AS total_pedidos,
    COUNT(*) FILTER (WHERE e.categoria = 'COMPLETADO') AS pedidos_completados,
    
    -- Ticket promedio
    AVG(p.monto_total) AS ticket_promedio

FROM fact_pedidos p
JOIN dim_tiempo t ON p.tiempo_creacion_key = t.tiempo_key
JOIN dim_estados_pedido e ON p.estado_pedido_key = e.estado_key
GROUP BY
    t.fecha_completa, t.nombre_mes, t.anio, t.mes
ORDER BY t.fecha_completa DESC;

-- ============================================================
-- VISTA: HORA PICO
-- Vista para identificar las horas de mayor demanda.
-- ============================================================
CREATE OR REPLACE VIEW v_hora_pico AS
SELECT
    t.hora,
    t.nombre_dia,
    t.es_finde,
    
    COUNT(*) AS total_pedidos,
    AVG(p.monto_total) AS promedio_monto,
    
    -- Clasificación por período del día
    CASE 
        WHEN t.hora BETWEEN 6 AND 11 THEN 'Mañana'
        WHEN t.hora BETWEEN 12 AND 17 THEN 'Tarde'
        WHEN t.hora BETWEEN 18 AND 22 THEN 'Noche'
        ELSE 'Madrugada'
    END AS periodo_dia

FROM fact_pedidos p
JOIN dim_tiempo t ON p.tiempo_creacion_key = t.tiempo_key
GROUP BY
    t.hora, t.nombre_dia, t.es_finde
ORDER BY t.hora, t.nombre_dia;

-- ============================================================
-- VISTA: AUDITORÍA COMPLETA
-- Vista para trazabilidad completa de cada pedido.
-- ============================================================
CREATE OR REPLACE VIEW v_auditoria_pedidos AS
SELECT
    p.pedido_id_original,
    
    -- Datos del cliente
    u.nombres || ' ' || u.apellidos AS cliente_nombre,
    u.correo AS cliente_correo,
    u.telefono AS cliente_telefono,
    
    -- Datos del conductor
    CASE WHEN cond.nombres IS NOT NULL
         THEN cond.nombres || ' ' || cond.apellidos
         ELSE 'Sin asignar' END AS conductor_nombre,
    CASE WHEN cond.correo IS NOT NULL
         THEN cond.correo
         ELSE 'N/A' END AS conductor_correo,
    
    -- Fechas clave
    t_creacion.fecha_completa AS fecha_creacion,
    t_creacion.hora || ':' || t_creacion.minuto AS hora_creacion,
    t_asignacion.fecha_completa AS fecha_asignacion,
    t_entrega.fecha_completa AS fecha_entrega,
    
    -- Estados
    ep.codigo_estado AS estado_pedido,
    ep.nombre_estado AS estado_pedido_nombre,
    ep.categoria AS categoria_pedido,
    ep2.codigo_estado AS estado_pago,
    ep2.nombre_estado AS estado_pago_nombre,
    
    -- Ubicaciones
    orig.direccion_texto AS direccion_origen,
    dest.direccion_texto AS direccion_destino,
    
    -- Montos
    p.presupuesto_estimado,
    p.costo_real_producto,
    p.tarifa_delivery,
    p.monto_total,
    p.comision_plataforma,
    p.ganancia_conductor,
    
    -- Tiempos (en minutos)
    p.tiempo_espera_asignacion_min,
    p.tiempo_compra_min,
    p.tiempo_entrega_min,
    p.tiempo_total_min,
    
    -- Indicadores
    p.fue_cancelado,
    p.es_express

FROM fact_pedidos p
JOIN dim_usuarios u ON p.usuario_key = u.usuario_key
LEFT JOIN dim_usuarios cond ON p.conductor_id_original = cond.usuario_id
LEFT JOIN dim_tiempo t_creacion ON p.tiempo_creacion_key = t_creacion.tiempo_key
LEFT JOIN dim_tiempo t_asignacion ON p.tiempo_asignacion_key = t_asignacion.tiempo_key
LEFT JOIN dim_tiempo t_entrega ON p.tiempo_entrega_key = t_entrega.tiempo_key
JOIN dim_estados_pedido ep ON p.estado_pedido_key = ep.estado_key
LEFT JOIN dim_estados_pago ep2 ON p.estado_pago_key = ep2.pago_estado_key
LEFT JOIN dim_ubicaciones orig ON p.ubicacion_origen_key = orig.ubicacion_key
LEFT JOIN dim_ubicaciones dest ON p.ubicacion_destino_key = dest.ubicacion_key
ORDER BY t_creacion.fecha_completa DESC;
