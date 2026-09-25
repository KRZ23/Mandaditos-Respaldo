/**
 * Versión de los documentos legales y plazos que se citan en ellos (ciclo 71).
 *
 * Duplicado a propósito del `config/legal.ts` del backend: la app tiene que
 * poder mostrar y mandar la versión sin preguntarle al servidor —el registro
 * ocurre antes de tener sesión, y un documento que no se puede leer sin red no
 * sirve—. Los dos archivos se cambian juntos.
 */
export const TERMS_VERSION = '2026-09-25'

// ── Quién es el proveedor (ciclo 74) ──
//
// Los documentos decían "Mandaditos SAC" y esa sociedad no existe: el RUC es
// tipo 10, de persona natural con negocio. Se separa la marca, que no depende
// de la forma jurídica, de la identificación legal, que sí.
//
// Espejo de `backend/src/config/legal.ts`. Los dos se cambian juntos.

/** La marca. */
export const NOMBRE_COMERCIAL = 'Mandaditos'

export const RUC = '10754611915'

/**
 * Apellidos y nombres tal como figuran en SUNAT.
 *
 * En un RUC tipo 10 la "razón social" ES el nombre del titular. Se lee de
 * `EXPO_PUBLIC_LEGAL_NAME` para no dejar un dato personal escrito en el
 * repositorio; queda dentro del bundle igual, como corresponde a un documento
 * legal que el usuario tiene derecho a leer sin red.
 *
 * **Hay que definirla antes de publicar.**
 */
export const RAZON_SOCIAL = process.env.EXPO_PUBLIC_LEGAL_NAME ?? ''

/**
 * Domicilio fiscal del titular según SUNAT (ciclo 77). Espejo de `LEGAL_ADDRESS`
 * (backend) y `VITE_LEGAL_ADDRESS` (landing): las tres dicen lo mismo.
 */
export const DOMICILIO_FISCAL = process.env.EXPO_PUBLIC_LEGAL_ADDRESS ?? ''

export const SOPORTE_EMAIL = 'soporte.mandaditos@codigma.pe'

/**
 * Página del Libro de Reclamaciones en la landing (ciclo 77), p. ej.
 * `https://mandaditos.pe/#/reclamaciones`. Vacía = el texto se muestra sin enlace.
 */
export const LIBRO_URL = process.env.EXPO_PUBLIC_LIBRO_URL ?? ''

/** La línea que identifica al proveedor en los documentos legales. */
export function identificacionLegal(): string {
  return RAZON_SOCIAL
    ? `${NOMBRE_COMERCIAL}, servicio de ${RAZON_SOCIAL} (RUC ${RUC})`
    : `${NOMBRE_COMERCIAL} (RUC ${RUC})`
}

/** Lo borra `fn_purgar_gps_history(30)` en la base, no la app. */
export const DIAS_DE_RASTRO_GPS = 30

/** Lo borra `fn_purgar_chat(7)` en la base. */
export const DIAS_DE_CHAT = 7
