import React from 'react'
import { View, Text, Modal, Pressable, TouchableOpacity, StyleSheet, Switch } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { NAV_APPS, type NavApp } from '../utils/externalNavigation'
import { Colors } from '../theme/colors'
import { typography, radius } from '../theme/claymorphism'

/**
 * ¿Con qué app navegar? (ciclo 40)
 *
 * Solo aparece **la primera vez**: un repartidor usa siempre la misma app, y
 * preguntárselo en cada entrega sería un toque de más en el momento en que
 * menos ganas tiene de tocar la pantalla.
 *
 * Las dos opciones se muestran siempre, sin comprobar si están instaladas.
 * Detectarlo en Android 11+ exige declarar `queries` en el manifest —config
 * plugin y rebuild— y a cambio de eso, el enlace universal ya resuelve el caso:
 * si la app no está, abre su web. Un rodeo, no un callejón.
 */

interface NavAppSheetProps {
  visible: boolean
  onClose: () => void
  onSelect: (app: NavApp, recordar: boolean) => void
}

export const NavAppSheet = ({ visible, onClose, onSelect }: NavAppSheetProps) => {
  const insets = useSafeAreaInsets()
  const [recordar, setRecordar] = React.useState(true)

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessible={false} style={styles.overlay} onPress={onClose}>
        <Pressable accessible={false} style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]} onPress={() => {}}>
          <View style={styles.handle} />
          <Text style={styles.title}>¿Con qué app navegas?</Text>

          {NAV_APPS.map((app) => (
            <TouchableOpacity accessibilityRole="button"
              key={app.id}
              style={styles.opcion}
              onPress={() => onSelect(app.id, recordar)}
            >
              <Ionicons name={app.icon as never} size={22} color={Colors.primary} />
              <Text style={styles.opcionTexto}>{app.label}</Text>
              <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
            </TouchableOpacity>
          ))}

          <View style={styles.recordarFila}>
            <Text style={styles.recordarTexto}>Usar siempre la que elija</Text>
            <Switch
              value={recordar}
              onValueChange={setRecordar}
              trackColor={{ true: Colors.primary }}
            />
          </View>
          <Text style={styles.nota}>Puedes cambiarla desde tu perfil.</Text>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 10,
  },
  handle: {
    alignSelf: 'center',
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.border,
    marginBottom: 8,
  },
  title: { ...typography.title, color: Colors.textPrimary, marginBottom: 4 },
  opcion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: Colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  opcionTexto: { ...typography.body, color: Colors.textPrimary, flex: 1 },
  recordarFila: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  recordarTexto: { ...typography.body, color: Colors.textPrimary },
  nota: { ...typography.small, color: Colors.textSecondary },
})
