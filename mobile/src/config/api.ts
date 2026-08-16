/**
 * Única fuente de la URL del backend.
 *
 * Antes vivía copiada en cuatro sitios (services/index, orderService,
 * attachmentService y DocumentosScreen), cada uno con su propio fallback
 * `http://192.168.1.8:3000`; acá se resuelve una sola vez y todos importan
 * de este módulo.
 *
 * El fallback de la LAN es para desarrollo y para el despliegue local del
 * piloto, que corre el backend en un IP privado por HTTP. En un build de
 * producción se exige `EXPO_PUBLIC_API_URL`: sin ella la app hablaría con un
 * IP privado en claro y las credenciales viajarían sin cifrar.
 */
const FALLBACK_LOCAL = 'http://192.168.1.8:3000'

function resolverURL(): string {
  const desdeEnv = process.env.EXPO_PUBLIC_API_URL?.trim()
  if (desdeEnv) return desdeEnv.replace(/\/+$/, '')
  if (__DEV__) return FALLBACK_LOCAL
  throw new Error(
    'EXPO_PUBLIC_API_URL no está definida. Pónla en mobile/.env apuntando a tu backend (https en producción).',
  )
}

export const API_BASE_URL = resolverURL()
