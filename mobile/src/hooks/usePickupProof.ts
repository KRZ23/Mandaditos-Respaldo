import { useState, useCallback } from 'react'
import * as ImagePicker from 'expo-image-picker'
import { useChatStore } from '../store/chatStore'
import { getPublicKey } from '../services/keyService'
import { orderService } from '../services'
import { notify } from '../store/feedbackStore'
import { notifyError } from '../utils/errorMessage'

/**
 * La foto del encargo (ciclo 19, fase 7).
 *
 * Volvió después de dos ciclos. El plan original la subía a `/uploads` con URL
 * pública, y el ciclo 19 la retiró por eso: una foto del encargo, con su
 * dirección de recojo al lado, subía la sensibilidad del dato sin subir la
 * protección. La decisión D3 fue reintroducirla **dentro del chat**, y eso
 * exigía que el chat supiera mandar imágenes cifradas — lo que hizo el 41.
 *
 * Es **opcional**. La versión vieja bloqueaba el flujo con `needsPhoto`, y un
 * repartidor con las manos ocupadas no debería quedar frenado por una cámara.
 *
 * Va por el chat y no por un endpoint propio porque así queda en la
 * conversación, con autor y hora, y hereda el cifrado del ciclo 15.
 */
export function usePickupProof(orderId: string | undefined) {
  const [enviando, setEnviando] = useState(false)

  const enviarPrueba = useCallback(async () => {
    if (!orderId || enviando) return

    const permiso = await ImagePicker.requestCameraPermissionsAsync()
    if (!permiso.granted) {
      notify.warning('Sin permiso', 'Necesitamos la cámara para tomar la foto del encargo.')
      return
    }

    // La cámara y no la galería: es una prueba de que el encargo está delante
    // ahora, no de que existe una foto suya en alguna parte.
    const tomada = await ImagePicker.launchCameraAsync({ quality: 0.8 })
    if (tomada.canceled || !tomada.assets[0]) return

    setEnviando(true)
    try {
      // El destinatario y su clave pública se piden acá y no se guardan: esta
      // pantalla no es el chat, y tener la contraparte cacheada en dos sitios
      // es la forma de que uno de los dos se quede viejo.
      const contacto = await orderService.getContact(orderId)
      const clave = await getPublicKey(contacto.counterpartId)
      if (!clave) {
        notify.warning(
          'El cliente todavía no puede recibir fotos',
          'Su app aún no publicó su clave de cifrado. Inténtalo en un momento.',
        )
        return
      }

      await useChatStore.getState().sendPhoto({
        orderId,
        recipientId: contacto.counterpartId,
        peerPublicKey: clave,
        fileUri: tomada.assets[0].uri,
        proof: true,
      })
      notify.success('Foto enviada', 'El cliente ya puede verla en el chat.')
    } catch (err) {
      notifyError(err, 'No se pudo enviar la foto')
    } finally {
      setEnviando(false)
    }
  }, [orderId, enviando])

  return { enviarPrueba, enviandoPrueba: enviando }
}
