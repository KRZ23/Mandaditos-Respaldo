import React, { useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Linking,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import * as Location from 'expo-location'
import { HojaModal } from './HojaModal'
import { orderService } from '../services'
import type { ContactosSos } from '../services/orderService'
import { notify } from '../store/feedbackStore'
import { Colors } from '../theme/colors'
import { radius, spacing, typography } from '../theme/claymorphism'
import { useBottomSpace } from '../hooks/useBottomSpace'
import type { Coordinates } from '../types'

interface SosProps {
  orderId: string
  /** Posición conocida (la del repartidor). Si falta, se pide la del teléfono. */
  posicion?: Coordinates | null
  style?: StyleProp<ViewStyle>
}

/**
 * Botón SOS de un mandado en curso (2026-11-09), para cliente y repartidor.
 *
 * Los números son los de la ciudad donde está la persona —Paita, Sullana o
 * Piura, ver `backend/src/config/sos.ts`—, no los de Paita para todos. Marcar
 * lo hace el teléfono; además se avisa al equipo de Mandaditos, sin esperar a
 * que responda: una emergencia no espera a la red.
 */
export const SosBoton = ({ orderId, posicion, style }: SosProps) => {
  const [abierto, setAbierto] = useState(false)
  return (
    <>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="SOS, números de emergencia"
        style={[styles.boton, style]}
        onPress={() => setAbierto(true)}
      >
        <Ionicons name="shield-half" size={16} color={Colors.white} />
        <Text style={styles.botonTexto}>SOS</Text>
      </TouchableOpacity>
      <SosHoja orderId={orderId} posicion={posicion} visible={abierto} onClose={() => setAbierto(false)} />
    </>
  )
}

/** Lo que se muestra mientras llega la región, y si no hay red. */
const CONTACTOS_NACIONALES: ContactosSos = {
  region: null,
  contactos: [
    { servicio: 'POLICIA', etiqueta: 'Policía', icono: 'shield', telefono: '105', alcance: 'NACIONAL' },
    { servicio: 'BOMBEROS', etiqueta: 'Bomberos', icono: 'flame', telefono: '116', alcance: 'NACIONAL' },
    { servicio: 'SAMU', etiqueta: 'Ambulancia (SAMU)', icono: 'medkit', telefono: '106', alcance: 'NACIONAL' },
  ],
}

/** La posición que haya: la que se pasó, o la última del teléfono si hay permiso. */
async function dondeEstoy(conocida?: Coordinates | null): Promise<Coordinates | null> {
  if (conocida) return conocida
  try {
    const permiso = await Location.getForegroundPermissionsAsync()
    if (!permiso.granted) return null
    const ultima = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 })
    if (ultima) return { latitude: ultima.coords.latitude, longitude: ultima.coords.longitude }
    // Un GPS frío puede tardar muchos segundos: no se espera más de 3.
    const ahora = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
    ])
    return ahora ? { latitude: ahora.coords.latitude, longitude: ahora.coords.longitude } : null
  } catch {
    return null
  }
}

const SosHoja = ({
  orderId,
  posicion,
  visible,
  onClose,
}: SosProps & { visible: boolean; onClose: () => void }) => {
  const bottomSpace = useBottomSpace()
  const [datos, setDatos] = useState<ContactosSos | null>(null)
  const [donde, setDonde] = useState<Coordinates | null>(null)
  const [cargando, setCargando] = useState(false)

  useEffect(() => {
    if (!visible) return
    let vivo = true
    // Los nacionales salen al instante; los de la región los reemplazan al llegar.
    setDatos((prev) => prev ?? CONTACTOS_NACIONALES)
    setCargando(true)
    ;(async () => {
      const pos = await dondeEstoy(posicion)
      if (!vivo) return
      setDonde(pos)
      try {
        const res = await orderService.getContactosSos(pos)
        if (vivo) setDatos(res)
      } catch {
        // Sin red se quedan los números nacionales, que ya están en pantalla.
      } finally {
        if (vivo) setCargando(false)
      }
    })()
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])

  const llamar = async (servicio: string, telefono: string) => {
    // Primero marcar; el aviso al equipo va después y sin esperarlo.
    try {
      await Linking.openURL(`tel:${telefono}`)
    } catch {
      notify.error('No se pudo llamar', `Marca el ${telefono} a mano`)
    }
    orderService.reportarSos(orderId, servicio, donde).catch(() => {})
  }

  const compartirUbicacion = async () => {
    if (!donde) {
      notify.warning('Sin ubicación', 'Activa el GPS para compartir dónde estás')
      return
    }
    const enlace = `https://maps.google.com/?q=${donde.latitude},${donde.longitude}`
    try {
      await Share.share({ message: `Necesito ayuda. Estoy aquí: ${enlace}` })
    } catch {
      // Cerró el menú de compartir.
    }
  }

  return (
    <HojaModal visible={visible} onRequestClose={onClose} statusBarTranslucent>
      <Pressable accessible={false} style={styles.fuera} onPress={onClose}>
        <Pressable
          accessible={false}
          style={[styles.hoja, { paddingBottom: bottomSpace.footer + spacing.md }]}
          onPress={() => {}}
        >
          <View style={styles.asa} />
          <View style={styles.cabecera}>
            <View style={styles.cabeceraIcono}>
              <Ionicons name="shield-half" size={22} color={Colors.white} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.titulo} accessibilityRole="header">
                ¿Necesitas ayuda?
              </Text>
              <Text style={styles.subtitulo}>
                {datos?.region
                  ? `Números de ${datos.region.nombre}`
                  : 'Números nacionales de emergencia'}
              </Text>
            </View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Cerrar" hitSlop={8} onPress={onClose}>
              <Ionicons name="close" size={22} color={Colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <Text style={styles.nota}>
            Si estás en peligro, llama primero. Al llamar avisamos también al equipo de Mandaditos.
          </Text>

          {cargando && !datos ? (
            <ActivityIndicator color={Colors.error} style={styles.cargando} />
          ) : (
            <View style={styles.lista}>
              {datos?.contactos.map((c) => (
                <TouchableOpacity
                  key={c.servicio}
                  accessibilityRole="button"
                  accessibilityLabel={`Llamar a ${c.etiqueta}, ${c.telefono}`}
                  style={styles.contacto}
                  onPress={() => llamar(c.servicio, c.telefono)}
                >
                  <View style={styles.contactoIcono}>
                    <Ionicons
                      name={(c.icono in Ionicons.glyphMap ? c.icono : 'call') as keyof typeof Ionicons.glyphMap}
                      size={20}
                      color={Colors.errorText}
                    />
                  </View>
                  <View style={styles.flex}>
                    <Text style={styles.contactoNombre}>{c.etiqueta}</Text>
                    <Text style={styles.contactoNumero}>{c.telefono}</Text>
                  </View>
                  <View style={styles.llamar}>
                    <Ionicons name="call" size={16} color={Colors.white} />
                    <Text style={styles.llamarTexto}>Llamar</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          )}

          <TouchableOpacity accessibilityRole="button" style={styles.compartir} onPress={compartirUbicacion}>
            <Ionicons name="share-social-outline" size={18} color={Colors.textPrimary} />
            <Text style={styles.compartirTexto}>Compartir mi ubicación</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </HojaModal>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  boton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: radius.full,
    backgroundColor: Colors.error,
    shadowColor: Colors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 6,
    elevation: 4,
  },
  botonTexto: {
    ...typography.bodyBold,
    fontFamily: 'NunitoSans_800ExtraBold',
    color: Colors.white,
    letterSpacing: 1,
  },
  fuera: { flex: 1, justifyContent: 'flex-end' },
  hoja: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    gap: 12,
  },
  asa: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.border,
  },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cabeceraIcono: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: Colors.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titulo: { ...typography.title, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.textPrimary },
  subtitulo: { ...typography.caption, color: Colors.textSecondary },
  nota: {
    ...typography.caption,
    color: Colors.textPrimary,
    backgroundColor: Colors.errorSurface,
    borderColor: Colors.errorBorder,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: 10,
  },
  cargando: { marginVertical: spacing.lg },
  lista: { gap: 8 },
  contacto: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: Colors.background,
  },
  contactoIcono: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.errorSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactoNombre: { ...typography.bodyBold, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.textPrimary },
  contactoNumero: { ...typography.caption, color: Colors.textSecondary, fontVariant: ['tabular-nums'] },
  llamar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: radius.full,
    backgroundColor: Colors.error,
  },
  llamarTexto: { ...typography.caption, fontFamily: 'NunitoSans_800ExtraBold', color: Colors.white },
  compartir: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 48,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  compartirTexto: { ...typography.bodyBold, color: Colors.textPrimary },
})
