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

export const TERMS_VERSION = process.env.TERMS_VERSION ?? '2026-09-25'

// ── Quién es el proveedor ──
//
// Ciclo 74. Hasta acá los documentos decían "Mandaditos SAC", y esa sociedad
// no existe: el RUC es tipo 10, de persona natural con negocio. Afirmar una
// forma societaria que no se tiene es declarar mal quién es el proveedor, y es
// lo primero que mira Indecopi en un reclamo.
//
// Se separan las dos cosas que estaban mezcladas: la marca, que no depende de
// la forma jurídica, y la identificación legal, que sí. El día que exista la
// S.A.C. cambia `LEGAL_NAME` y el RUC, y nada más.

/** La marca. Va en todo el producto. */
export const NOMBRE_COMERCIAL = 'Mandaditos'

export const RUC = process.env.LEGAL_RUC ?? '10754611915'

/**
 * Apellidos y nombres tal como figuran en SUNAT.
 *
 * En un RUC tipo 10 la "razón social" ES el nombre de la persona. Va por
 * variable de entorno y no escrito acá a propósito: es un dato personal del
 * titular y no tiene por qué vivir en el repositorio.
 *
 * **Hay que definirla antes de publicar.** Sin ella los documentos legales
 * identifican al proveedor solo por RUC, que es menos de lo que corresponde.
 */
export const RAZON_SOCIAL = process.env.LEGAL_NAME ?? ''

/**
 * Domicilio fiscal del titular, tal como figura en SUNAT (ciclo 77).
 *
 * Lo pide la identificación del proveedor en los términos y en el Libro de
 * Reclamaciones. Va por variable por lo mismo que `RAZON_SOCIAL`: es un dato
 * personal del titular. Espejo de `EXPO_PUBLIC_LEGAL_ADDRESS` (app) y
 * `VITE_LEGAL_ADDRESS` (landing); las tres dicen lo mismo.
 */
export const DOMICILIO_FISCAL = process.env.LEGAL_ADDRESS ?? ''

/** La línea que identifica al proveedor en los documentos legales. */
export function identificacionLegal(): string {
  return RAZON_SOCIAL
    ? `${NOMBRE_COMERCIAL}, servicio de ${RAZON_SOCIAL} · RUC ${RUC}`
    : `${NOMBRE_COMERCIAL} · RUC ${RUC}`
}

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

// ── Copias de seguridad (plan de backups, APF3) ──
//
// Igual que `DIAS_DE_RASTRO_GPS`: el plazo real lo ejecuta otra pieza —las
// reglas de ciclo de vida del bucket de R2— y esta constante solo existe para
// que la política de privacidad diga el mismo número. Si se cambia una, hay
// que cambiar la otra.

/**
 * Cuánto vive la copia más vieja de la base de datos: el dump mensual
 * (`mensual/`, 90 días). Un dato que se borra de la base puede seguir cifrado
 * en una copia hasta ese plazo.
 */
export const DIAS_COPIA_BASE = 90

/**
 * Cuánto sigue un archivo subido (foto, documento) en la copia después de
 * borrarse del servidor. Se mueve a `uploads-eliminados/` y la regla de ese
 * prefijo lo borra a los 30 días. Es lo que mantiene cierta la promesa de
 * "al borrar tu cuenta desaparece", con un plazo dicho en vez de un "para siempre".
 */
export const DIAS_COPIA_ARCHIVOS_ELIMINADOS = 30
