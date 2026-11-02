import { Directory, File, Paths } from 'expo-file-system'
import { API_BASE_URL } from '../config/api'
import type { ApiService } from './api'

// ============================================================
// Foto de perfil (ciclo 64)
// ============================================================
// La subida no pasa por `ApiService`: ese cliente serializa el cuerpo a JSON y
// fija `Content-Type: application/json`, y un `multipart/form-data` necesita
// que fetch ponga el boundary.
//
// El archivo se adjunta como `File` de expo-file-system y NO como el
// `{ uri, name, type }` de React Native. Desde SDK 54 el `fetch` global es el
// de Expo, que arma el multipart leyendo `Blob`/`File`; con el objeto de RN
// tira "Unsupported FormDataPart implementation" y la subida nunca sale del
// teléfono.

export class ProfilePhotoService {
  constructor(private api: ApiService) {}

  /**
   * Sube o reemplaza mi foto. Devuelve el nombre nuevo del archivo.
   *
   * El nombre lo inventa el servidor y cambia en cada subida: eso es lo que
   * hace que el caché de imágenes del teléfono no siga mostrando la anterior.
   */
  async upload(fileUri: string, token: string): Promise<string> {
    const formData = new FormData()
    // `File` expone `name`, `type` (mime real del archivo) y `bytes()`, que es
    // lo que el multipart de Expo necesita. El nombre que viaja da igual: el
    // servidor inventa el suyo.
    formData.append('file', new File(fileUri) as unknown as Blob)

    // Ciclo 80: el token que trae la pantalla puede haber vencido (dura 15 min).
    const vigente = (await this.api.getValidToken()) ?? token
    const res = await fetch(`${API_BASE_URL}/users/me/photo`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${vigente}`,
        ...(__DEV__ ? { 'ngrok-skip-browser-warning': 'true' } : {}),
      },
      body: formData,
    })

    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'No se pudo subir la foto' }))
      throw new Error(err.error || 'No se pudo subir la foto')
    }
    const data = (await res.json()) as { photoFileName: string }
    return data.photoFileName
  }

  /** Quita mi foto. La app vuelve a pintar las iniciales. */
  async remove(): Promise<void> {
    await this.api.delete<{ success: boolean }>('/users/me/photo')
  }
}

/**
 * La URL de la foto de alguien, o `null` si no tiene.
 *
 * `photoFileName` viaja en la query aunque el servidor no lo lea: es la clave
 * de caché del lado del cliente. Sin él, `Image` guarda la respuesta bajo la
 * misma URL para siempre y al cambiar la foto seguiría pintando la vieja.
 */
export function profilePhotoUrl(
  userId: string | undefined,
  photoFileName: string | null | undefined,
): string | null {
  if (!userId || !photoFileName) return null
  return `${API_BASE_URL}/users/${userId}/photo?v=${encodeURIComponent(photoFileName)}`
}

// ── Caché local de avatares ──
//
// `<Image>` no puede pedir la foto por su cuenta: en Android no manda las
// cabeceras del `source` y el endpoint responde 401. Así que se baja acá —con
// el token— a un archivo de la caché y se pinta ese archivo.
//
// El nombre del archivo es el que inventó el servidor, que cambia en cada
// subida: mientras la foto sea la misma no se vuelve a bajar nunca, y cuando
// cambia la ruta local es otra y se baja sola.

const PREFIJO = 'avatar_'

/** Descargas en curso, por nombre de archivo. Evita bajar la misma foto dos
 *  veces cuando varios avatares de la misma persona se pintan a la vez. */
const EN_VUELO = new Map<string, Promise<string | null>>()

/** Tope de caras guardadas. Igual que la caché del chat: la carpeta no se
 *  limpia sola hasta que al sistema le falte espacio. */
const CACHE_MAX_ARCHIVOS = 40

/**
 * La ruta local de una foto, bajándola si hace falta.
 *
 * Devuelve `null` cuando no hay foto, no hay sesión o la descarga falla: el
 * avatar cae a las iniciales, que es una respuesta válida y no un error que
 * haya que mostrarle a nadie.
 */
export async function archivoLocalDeFoto(
  userId: string | undefined,
  photoFileName: string | null | undefined,
  token: string | null,
): Promise<string | null> {
  const url = profilePhotoUrl(userId, photoFileName)
  if (!url || !photoFileName || !token) return null

  const destino = new File(Paths.cache, `${PREFIJO}${photoFileName}`)
  if (destino.exists) return destino.uri

  const enCurso = EN_VUELO.get(photoFileName)
  if (enCurso) return enCurso

  const tarea = (async () => {
    try {
      // Ciclo 80: import diferido porque `services/index` importa este archivo.
      const { apiService } = await import('./index')
      const vigente = (await apiService.getValidToken()) ?? token
      await File.downloadFileAsync(url, destino, {
        headers: {
          Authorization: `Bearer ${vigente}`,
          ...(__DEV__ ? { 'ngrok-skip-browser-warning': 'true' } : {}),
        },
        idempotent: true,
      })
      // Sin esperar: que la cara se vea no depende de haber hecho sitio.
      limpiarCacheDeAvatares().catch(() => {})
      return destino.uri
    } catch {
      return null
    } finally {
      EN_VUELO.delete(photoFileName)
    }
  })()

  EN_VUELO.set(photoFileName, tarea)
  return tarea
}

async function limpiarCacheDeAvatares(): Promise<void> {
  const cache = new Directory(Paths.cache)
  const caras = cache
    .list()
    .filter((e): e is File => e instanceof File && e.name.startsWith(PREFIJO))
  if (caras.length <= CACHE_MAX_ARCHIVOS) return

  const porEdad = [...caras].sort(
    (a, b) => (a.modificationTime ?? 0) - (b.modificationTime ?? 0),
  )
  for (const f of porEdad.slice(0, porEdad.length - CACHE_MAX_ARCHIVOS)) {
    try {
      f.delete()
    } catch {
      // Ya no está: mejor.
    }
  }
}
