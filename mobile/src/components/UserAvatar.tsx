import React, { useEffect, useState } from 'react'
import {
  View,
  Text,
  Image,
  StyleSheet,
  type ImageStyle,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useAuthStore } from '../store/authStore'
import { archivoLocalDeFoto } from '../services'
import { Colors } from '../theme/colors'

interface UserAvatarProps {
  userId?: string | null
  /** Nombre del archivo que devolvió el servidor. `null` = sin foto. */
  photoFileName?: string | null
  firstName?: string | null
  lastName?: string | null
  size?: number
  background?: string
  /** Color de las iniciales y del icono de reserva. */
  tint?: string
  style?: StyleProp<ViewStyle>
}

/**
 * La cara de una persona, o sus iniciales (ciclo 64).
 *
 * La foto no se pinta desde su URL: `GET /users/:id/photo` pide sesión y el
 * `<Image>` de Android no manda las cabeceras del `source` —la petición sale
 * sin `Authorization` y vuelve un 401—. Se baja con `fetch` a la caché del
 * teléfono y se pinta ese archivo local, que además evita volver a pedirla en
 * cada render.
 *
 * Mientras baja, o si falla, se ven las iniciales: el avatar nunca es el
 * contenido de la pantalla, solo la acompaña, y un hueco gris sería peor que
 * una letra.
 */
export const UserAvatar = ({
  userId,
  photoFileName,
  firstName,
  lastName,
  size = 40,
  background = Colors.chipBg,
  tint = Colors.primary,
  style,
}: UserAvatarProps) => {
  const token = useAuthStore((s) => s.token)
  const [local, setLocal] = useState<string | null>(null)

  useEffect(() => {
    // `vivo`: al cambiar de foto no queremos que termine la descarga vieja y
    // pise a la nueva.
    let vivo = true
    setLocal(null)
    archivoLocalDeFoto(userId ?? undefined, photoFileName, token).then((uri) => {
      if (vivo) setLocal(uri)
    })
    return () => {
      vivo = false
    }
  }, [userId, photoFileName, token])

  const iniciales = `${(firstName?.[0] ?? '').toUpperCase()}${(lastName?.[0] ?? '').toUpperCase()}`

  const marco = {
    width: size,
    height: size,
    borderRadius: size / 2,
    backgroundColor: background,
  }

  if (local) {
    return (
      <Image
        source={{ uri: local }}
        // El cast: `ViewStyle` e `ImageStyle` difieren solo en `overflow`, que
        // acá no se usa, y el avatar se pide con los mismos estilos sea foto o
        // iniciales.
        style={[marco, style] as StyleProp<ImageStyle>}
        onError={() => setLocal(null)}
        accessibilityIgnoresInvertColors
      />
    )
  }

  return (
    <View style={[marco, styles.centro, style]}>
      {iniciales ? (
        <Text style={[styles.iniciales, { color: tint, fontSize: size * 0.38 }]}>{iniciales}</Text>
      ) : (
        <Ionicons name="person" size={size * 0.5} color={tint} />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  centro: { alignItems: 'center', justifyContent: 'center' },
  iniciales: { fontFamily: 'NunitoSans_700Bold', fontWeight: '700' },
})
