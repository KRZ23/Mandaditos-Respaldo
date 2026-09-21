// ============================================================
// Versión de los documentos legales (ciclo 71)
// ============================================================
// Una sola constante para los dos lados: la app la manda al registrar y el
// servidor la guarda en `users.terms_version`. Cuando cambien los términos se
// sube acá, y ahí se sabe exactamente quién aceptó la versión vieja.
//
// Fecha y no número: es lo que se muestra como "Última actualización" en el
// documento, y tener dos identificadores para lo mismo es pedir que se
// desincronicen.

export const TERMS_VERSION = process.env.TERMS_VERSION ?? '2026-09-21'

/**
 * Cuánto se conserva el rastro de ubicación de los repartidores.
 *
 * NO lo aplica Node: lo borra `fn_purgar_gps_history(30)`, un trabajo de
 * `pg_cron` que corre todos los días a las 03:30 UTC desde el ciclo 37. Vive
 * acá para que las páginas legales digan el mismo número que la base ejecuta —
 * prometer un plazo y guardar otro es peor que no decir nada.
 *
 * Si se cambia el número hay que cambiar también el `cron.job`: el plazo real
 * es el de la base, no el de esta constante.
 */
export const DIAS_DE_RASTRO_GPS = 30

/** Días que sobreviven los mensajes del chat tras cerrarse el pedido. */
export const DIAS_DE_CHAT = 7
