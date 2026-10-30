import React from 'react'
import { View, Text, Modal, Pressable, TouchableOpacity, StyleSheet, ScrollView } from 'react-native'
import { Colors } from '../theme/colors'
import { typography, radius, clayShadow } from '../theme/claymorphism'
import { useDialogoStore, cerrarDialogo } from '../store/dialogoStore'

/** El diálogo de `confirmar()` / `avisar()` (ciclo 81). Uno solo, en la raíz. */
export function DialogoHost() {
  const actual = useDialogoStore((s) => s.actual)
  if (!actual) return null
  const { titulo, mensaje, aceptar, cancelar, destructivo, cerrable } = actual.opciones

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => cerrable && cerrarDialogo(false)}>
      <Pressable accessible={false} style={styles.overlay} onPress={() => cerrable && cerrarDialogo(false)}>
        <Pressable accessible={false} style={[styles.caja, clayShadow]} onPress={() => {}}>
          <Text style={styles.titulo}>{titulo}</Text>
          <ScrollView style={styles.cuerpo} contentContainerStyle={{ flexGrow: 0 }}>
            <Text style={styles.mensaje}>{mensaje}</Text>
          </ScrollView>
          <View style={styles.botones}>
            {cancelar ? (
              <TouchableOpacity accessibilityRole="button" style={[styles.boton, styles.secundario]} onPress={() => cerrarDialogo(false)}>
                <Text style={styles.secundarioTexto}>{cancelar}</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity accessibilityRole="button"
              style={[styles.boton, destructivo ? styles.peligro : styles.primario]}
              onPress={() => cerrarDialogo(true)}
            >
              <Text style={styles.primarioTexto}>{aceptar}</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(45,27,78,0.35)',
    justifyContent: 'center',
    padding: 24,
  },
  caja: { backgroundColor: Colors.surface, borderRadius: radius.xl, padding: 20, gap: 10, maxHeight: '80%' },
  titulo: { ...typography.title, color: Colors.textPrimary },
  cuerpo: { flexGrow: 0 },
  mensaje: { ...typography.body, color: Colors.textSecondary },
  botones: { flexDirection: 'row', gap: 10, marginTop: 8 },
  boton: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 13, borderRadius: radius.md },
  secundario: { backgroundColor: Colors.background },
  secundarioTexto: { ...typography.bodyBold, color: Colors.textSecondary },
  primario: { backgroundColor: Colors.primary },
  peligro: { backgroundColor: Colors.error },
  primarioTexto: { ...typography.bodyBold, color: '#FFF', textAlign: 'center' },
})
