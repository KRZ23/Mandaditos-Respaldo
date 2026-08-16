-- ============================================================
-- 35 — LOS NÚMEROS DE LOS REPORTES LLEGAN COMO NÚMEROS (ciclo 41)
-- ============================================================
-- `count(*)` y `sum()` son `bigint`, y `avg()`/`round()` devuelven `numeric`.
-- node-postgres serializa los dos como **cadena**, para no perder precisión en
-- valores que JavaScript no puede representar. La API acababa devolviendo
-- `"perdidos": "0"` y `"total_ventas": "42.50"`.
--
-- La app los tipa como `number`, así que `0 + "0"` **concatena**: un panel con
-- nueve filas mostraba `"000000000"` donde debía poner `0`. Se descubrió en
-- `v_demanda_perdida` y se arregló ahí; esto hace lo mismo con las otras nueve
-- vistas, que hoy no lo notan solo porque nadie les suma todavía.
--
-- POR QUÉ SE ENVUELVE LA VISTA EN VEZ DE REESCRIBIRLA
--
-- Cada una tiene su lógica de agregación, sus FILTER y sus JOIN. Reescribirlas
-- a mano para meter un `::int` en cada agregado es mucho riesgo de romper algo
-- por un cast mal puesto, y ninguna de esas consultas necesita cambiar. Se
-- conserva la definición tal cual dentro de una subconsulta y se castea solo en
-- la capa de salida — Postgres aplana eso al planificar, así que no cuesta nada.
--
-- POR QUÉ `DROP` Y NO `CREATE OR REPLACE`
--
-- Reemplazar una vista **no cambia el tipo de sus columnas**: con `OR REPLACE`
-- esto se ejecutaría sin error y no arreglaría nada, que es la peor forma de
-- fallar. Ninguna vista depende de otra (comprobado), así que el DROP es seguro.
--
-- SOBRE EL DINERO
--
-- Los importes pasan de `numeric` a `float8`. Con dos decimales y cifras de
-- reparto no hay pérdida —float8 es exacto hasta 2^53— pero la regla se
-- mantiene: **las cuentas de dinero se hacen en la base**, no en la app. Estas
-- vistas son para mostrar.
-- ============================================================


DROP VIEW IF EXISTS v_analisis_ubicaciones;
CREATE VIEW v_analisis_ubicaciones AS
SELECT distrito_origen, destinos, ciudad, total_pedidos::int AS total_pedidos, promedio_monto::float8 AS promedio_monto, promedio_tiempo::float8 AS promedio_tiempo, volumen_total::float8 AS volumen_total, completados::int AS completados, cancelados::int AS cancelados
FROM (
    SELECT orig.distrito AS distrito_origen,
        dest.distrito AS destinos,
        dest.ciudad,
        count(*) AS total_pedidos,
        avg(p.monto_total) AS promedio_monto,
        avg(p.tiempo_total_min) AS promedio_tiempo,
        sum(p.monto_total) AS volumen_total,
        count(*) FILTER (WHERE e.categoria::text = 'COMPLETADO'::text) AS completados,
        count(*) FILTER (WHERE e.categoria::text = 'CANCELADO'::text) AS cancelados
       FROM fact_pedidos p
         LEFT JOIN dim_ubicaciones orig ON p.ubicacion_origen_key = orig.ubicacion_key
         LEFT JOIN dim_ubicaciones dest ON p.ubicacion_destino_key = dest.ubicacion_key
         JOIN dim_estados_pedido e ON p.estado_pedido_key = e.estado_key
      GROUP BY orig.distrito, dest.distrito, dest.ciudad
      ORDER BY (count(*)) DESC
) AS original;

DROP VIEW IF EXISTS v_auditoria_pedidos;
CREATE VIEW v_auditoria_pedidos AS
SELECT pedido_id_original, cliente_nombre, cliente_correo, cliente_telefono, conductor_nombre, conductor_correo, fecha_creacion, hora_creacion, fecha_asignacion, fecha_entrega, estado_pedido, estado_pedido_nombre, categoria_pedido, estado_pago, estado_pago_nombre, direccion_origen, direccion_destino, presupuesto_estimado::float8 AS presupuesto_estimado, costo_real_producto::float8 AS costo_real_producto, tarifa_delivery::float8 AS tarifa_delivery, monto_total::float8 AS monto_total, comision_plataforma::float8 AS comision_plataforma, ganancia_conductor::float8 AS ganancia_conductor, tiempo_espera_asignacion_min, tiempo_compra_min, tiempo_entrega_min, tiempo_total_min, fue_cancelado, es_express
FROM (
    SELECT p.pedido_id_original,
        (u.nombres::text || ' '::text) || u.apellidos::text AS cliente_nombre,
        u.correo AS cliente_correo,
        u.telefono AS cliente_telefono,
            CASE
                WHEN cond.nombres IS NOT NULL THEN (cond.nombres::text || ' '::text) || cond.apellidos::text
                ELSE 'Sin asignar'::text
            END AS conductor_nombre,
            CASE
                WHEN cond.correo IS NOT NULL THEN cond.correo
                ELSE 'N/A'::character varying
            END AS conductor_correo,
        t_creacion.fecha_completa AS fecha_creacion,
        (t_creacion.hora || ':'::text) || t_creacion.minuto AS hora_creacion,
        t_asignacion.fecha_completa AS fecha_asignacion,
        t_entrega.fecha_completa AS fecha_entrega,
        ep.codigo_estado AS estado_pedido,
        ep.nombre_estado AS estado_pedido_nombre,
        ep.categoria AS categoria_pedido,
        ep2.codigo_estado AS estado_pago,
        ep2.nombre_estado AS estado_pago_nombre,
        orig.direccion_texto AS direccion_origen,
        dest.direccion_texto AS direccion_destino,
        p.presupuesto_estimado,
        p.costo_real_producto,
        p.tarifa_delivery,
        p.monto_total,
        p.comision_plataforma,
        p.ganancia_conductor,
        p.tiempo_espera_asignacion_min,
        p.tiempo_compra_min,
        p.tiempo_entrega_min,
        p.tiempo_total_min,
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
      ORDER BY t_creacion.fecha_completa DESC
) AS original;

DROP VIEW IF EXISTS v_categorias_populares;
CREATE VIEW v_categorias_populares AS
SELECT codigo_categoria, nombre_categoria, total_pedidos::int AS total_pedidos, tarifa_promedio::float8 AS tarifa_promedio, espera_promedio_min::float8 AS espera_promedio_min, cancelados::int AS cancelados, al_inmueble::int AS al_inmueble
FROM (
    SELECT c.codigo_categoria,
        c.nombre_categoria,
        count(*) AS total_pedidos,
        round(avg(f.tarifa_delivery), 2) AS tarifa_promedio,
        round(avg(f.tiempo_espera_asignacion_min), 1) AS espera_promedio_min,
        count(*) FILTER (WHERE f.fue_cancelado) AS cancelados,
        count(*) FILTER (WHERE f.modalidad_entrega::text = 'AL_INMUEBLE'::text) AS al_inmueble
       FROM fact_pedidos f
         JOIN dim_categorias_encargo c ON c.categoria_key = f.categoria_key
      GROUP BY c.codigo_categoria, c.nombre_categoria
      ORDER BY (count(*)) DESC
) AS original;

DROP VIEW IF EXISTS v_destinatario_resumen;
CREATE VIEW v_destinatario_resumen AS
SELECT destinatario, total_pedidos::int AS total_pedidos, tarifa_promedio::float8 AS tarifa_promedio, espera_promedio_min::float8 AS espera_promedio_min, duracion_promedio_min::float8 AS duracion_promedio_min, cancelados::int AS cancelados
FROM (
    SELECT
            CASE
                WHEN es_para_tercero THEN 'Para otra persona'::text
                ELSE 'Para uno mismo'::text
            END AS destinatario,
        count(*) AS total_pedidos,
        round(avg(tarifa_delivery), 2) AS tarifa_promedio,
        round(avg(tiempo_espera_asignacion_min), 1) AS espera_promedio_min,
        round(avg(tiempo_total_min), 1) AS duracion_promedio_min,
        count(*) FILTER (WHERE fue_cancelado) AS cancelados
       FROM fact_pedidos
      GROUP BY es_para_tercero
      ORDER BY (count(*)) DESC
) AS original;

DROP VIEW IF EXISTS v_flujo_financiero;
CREATE VIEW v_flujo_financiero AS
SELECT fecha_completa, nombre_mes, anio, mes, ingresos_brutos::float8 AS ingresos_brutos, comisiones_plataforma::float8 AS comisiones_plataforma, pagos_conductores::float8 AS pagos_conductores, ingreso_neto::float8 AS ingreso_neto, total_pedidos::int AS total_pedidos, pedidos_completados::int AS pedidos_completados, ticket_promedio::float8 AS ticket_promedio
FROM (
    SELECT t.fecha_completa,
        t.nombre_mes,
        t.anio,
        t.mes,
        sum(p.monto_total) AS ingresos_brutos,
        sum(p.comision_plataforma) AS comisiones_plataforma,
        sum(p.ganancia_conductor) AS pagos_conductores,
        sum(p.comision_plataforma) - 0::numeric AS ingreso_neto,
        count(*) AS total_pedidos,
        count(*) FILTER (WHERE e.categoria::text = 'COMPLETADO'::text) AS pedidos_completados,
        avg(p.monto_total) AS ticket_promedio
       FROM fact_pedidos p
         JOIN dim_tiempo t ON p.tiempo_creacion_key = t.tiempo_key
         JOIN dim_estados_pedido e ON p.estado_pedido_key = e.estado_key
      GROUP BY t.fecha_completa, t.nombre_mes, t.anio, t.mes
      ORDER BY t.fecha_completa DESC
) AS original;

DROP VIEW IF EXISTS v_hora_pico;
CREATE VIEW v_hora_pico AS
SELECT hora, nombre_dia, es_finde, total_pedidos::int AS total_pedidos, promedio_monto::float8 AS promedio_monto, periodo_dia
FROM (
    SELECT t.hora,
        t.nombre_dia,
        t.es_finde,
        count(*) AS total_pedidos,
        avg(p.monto_total) AS promedio_monto,
            CASE
                WHEN t.hora >= 6 AND t.hora <= 11 THEN 'Mañana'::text
                WHEN t.hora >= 12 AND t.hora <= 17 THEN 'Tarde'::text
                WHEN t.hora >= 18 AND t.hora <= 22 THEN 'Noche'::text
                ELSE 'Madrugada'::text
            END AS periodo_dia
       FROM fact_pedidos p
         JOIN dim_tiempo t ON p.tiempo_creacion_key = t.tiempo_key
      GROUP BY t.hora, t.nombre_dia, t.es_finde
      ORDER BY t.hora, t.nombre_dia
) AS original;

DROP VIEW IF EXISTS v_ofertas_resumen;
CREATE VIEW v_ofertas_resumen AS
SELECT anio, mes, nombre_mes, pedidos::int AS pedidos, con_ofertas::int AS con_ofertas, ofertas_promedio::float8 AS ofertas_promedio, con_competencia::int AS con_competencia, con_contraoferta::int AS con_contraoferta, prima_promedio::float8 AS prima_promedio, segundos_primera_oferta::float8 AS segundos_primera_oferta, minutos_hasta_asignar::float8 AS minutos_hasta_asignar
FROM (
    SELECT t.anio,
        t.mes,
        t.nombre_mes,
        count(*) AS pedidos,
        count(*) FILTER (WHERE f.ofertas_recibidas > 0) AS con_ofertas,
        round(avg(f.ofertas_recibidas), 2) AS ofertas_promedio,
        count(*) FILTER (WHERE f.ofertas_recibidas > 1) AS con_competencia,
        count(*) FILTER (WHERE f.fue_contraoferta) AS con_contraoferta,
        round(avg(f.tarifa_delivery - f.precio_publicado) FILTER (WHERE f.precio_publicado IS NOT NULL), 2) AS prima_promedio,
        round(avg(f.segundos_primera_oferta), 0) AS segundos_primera_oferta,
        round(avg(f.tiempo_espera_asignacion_min), 2) AS minutos_hasta_asignar
       FROM fact_pedidos f
         JOIN dim_tiempo t ON t.tiempo_key = f.tiempo_creacion_key
      GROUP BY t.anio, t.mes, t.nombre_mes
      ORDER BY t.anio DESC, t.mes DESC
) AS original;

DROP VIEW IF EXISTS v_rendimiento_conductores;
CREATE VIEW v_rendimiento_conductores AS
SELECT usuario_key, nombre_completo, correo, telefono, total_entregas::int AS total_entregas, entregas_exitosas::int AS entregas_exitosas, entregas_canceladas::int AS entregas_canceladas, promedio_tiempo_entrega::float8 AS promedio_tiempo_entrega, tiempo_minimo, tiempo_maximo, ganancia_total::float8 AS ganancia_total, ganancia_promedio::float8 AS ganancia_promedio, tasa_exito_porcentaje::float8 AS tasa_exito_porcentaje, ultima_fecha_actividad
FROM (
    SELECT u.usuario_key,
        (u.nombres::text || ' '::text) || u.apellidos::text AS nombre_completo,
        u.correo,
        u.telefono,
        count(*) AS total_entregas,
        count(*) FILTER (WHERE e.categoria::text = 'COMPLETADO'::text) AS entregas_exitosas,
        count(*) FILTER (WHERE e.categoria::text = 'CANCELADO'::text) AS entregas_canceladas,
        avg(p.tiempo_total_min) AS promedio_tiempo_entrega,
        min(p.tiempo_total_min) AS tiempo_minimo,
        max(p.tiempo_total_min) AS tiempo_maximo,
        sum(p.ganancia_conductor) AS ganancia_total,
        avg(p.ganancia_conductor) AS ganancia_promedio,
        round(count(*) FILTER (WHERE e.categoria::text = 'COMPLETADO'::text)::numeric / NULLIF(count(*), 0)::numeric * 100::numeric, 2) AS tasa_exito_porcentaje,
        max(t.fecha_completa) AS ultima_fecha_actividad
       FROM fact_pedidos p
         JOIN dim_usuarios u ON p.usuario_key = u.usuario_key
         JOIN dim_estados_pedido e ON p.estado_pedido_key = e.estado_key
         LEFT JOIN dim_tiempo t ON p.tiempo_creacion_key = t.tiempo_key
      WHERE u.rol::text = 'DRIVER'::text
      GROUP BY u.usuario_key, u.nombres, u.apellidos, u.correo, u.telefono
      ORDER BY (count(*)) DESC
) AS original;

DROP VIEW IF EXISTS v_resumen_diario;
CREATE VIEW v_resumen_diario AS
SELECT fecha_completa, nombre_dia, nombre_mes, anio, trimestre, es_finde, total_pedidos::int AS total_pedidos, pedidos_pendientes::int AS pedidos_pendientes, pedidos_en_proceso::int AS pedidos_en_proceso, pedidos_completados::int AS pedidos_completados, pedidos_cancelados::int AS pedidos_cancelados, total_presupuesto::float8 AS total_presupuesto, total_costo_real::float8 AS total_costo_real, total_ventas::float8 AS total_ventas, total_comisiones::float8 AS total_comisiones, total_ganancias_conductores::float8 AS total_ganancias_conductores, promedio_venta::float8 AS promedio_venta, promedio_tiempo_entrega::float8 AS promedio_tiempo_entrega, tasa_exito_porcentaje::float8 AS tasa_exito_porcentaje, total_tarifas::float8 AS total_tarifas
FROM (
    SELECT t.fecha_completa,
        t.nombre_dia,
        t.nombre_mes,
        t.anio,
        t.trimestre,
        t.es_finde,
        count(*) AS total_pedidos,
        count(*) FILTER (WHERE e.categoria::text = 'PENDIENTE'::text) AS pedidos_pendientes,
        count(*) FILTER (WHERE e.categoria::text = 'EN_PROCESO'::text) AS pedidos_en_proceso,
        count(*) FILTER (WHERE e.categoria::text = 'COMPLETADO'::text) AS pedidos_completados,
        count(*) FILTER (WHERE e.categoria::text = 'CANCELADO'::text) AS pedidos_cancelados,
        sum(p.presupuesto_estimado) AS total_presupuesto,
        sum(p.costo_real_producto) AS total_costo_real,
        sum(p.monto_total) AS total_ventas,
        sum(p.comision_plataforma) AS total_comisiones,
        sum(p.ganancia_conductor) AS total_ganancias_conductores,
        avg(p.monto_total) AS promedio_venta,
        avg(p.tiempo_total_min) AS promedio_tiempo_entrega,
        round(count(*) FILTER (WHERE e.categoria::text = 'COMPLETADO'::text)::numeric / NULLIF(count(*), 0)::numeric * 100::numeric, 2) AS tasa_exito_porcentaje,
        sum(p.tarifa_delivery) AS total_tarifas
       FROM fact_pedidos p
         JOIN dim_tiempo t ON p.tiempo_creacion_key = t.tiempo_key
         JOIN dim_estados_pedido e ON p.estado_pedido_key = e.estado_key
      GROUP BY t.fecha_completa, t.nombre_dia, t.nombre_mes, t.anio, t.trimestre, t.es_finde
      ORDER BY t.fecha_completa DESC
) AS original;
