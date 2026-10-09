import * as SecureStore from 'expo-secure-store'
import AsyncStorage from '@react-native-async-storage/async-storage'

/**
 * Dónde viven los tokens de sesión (ciclo 80).
 *
 * Antes iban en AsyncStorage, que es un archivo sin cifrar: en un teléfono
 * rooteado o con un backup se podía leer el refresh y usarlo hasta 30 días.
 * Ahora van en SecureStore (Android Keystore / Keychain), igual que la clave
 * privada del chat (`keyService`).
 *
 * Es el único sitio que lee o escribe los tokens: `authStore`, la tarea de
 * ubicación en segundo plano y quien venga después pasan por acá.
 */

/** Las mismas claves que se usaban en AsyncStorage, para poder migrarlas. */
const ACCESS_KEY = 'mandaditos_token'
const REFRESH_KEY = 'mandaditos_refresh_token'

/**
 * `AFTER_FIRST_UNLOCK`: la tarea de ubicación corre con la pantalla bloqueada.
 * Con el valor por defecto (`WHEN_UNLOCKED`), en iOS no podría leer el token
 * en ese momento. En Android no cambia nada.
 */
const OPCIONES: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
}

export interface StoredTokens {
  token: string | null
  refreshToken: string | null
}

let migracion: Promise<void> | null = null

/**
 * Pasa la sesión de AsyncStorage a SecureStore una sola vez.
 *
 * Quien actualiza la app no debe perder la sesión. Primero se escribe en
 * SecureStore y recién después se borra de AsyncStorage: si la app se cierra
 * a la mitad, en el próximo arranque se repite y no se pierde nada.
 */
function migrarDesdeAsyncStorage(): Promise<void> {
  if (!migracion) {
    migracion = (async () => {
      const [[, viejoAcceso], [, viejoRefresh]] = await AsyncStorage.multiGet([
        ACCESS_KEY,
        REFRESH_KEY,
      ])
      if (!viejoAcceso && !viejoRefresh) return

      // Si SecureStore ya tiene un refresh, es más nuevo que el de AsyncStorage
      // (lo escribió esta versión): no se pisa.
      const actual = await SecureStore.getItemAsync(REFRESH_KEY, OPCIONES)
      if (!actual) {
        if (viejoAcceso) await SecureStore.setItemAsync(ACCESS_KEY, viejoAcceso, OPCIONES)
        if (viejoRefresh) await SecureStore.setItemAsync(REFRESH_KEY, viejoRefresh, OPCIONES)
      }
      await AsyncStorage.multiRemove([ACCESS_KEY, REFRESH_KEY])
    })().catch((err) => {
      // Se reintenta en la próxima lectura en vez de dejar la promesa fallida.
      migracion = null
      throw err
    })
  }
  return migracion
}

export async function getTokens(): Promise<StoredTokens> {
  await migrarDesdeAsyncStorage()
  const [token, refreshToken] = await Promise.all([
    SecureStore.getItemAsync(ACCESS_KEY, OPCIONES),
    SecureStore.getItemAsync(REFRESH_KEY, OPCIONES),
  ])
  return { token, refreshToken }
}

export async function setTokens(token: string, refreshToken: string): Promise<void> {
  await Promise.all([
    SecureStore.setItemAsync(ACCESS_KEY, token, OPCIONES),
    SecureStore.setItemAsync(REFRESH_KEY, refreshToken, OPCIONES),
  ])
}

export async function clearTokens(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(ACCESS_KEY, OPCIONES),
    SecureStore.deleteItemAsync(REFRESH_KEY, OPCIONES),
    // Por si la migración no llegó a correr (logout sin haber leído nunca).
    AsyncStorage.multiRemove([ACCESS_KEY, REFRESH_KEY]),
  ])
}
