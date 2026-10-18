import { useCallback, useState } from 'react'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { useAuthStore } from '../store/authStore'
import { profilePhotoService } from '../services'
import { notify } from '../store/feedbackStore'
import { notifyError } from '../utils/errorMessage'
import { elegirImagen } from '../store/elegirImagenStore'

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

  /**
   * El menú que ve el usuario al tocar su avatar. Hoja propia de la app (ciclo
   * 81): antes era un `Alert.alert` del sistema.
   */
  const elegirOrigen = useCallback(async () => {
    if (ocupado) return
    const uri = await elegirImagen({
      titulo: 'Foto de perfil',
      descripcion: 'Así te ven los demás en la app.',
      camara: true,
      galeria: true,
      // Recorte cuadrado en el propio selector: el avatar es un círculo, y
      // dejar que la app recorte por su cuenta suele cortar cabezas.
      recorteCuadrado: true,
      calidad: 1,
      extra: user?.photoFileName
        ? { label: 'Quitar foto', destructivo: true, onPress: () => void quitar() }
        : undefined,
    })
    if (uri) await subir(uri)
  }, [ocupado, user?.photoFileName, quitar, subir])

  return { ocupado, elegirOrigen, quitar }
}
