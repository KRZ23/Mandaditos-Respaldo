/**
 * Versión de los documentos legales y plazos que se citan en ellos (ciclo 71).
 *
 * Duplicado a propósito del `config/legal.ts` del backend: la app tiene que
 * poder mostrar y mandar la versión sin preguntarle al servidor —el registro
 * ocurre antes de tener sesión, y un documento que no se puede leer sin red no
 * sirve—. Los dos archivos se cambian juntos.
 */
export const TERMS_VERSION = '2026-09-21'

/** Lo borra `fn_purgar_gps_history(30)` en la base, no la app. */
export const DIAS_DE_RASTRO_GPS = 30

/** Lo borra `fn_purgar_chat(7)` en la base. */
export const DIAS_DE_CHAT = 7
