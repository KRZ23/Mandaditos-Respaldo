import React, { useEffect, useState } from 'react'
import { Switch, Text, View } from 'react-native'
import { notificationPrefsService } from '../../services'
import {
  PREFERENCIAS_POR_DEFECTO,
  preferenciasLocales,
  type PreferenciasNotificacion,
} from '../../services/notificationPrefsService'
import { notifyError } from '../../utils/errorMessage'
import { Colors } from '../../theme/colors'
import { IconTile, perfilStyles as styles } from './PerfilUi'

// ============================================================
// Preferencias de notificaciones (2026-11-15, plan 99)
// ============================================================
// Todo prendido por defecto. Los avisos de pedidos y de la cuenta no aparecen:
// no se pueden apagar, porque sin ellos un pedido queda a ciegas.

const FILAS: Array<{ clave: keyof PreferenciasNotificacion; titulo: string; icono: 'chatbubbles-outline' | 'alarm-outline' | 'pricetags-outline' }> = [
  { clave: 'chat', titulo: 'Mensajes del chat', icono: 'chatbubbles-outline' },
  { clave: 'recordatorios', titulo: 'Recordatorios', icono: 'alarm-outline' },
  { clave: 'promociones', titulo: 'Promociones y ofertas', icono: 'pricetags-outline' },
]

export function NotificacionesCard() {
  const [prefs, setPrefs] = useState<PreferenciasNotificacion>(PREFERENCIAS_POR_DEFECTO)

  useEffect(() => {
    let vivo = true
    preferenciasLocales().then((p) => vivo && setPrefs(p))
    notificationPrefsService
      .obtener()
      .then((p) => vivo && setPrefs(p))
      .catch(() => {})
    return () => {
      vivo = false
    }
  }, [])

  const cambiar = async (clave: keyof PreferenciasNotificacion, valor: boolean) => {
    const antes = prefs
    setPrefs({ ...prefs, [clave]: valor })
    try {
      setPrefs(await notificationPrefsService.cambiar({ [clave]: valor }))
    } catch (err) {
      setPrefs(antes)
      notifyError(err, 'No se pudo guardar el cambio')
    }
  }

  return (
    <>
      <Text style={styles.seccion}>Notificaciones</Text>
      <View style={styles.card}>
        {FILAS.map((f, i) => (
          <React.Fragment key={f.clave}>
            {i > 0 ? <View style={styles.divisor} /> : null}
            <View style={styles.row}>
              <IconTile name={f.icono} />
              <Text style={[styles.rowValue, styles.flex]}>{f.titulo}</Text>
              <Switch
                value={prefs[f.clave]}
                onValueChange={(v) => void cambiar(f.clave, v)}
                accessibilityLabel={f.titulo}
                trackColor={{ true: Colors.primary, false: Colors.border }}
                thumbColor={Colors.white}
              />
            </View>
          </React.Fragment>
        ))}
        <View style={styles.divisor} />
        <View style={styles.row}>
          <IconTile name="notifications-outline" tone="brand" />
          <Text style={[styles.rowLabel, styles.flex]}>
            Los avisos de tus pedidos y de tu cuenta siempre llegan.
          </Text>
        </View>
      </View>
    </>
  )
}
