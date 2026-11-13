import React from 'react'
import { View, Text, Image, TouchableOpacity, ActivityIndicator, StyleSheet, Modal } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { bajarFotoDescifrada } from '../../services/attachmentService'
import { useAuthStore } from '../../store/authStore'
import type { AttachmentRef } from '../../lib/e2ee'
import { Colors } from '../../theme/colors'
import { typography, radius } from '../../theme/claymorphism'

/**
 * Una foto dentro del chat (ciclo 41).
 *
 * Llega como una referencia cifrada, no como una imagen: hay que bajar el blob
 * y descifrarlo antes de poder pintar nada. Por eso tiene estado de carga —en
 * una moto con mala señal, una imagen que tarda sin decir nada parece un fallo
 * de la app— y por eso puede fallar de formas que un `<Image>` normal no.
 */

interface PhotoBubbleProps {
  refAdjunto: AttachmentRef
  orderId: string
  isMine: boolean
}

export const PhotoBubble = ({ refAdjunto, orderId, isMine }: PhotoBubbleProps) => {
  const insets = useSafeAreaInsets()
  const token = useAuthStore((s) => s.token)
  // Sin atajo para el emisor: la foto que acaba de mandar también se baja y se
  // descifra. Es una descarga de más, y a cambio se comprueba de verdad que lo
  // que subió se puede recuperar — si el cifrado o la subida fallaran, quien lo
  // envió lo vería en el acto en lugar de enterarse por el otro.
  const [uri, setUri] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [ampliada, setAmpliada] = React.useState(false)

  React.useEffect(() => {
    if (uri || !token) return
    let cancelado = false

    bajarFotoDescifrada({ ref: refAdjunto, orderId, token })
      .then((local) => {
        if (!cancelado) setUri(local)
      })
      .catch((err) => {
        if (cancelado) return
        // Distinguir el fallo de red del de cifrado importa: uno se reintenta y
        // el otro no tiene arreglo desde este teléfono.
        setError(
          err instanceof Error && err.message.includes('no es una imagen')
            ? 'El archivo recibido no es una imagen'
            : 'No se pudo abrir la foto',
        )
      })

    return () => {
      cancelado = true
    }
  }, [refAdjunto.id, orderId, token, uri])

  if (error) {
    return (
      <View style={[styles.marco, styles.marcoError, isMine ? styles.mia : styles.suya]}>
        <Ionicons name="alert-circle-outline" size={20} color={Colors.error} />
        <Text style={styles.errorTexto}>{error}</Text>
      </View>
    )
  }

  if (!uri) {
    return (
      <View style={[styles.marco, styles.marcoCargando, isMine ? styles.mia : styles.suya]}>
        <ActivityIndicator size="small" color={Colors.textSecondary} />
        <Text style={styles.cargandoTexto}>Descifrando foto…</Text>
      </View>
    )
  }

  return (
    <>
      <TouchableOpacity accessibilityRole="button"
        style={[styles.marco, isMine ? styles.mia : styles.suya]}
        onPress={() => setAmpliada(true)}
        activeOpacity={0.85}
      >
        <Image source={{ uri }} style={styles.foto} resizeMode="cover" />
        {/* Ciclo 19 fase 7: distinguir la prueba de recojo de una foto
            cualquiera es todo el valor que tiene marcarla. El servidor no sabe
            cuál es cuál — la marca viaja dentro del sobre cifrado. */}
        {refAdjunto.proof && (
          <View style={styles.etiquetaPrueba}>
            <Ionicons name="cube" size={12} color={Colors.white} />
            <Text style={styles.etiquetaTexto}>Foto del encargo</Text>
          </View>
        )}
      </TouchableOpacity>

      <Modal visible={ampliada} animationType="fade" onRequestClose={() => setAmpliada(false)}>
        <View style={[styles.visor, { paddingTop: insets.top + 12 }]}>
          <TouchableOpacity accessibilityLabel="Cerrar foto" accessibilityRole="button" style={styles.cerrar} onPress={() => setAmpliada(false)}>
            <Ionicons name="close" size={26} color={Colors.white} />
          </TouchableOpacity>
          <Image source={{ uri }} style={styles.fotoGrande} resizeMode="contain" />
        </View>
      </Modal>
    </>
  )
}

const styles = StyleSheet.create({
  marco: {
    borderRadius: radius.md,
    overflow: 'hidden',
    marginVertical: 2,
    maxWidth: '78%',
  },
  mia: { alignSelf: 'flex-end' },
  suya: { alignSelf: 'flex-start' },
  foto: { width: 220, height: 220, backgroundColor: Colors.surface },
  etiquetaPrueba: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.overlayPhoto,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
  },
  etiquetaTexto: { ...typography.small, color: Colors.white, fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
  marcoCargando: {
    width: 220,
    height: 220,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: Colors.surface,
  },
  cargandoTexto: { ...typography.small, color: Colors.textSecondary },
  marcoError: {
    width: 220,
    paddingVertical: 24,
    paddingHorizontal: 16,
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.surface,
  },
  errorTexto: { ...typography.small, color: Colors.errorText, textAlign: 'center' },
  visor: { flex: 1, backgroundColor: Colors.black },
  cerrar: { alignSelf: 'flex-end', padding: 12, marginRight: 8 },
  fotoGrande: { flex: 1, width: '100%' },
})
