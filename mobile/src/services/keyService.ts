// Gestión de la clave E2EE por usuario (Ciclo 15, Parte 2).
// Privada en expo-secure-store (Keychain / Android Keystore). Pública publicada
// en el backend vía PUT /auth/public-key tras login/register/restore.

import * as SecureStore from 'expo-secure-store'
import { generateKeyPair, getPublicKeyFromPrivate } from '../lib/e2ee'
import { apiService } from './index'

const PRIVATE_KEY_STORE_KEY = 'mandaditos_e2ee_private_key'

// Genera el par X25519 en el primer uso (primer login tras la actualización).
export async function getOrCreateKeyPair(): Promise<{ privateKeyHex: string; publicKeyHex: string }> {
  const existing = await SecureStore.getItemAsync(PRIVATE_KEY_STORE_KEY)
  if (existing) {
    return { privateKeyHex: existing, publicKeyHex: getPublicKeyFromPrivate(existing) }
  }

  const pair = generateKeyPair()
  await SecureStore.setItemAsync(PRIVATE_KEY_STORE_KEY, pair.privateKeyHex, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  })
  return pair
}

export async function getPrivateKeyHex(): Promise<string | null> {
  return SecureStore.getItemAsync(PRIVATE_KEY_STORE_KEY)
}

// Publica la clave pública en el servidor. Nunca falla hacia el usuario: si el
// network se cae, el chat simplemente no estará disponible hasta el próximo login.
export async function publishPublicKey(): Promise<void> {
  try {
    const { publicKeyHex } = await getOrCreateKeyPair()
    await apiService.put('/auth/public-key', { publicKey: publicKeyHex })
  } catch (err) {
    console.warn('[KeyService] publish failed:', err)
  }
}

// Clave pública de la contraparte. 404 si no comparten pedido activo o si el
// usuario aún no publicó clave.
export async function getPublicKey(userId: string): Promise<string | null> {
  try {
    const res = await apiService.get<{ publicKey: string | null }>(`/users/${userId}/public-key`)
    return res.publicKey
  } catch {
    return null
  }
}
