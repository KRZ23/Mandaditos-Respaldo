import React, { useCallback, useEffect, useState } from 'react'
import { View, Text, Modal, Pressable, TouchableOpacity, StyleSheet, Linking, Platform } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import * as ImagePicker from 'expo-image-picker'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Colors, legible } from '../theme/colors'
import { typography, radius } from '../theme/claymorphism'
import { useElegirImagenStore, terminarElegirImagen, type OpcionesElegirImagen } from '../store/elegirImagenStore'

/**
 * La hoja propia para elegir una imagen (ciclo 81). Se monta UNA vez en
 * `App.tsx` y la abre `elegirImagen()` desde donde sea.
 *
 * Galería: el selector del sistema (Photo Picker en Android 13+, PHPicker en
 * iOS) no necesita permiso, así que no se pide — pedirlo solo mostraba un
 * diálogo nativo de más. Google Play además restringe el permiso de leer todas
 * las fotos a apps cuya función principal es la galería.
 *
 * Cámara: el permiso sí hace falta y su aviso lo dibuja el sistema operativo;
 * eso ninguna app lo reemplaza. Lo que sí es nuestro: explicar para qué se pide
 * y, si se negó, decirlo acá con un botón a Ajustes en vez de un toast que se
 * va solo.
 */

type Fase = 'opciones' | 'sinPermiso'

/**
 * iOS no presenta el selector encima de un Modal que se está cerrando: hay que
 * esperar a que termine la animación. Android no tiene el problema.
 */
const esperarCierre = () => new Promise((ok) => setTimeout(ok, Platform.OS === 'ios' ? 400 : 0))

export function ElegirImagenHost() {
  const pedido = useElegirImagenStore((s) => s.pedido)
  const insets = useSafeAreaInsets()
  const [fase, setFase] = useState<Fase>('opciones')
  /** La hoja se esconde mientras está abierto el selector del sistema. */
  const [oculta, setOculta] = useState(false)

  const opciones = pedido?.opciones

  useEffect(() => {
    if (pedido) {
      setFase('opciones')
      setOculta(false)
    }
  }, [pedido])

  const abrirGaleria = useCallback(async (op: OpcionesElegirImagen) => {
    setOculta(true)
    await esperarCierre()
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: !!op.recorteCuadrado,
      aspect: op.recorteCuadrado ? [1, 1] : undefined,
      quality: op.calidad ?? 0.8,
    })
    terminarElegirImagen(r.canceled ? null : (r.assets[0]?.uri ?? null))
  }, [])

  const abrirCamara = useCallback(async (op: OpcionesElegirImagen) => {
    let permiso = await ImagePicker.getCameraPermissionsAsync()
    if (!permiso.granted && permiso.canAskAgain) {
      permiso = await ImagePicker.requestCameraPermissionsAsync()
    }
    if (!permiso.granted) {
      setFase('sinPermiso')
      setOculta(false)
      return
    }
    setOculta(true)
    await esperarCierre()
    const r = await ImagePicker.launchCameraAsync({
      allowsEditing: !!op.recorteCuadrado,
      aspect: op.recorteCuadrado ? [1, 1] : undefined,
      quality: op.calidad ?? 0.8,
    })
    terminarElegirImagen(r.canceled ? null : (r.assets[0]?.uri ?? null))
  }, [])

  // `directo`: sin opciones que elegir, se va al selector apenas se pide. La
  // hoja solo aparece si hace falta explicar un permiso negado.
  useEffect(() => {
    if (!opciones?.directo) return
    if (opciones.directo === 'camara') abrirCamara(opciones)
    else abrirGaleria(opciones)
  }, [opciones, abrirCamara, abrirGaleria])

  if (!opciones) return null
  const visible = !oculta && (!opciones.directo || fase === 'sinPermiso')

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => terminarElegirImagen(null)}>
      <Pressable accessible={false} style={styles.overlay} onPress={() => terminarElegirImagen(null)}>
        <Pressable accessible={false} style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]} onPress={() => {}}>
          <View style={styles.handle} />

          {fase === 'sinPermiso' ? (
            <>
              <Text style={styles.title}>Necesitamos tu cámara</Text>
              <Text style={styles.description}>
                El permiso de la cámara está desactivado para Mandaditos. Actívalo en Ajustes para tomar la foto, o
                elige una de tu galería.
              </Text>
              <Opcion icon="settings-outline" label="Abrir Ajustes" onPress={() => Linking.openSettings()} />
              {opciones.galeria !== false && (
                <Opcion icon="images-outline" label="Elegir de la galería" onPress={() => abrirGaleria(opciones)} />
              )}
            </>
          ) : (
            <>
              <Text style={styles.title}>{opciones.titulo}</Text>
              {opciones.descripcion ? <Text style={styles.description}>{opciones.descripcion}</Text> : null}
              {opciones.camara && (
                <Opcion icon="camera-outline" label="Tomar foto" onPress={() => abrirCamara(opciones)} />
              )}
              {opciones.galeria && (
                <Opcion icon="images-outline" label="Elegir de la galería" onPress={() => abrirGaleria(opciones)} />
              )}
              {opciones.extra && (
                <Opcion
                  icon="trash-outline"
                  label={opciones.extra.label}
                  destructivo={opciones.extra.destructivo}
                  onPress={() => {
                    const accion = opciones.extra!.onPress
                    terminarElegirImagen(null)
                    accion()
                  }}
                />
              )}
            </>
          )}

          <TouchableOpacity accessibilityRole="button" style={styles.cancelar} onPress={() => terminarElegirImagen(null)}>
            <Text style={styles.cancelarTexto}>Cancelar</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

function Opcion({
  icon,
  label,
  destructivo,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap
  label: string
  destructivo?: boolean
  onPress: () => void
}) {
  const color = destructivo ? Colors.error : Colors.textPrimary
  return (
    <TouchableOpacity accessibilityRole="button" style={styles.opcion} onPress={onPress}>
      <Ionicons name={icon} size={22} color={destructivo ? Colors.error : Colors.primary} />
      <Text style={[styles.opcionTexto, { color: legible(color) }]}>{label}</Text>
    </TouchableOpacity>
  )
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(45,27,78,0.35)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 6,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.border,
    marginBottom: 10,
  },
  title: { ...typography.title, color: Colors.textPrimary },
  description: { ...typography.caption, color: Colors.textSecondary, marginBottom: 8 },
  opcion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: Colors.background,
  },
  opcionTexto: { ...typography.bodyBold },
  cancelar: { alignItems: 'center', paddingVertical: 14, marginTop: 4 },
  cancelarTexto: { ...typography.bodyBold, color: Colors.textSecondary },
})
