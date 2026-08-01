// Polyfill de crypto para Hermes/Expo Go: expone crypto.getRandomValues
// (requerido por @noble/ciphers) usando getRandomBytes de expo-crypto.
// SDK 56: getRandomBytes es síncrono y retorna Uint8Array. Módulo de
// efectos secundarios — no exporta nada.

import { getRandomBytes } from 'expo-crypto'

if (typeof globalThis.crypto?.getRandomValues !== 'function') {
  ;(globalThis as any).crypto = {
    ...(globalThis as any).crypto,
    getRandomValues: (array: Uint8Array) => {
      getRandomBytes(array.length).forEach((byte, i) => {
        array[i] = byte
      })
      return array
    },
  }
}
