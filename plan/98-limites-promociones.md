# Límites de promociones (local, sin publicar)

- Migración 98 conserva LEGACY para reglas anteriores. API crea APPLICATIONS, 1 por pedido y 1 por cliente por defecto; null es ilimitado.
- Uso = grupo NxM del mismo producto, unidad descontada o pedido completo. El límite se comparte entre líneas y entre productos de categoría. Si varias variantes forman un grupo, las unidades gratuitas son las más económicas.
- Cupos se serializan por promoción, en orden de id, antes de leer consumo y calcular checkout. Preview solo lee; expectedFoodTotal impide continuar con otro importe.
- Catálogo personalizado al cliente; sin cupo no se anuncia como beneficiario. No se cachean precios personales entre sesiones.
- Reservas en promo_redemptions. Vista promo_usage cuenta uses, sin released_at, y conserva pagos históricos aun reembolsados. No se devuelve automáticamente el beneficio tras reembolso.
- Vencimiento libera sin perder unidades históricas; restaura idempotente con snapshot y usos exactos. Un intento MP iniciado de las reglas nuevas mantiene cupo mientras no tenga resolución; no se interpreta ausencia de webhook como impago. Un pago tardío excepcional se honra y se registra en logs, puede superar cupo si ya había sido liberado tras fallo definitivo: nunca se ignora dinero recibido.
- Promociones existentes no se convierten: se crea nueva y se pausa anterior explícitamente. Tipo/alcance/objetivo de nuevas con usos no se modifica.
- Panel: tres controles, null para quitar, contadores reservados/consumidos, condiciones. Spec 009 en repo del panel.
- No hay build nativa; requiere backend/migración antes de app. No publicar hasta autorización.
