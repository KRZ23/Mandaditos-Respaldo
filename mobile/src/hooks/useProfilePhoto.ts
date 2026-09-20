import { useCallback, useState } from 'react'
import { Alert } from 'react-native'
import * as ImagePicker from 'expo-image-picker'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { useAuthStore } from '../store/authStore'
import { profilePhotoService } from '../services'
import { notify } from '../store/feedbackStore'
import { notifyError } from '../utils/errorMessage'

/** Lado del cuadrado que se sube. Un avatar nunca se pinta más grande. */
const LADO = 512
const CALIDAD = 0.85

/**
 * Cambiar o quitar mi foto de perfil (ciclo 64).
 *
 * La imagen se reduce **antes** de salir del teléfono: el servidor rechaza más
 * de 2 MB y una foto de cámara pesa cinco veces eso. Reducir acá también
 * ahorra los segundos de subida en una conexión móvil, que es la que va a
 * usar casi todo el mundo.
 */
export function useProfilePhoto() {
  const user = useAuthStore((s) => s.user)
  const token = useAuthStore((s) => s.token)
  const updateUser = useAuthStore((s) => s.updateUser)
  const [ocupado, setOcupado] = useState(false)

  const subir = useCallback(
    async (uri: string) => {
      setOcupado(true)
      try {
        const contexto = ImageManipulator.manipulate(uri)
        contexto.resize({ width: LADO, height: null })
        const renderizada = await contexto.renderAsync()
        const reducida = await renderizada.saveAsync({
          format: SaveFormat.JPEG,
          compress: CALIDAD,
        })

        const photoFileName = await profilePhotoService.upload(reducida.uri, token ?? '')
        updateUser({ photoFileName })
        notify.success('Listo', 'Tu foto de perfil se actualizó.')
      } catch (err) {
        notify.error('No se pudo subir', notifyError(err, 'Intentá de nuevo en un momento.'))
      } finally {
        setOcupado(false)
      }
    },
    [token, updateUser],
  )

  const desdeGaleria = useCallback(async () => {
    const permiso = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!permiso.granted) {
      notify.warning('Sin permiso', 'Necesitamos acceso a tus fotos para elegir una.')
      return
    }
    // Recorte cuadrado en el propio selector: el avatar es un círculo, y
    // dejar que la app recorte por su cuenta suele cortar cabezas.
    const elegida = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 1,
    })
    if (elegida.canceled || !elegida.assets[0]) return
    await subir(elegida.assets[0].uri)
  }, [subir])

  const desdeCamara = useCallback(async () => {
    const permiso = await ImagePicker.requestCameraPermissionsAsync()
    if (!permiso.granted) {
      notify.warning('Sin permiso', 'Necesitamos la cámara para tomar la foto.')
      return
    }
    const tomada = await ImagePicker.launchCameraAsync({
      allowsEditing: true,
      aspect: [1, 1],
      quality: 1,
    })
    if (tomada.canceled || !tomada.assets[0]) return
    await subir(tomada.assets[0].uri)
  }, [subir])

  const quitar = useCallback(async () => {
    setOcupado(true)
    try {
      await profilePhotoService.remove()
      updateUser({ photoFileName: null })
    } catch (err) {
      notify.error('No se pudo quitar', notifyError(err, 'Intentá de nuevo en un momento.'))
    } finally {
      setOcupado(false)
    }
  }, [updateUser])

  /** El menú que ve el usuario al tocar su avatar. */
  const elegirOrigen = useCallback(() => {
    if (ocupado) return
    const opciones: { text: string; style?: 'cancel' | 'destructive'; onPress?: () => void }[] = [
      { text: 'Tomar foto', onPress: () => void desdeCamara() },
      { text: 'Elegir de la galería', onPress: () => void desdeGaleria() },
    ]
    if (user?.photoFileName) {
      opciones.push({ text: 'Quitar foto', style: 'destructive', onPress: () => void quitar() })
    }
    opciones.push({ text: 'Cancelar', style: 'cancel' })
    Alert.alert('Foto de perfil', 'Así te ven los demás en la app.', opciones)
  }, [ocupado, user?.photoFileName, desdeCamara, desdeGaleria, quitar])

  return { ocupado, elegirOrigen, desdeCamara, desdeGaleria, quitar }
}
