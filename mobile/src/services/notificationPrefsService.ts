import AsyncStorage from '@react-native-async-storage/async-storage'
import type { ApiService } from './api'

/** Lo que la persona puede apagar. Los avisos de pedidos y de la cuenta, no. */
export interface PreferenciasNotificacion {
  chat: boolean
  recordatorios: boolean
  promociones: boolean
}

export const PREFERENCIAS_POR_DEFECTO: PreferenciasNotificacion = { chat: true, recordatorios: true, promociones: true }

/** Copia local: el recordatorio de carrito se agenda en el teléfono y necesita saberlo sin red. */
const CLAVE_LOCAL = 'mandaditos:prefs-notificaciones'

export async function preferenciasLocales(): Promise<PreferenciasNotificacion> {
  try {
    const crudo = await AsyncStorage.getItem(CLAVE_LOCAL)
    return crudo ? { ...PREFERENCIAS_POR_DEFECTO, ...JSON.parse(crudo) } : PREFERENCIAS_POR_DEFECTO
  } catch {
    return PREFERENCIAS_POR_DEFECTO
  }
}

async function guardarLocal(p: PreferenciasNotificacion): Promise<void> {
  try {
    await AsyncStorage.setItem(CLAVE_LOCAL, JSON.stringify(p))
  } catch {
    // Sin almacenamiento: el servidor sigue siendo la fuente.
  }
}

export class NotificationPrefsService {
  constructor(private api: ApiService) {}

  async obtener(): Promise<PreferenciasNotificacion> {
    const p = await this.api.get<PreferenciasNotificacion>('/me/notification-preferences')
    await guardarLocal(p)
    return p
  }

  async cambiar(cambios: Partial<PreferenciasNotificacion>): Promise<PreferenciasNotificacion> {
    const p = await this.api.put<PreferenciasNotificacion>('/me/notification-preferences', cambios)
    await guardarLocal(p)
    return p
  }
}
