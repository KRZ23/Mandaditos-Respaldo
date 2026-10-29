-- ============================================================
-- 83 — v_rendimiento_conductores DEVOLVÍA CERO FILAS (ciclo 86)
-- ============================================================
-- La vista unía `fact_pedidos.usuario_key` con `dim_usuarios` y filtraba
-- `rol = 'DRIVER'`. Pero `usuario_key` es el CLIENTE del pedido (lo llena
-- `fn_sincronizar_pedido` con `NEW.client_id`), así que el filtro no dejaba
-- pasar nada: la vista nunca devolvió una fila. Estaba expuesta en
-- `GET /admin/reports/conductores` y nadie la consumía, por eso no se notó.
--
-- El repartidor está en `fact_pedidos.conductor_id_original`. Se une por ahí con
-- `users` —el repartidor no siempre está en `dim_usuarios`: el trigger solo da
-- de alta al cliente— y se mantienen las mismas columnas de salida, con sus
-- casteos (ver 35_cast_vistas_reportes.sql). `usuario_key` sale de
-- `dim_usuarios` cuando el repartidor está ahí, y NULL si no.
--
-- DROP + CREATE y no CREATE OR REPLACE: cambia el tipo de `usuario_key` de
-- columna obligatoria a una que puede venir vacía, y REPLACE no deja cambiar
-- nada de las columnas. Reaplicarlo es seguro.
-- ============================================================

BEGIN;

DROP VIEW IF EXISTS v_rendimiento_conductores;
CREATE VIEW v_rendimiento_conductores AS
SELECT usuario_key, nombre_completo, correo, telefono,
       total_entregas::int AS total_entregas,
       entregas_exitosas::int AS entregas_exitosas,
       entregas_canceladas::int AS entregas_canceladas,
       promedio_tiempo_entrega::float8 AS promedio_tiempo_entrega,
       tiempo_minimo, tiempo_maximo,
       ganancia_total::float8 AS ganancia_total,
       ganancia_promedio::float8 AS ganancia_promedio,
       tasa_exito_porcentaje::float8 AS tasa_exito_porcentaje,
       ultima_fecha_actividad
FROM (
    SELECT du.usuario_key,
           (u.first_name::text || ' '::text) || u.last_name::text AS nombre_completo,
           u.email AS correo,
           u.phone AS telefono,
           count(*) AS total_entregas,
           count(*) FILTER (WHERE e.categoria::text = 'COMPLETADO'::text) AS entregas_exitosas,
           count(*) FILTER (WHERE e.categoria::text = 'CANCELADO'::text) AS entregas_canceladas,
           avg(p.tiempo_total_min) AS promedio_tiempo_entrega,
           min(p.tiempo_total_min) AS tiempo_minimo,
           max(p.tiempo_total_min) AS tiempo_maximo,
           sum(p.ganancia_conductor) AS ganancia_total,
           avg(p.ganancia_conductor) AS ganancia_promedio,
           round(count(*) FILTER (WHERE e.categoria::text = 'COMPLETADO'::text)::numeric
                 / NULLIF(count(*), 0)::numeric * 100::numeric, 2) AS tasa_exito_porcentaje,
           max(t.fecha_completa) AS ultima_fecha_actividad
      FROM fact_pedidos p
      JOIN users u ON u.id = p.conductor_id_original
      LEFT JOIN dim_usuarios du ON du.usuario_id = u.id
      JOIN dim_estados_pedido e ON p.estado_pedido_key = e.estado_key
      LEFT JOIN dim_tiempo t ON p.tiempo_creacion_key = t.tiempo_key
     WHERE p.conductor_id_original IS NOT NULL
     GROUP BY du.usuario_key, u.id, u.first_name, u.last_name, u.email, u.phone
     ORDER BY (count(*)) DESC
) AS original;

COMMENT ON VIEW v_rendimiento_conductores IS
    'Ciclo 86: por repartidor (conductor_id_original). Hasta este ciclo filtraba por el cliente y no devolvía filas.';

COMMIT;
