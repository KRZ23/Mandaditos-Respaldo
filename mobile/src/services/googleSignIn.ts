import { Platform } from 'react-native'

/**
 * "Continuar con Google" (plan 90).
 *
 * Abre el selector de cuentas de Google del teléfono (Credential Manager en
 * Android) y devuelve el idToken, que el backend verifica en `POST /auth/google`.
 * La app no decide nada con lo que trae el token: solo lo entrega.
 *
 * El módulo es nativo: no existe en Expo Go ni en la web, y exige rebuild del
 * dev-client. Por eso se carga con `require` dentro de las funciones y nunca
 * al importar este archivo.
 */

const WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() ?? ''

/** Por qué no se pudo. La pantalla elige el texto y el color con esto. */
export type MotivoFalloGoogle = 'play_services' | 'configuracion' | 'fallo'

export class GoogleSignInFallo extends Error {
  constructor(
    public readonly motivo: MotivoFalloGoogle,
    message: string,
  ) {
    super(message)
  }
}

type Modulo = typeof import('react-native-nitro-google-signin')

let modulo: Modulo | null = null
let configurado = false

function cargar(): Modulo {
  if (!modulo) {
    modulo = require('react-native-nitro-google-signin') as Modulo
  }
  if (!configurado) {
    // Se pasa el Web Client ID explícito y no 'autoDetect': el
    // google-services.json actual no trae `oauth_client`, y con autoDetect el
    // botón fallaría hasta regenerarlo.
    modulo.GoogleOneTapSignIn.configure({ webClientId: WEB_CLIENT_ID })
    configurado = true
  }
  return modulo
}

/**
 * ¿Mostrar el botón? Solo en Android/iOS y con el client ID en la build. Sin
 * él, el botón compilaría y fallaría al tocarlo: mejor no ofrecerlo.
 */
export function googleDisponible(): boolean {
  return Platform.OS !== 'web' && WEB_CLIENT_ID.length > 0
}

/**
 * Muestra el selector de cuentas y devuelve el idToken, o `null` si la
 * persona lo cerró (cancelar no es un error y no se avisa nada).
 *
 * `presentExplicitSignIn` y no el One Tap silencioso: el pedido es que la
 * persona ELIJA la cuenta. El silencioso puede entrar con la última usada sin
 * preguntar, y en un teléfono compartido eso es entrar con la cuenta de otro.
 */
export async function pedirIdTokenGoogle(): Promise<string | null> {
  const { GoogleOneTapSignIn, isSuccessResponse, isCancelledResponse, isErrorWithCode, statusCodes } = cargar()
  try {
    await GoogleOneTapSignIn.checkPlayServices()
    const respuesta = await GoogleOneTapSignIn.presentExplicitSignIn()
    if (isCancelledResponse(respuesta)) return null
    if (isSuccessResponse(respuesta) && respuesta.data.idToken) return respuesta.data.idToken
    throw new GoogleSignInFallo('fallo', 'Google no devolvió la cuenta elegida.')
  } catch (err) {
    if (err instanceof GoogleSignInFallo) throw err
    if (isErrorWithCode(err)) {
      switch (err.code) {
        case statusCodes.SIGN_IN_CANCELLED:
          return null
        case statusCodes.PLAY_SERVICES_NOT_AVAILABLE:
          throw new GoogleSignInFallo(
            'play_services',
            'Actualiza Google Play Services para entrar con Google, o entra con tu correo.',
          )
        case statusCodes.DEVELOPER_ERROR:
          // SHA-1 o client ID mal registrados en Google Cloud: no es culpa de
          // quien toca el botón, y no hay nada que pueda hacer. Queda en el log.
          console.error('[Google] DEVELOPER_ERROR: revisar SHA-1 y client IDs en Google Cloud')
          throw new GoogleSignInFallo('configuracion', 'El inicio con Google no está disponible ahora. Entra con tu correo.')
      }
    }
    throw new GoogleSignInFallo('fallo', 'No se pudo abrir Google. Inténtalo de nuevo.')
  }
}

/**
 * Al cerrar sesión en la app: que la próxima vez vuelva a preguntar la cuenta.
 * No toca la sesión de Google del teléfono.
 */
export async function olvidarCuentaGoogle(): Promise<void> {
  if (!googleDisponible() || !modulo) return
  await modulo.GoogleOneTapSignIn.signOut().catch(() => {})
}
