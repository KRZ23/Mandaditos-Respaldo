import { Linking, Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { confirmar } from '../store/dialogoStore'

/**
 * Aviso de ahorro de batería para el repartidor (2026-12-01).
 *
 * En muchos Android (Xiaomi, Huawei, Samsung, Oppo…) el ahorro de batería mata
 * el servicio de ubicación al apagar la pantalla un rato o al cerrar la app
 * desde recientes, aunque sea un servicio en primer plano. Desde el 2026-12-01
 * eso ya no lo saca de línea (lo decide su turno), pero durante una entrega el
 * cliente deja de verlo moverse y no entra en las sugerencias de traspaso.
 *
 * Saber si la app ya está exenta exige un módulo nativo, así que el aviso sale
 * **una sola vez** por teléfono, al ponerse en línea. Se abren los ajustes de
 * optimización de batería (la lista de apps) y no el diálogo directo
 * `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`: ese pide un permiso en el manifiesto
 * —build nueva— y Google Play lo restringe a casos puntuales.
 */
const AVISO_MOSTRADO_KEY = 'mandaditos_aviso_bateria_mostrado'

export async function avisarOptimizacionBateria(): Promise<void> {
  if (Platform.OS !== 'android') return
  const mostrado = await AsyncStorage.getItem(AVISO_MOSTRADO_KEY).catch(() => null)
  if (mostrado) return
  await AsyncStorage.setItem(AVISO_MOSTRADO_KEY, '1').catch(() => {})

  const abrir = await confirmar({
    titulo: 'Que no te saque de línea',
    mensaje:
      'Algunos teléfonos cortan la ubicación para ahorrar batería cuando apagas la pantalla o cierras la app: el cliente deja de verte en el mapa y pueden llegarte tarde los mandados.\n\nEn Ajustes, busca Mandaditos y elige "No optimizar" o "Sin restricciones".\n\nEn Xiaomi, Redmi o POCO activa también "Inicio automático" (Ajustes → Apps → Mandaditos).',
    aceptar: 'Abrir Ajustes',
    cancelar: 'Ahora no',
  })
  if (!abrir) return

  try {
    await Linking.sendIntent('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS')
  } catch {
    // Hay fabricantes sin esa pantalla: la ficha de la app tiene "Batería".
    await Linking.openSettings().catch(() => {})
  }
}
