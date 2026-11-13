import { GoogleAuth } from 'google-auth-library'

type PlayRelease = {
  track?: string
  releaseLifecycleState?: string
  activeArtifacts?: Array<{ versionCode?: number | string }>
}
type PlayResponse = { releases?: PlayRelease[]; versionCodesCompletos?: string[] }

export function necesitaConsultarPista(datos: PlayResponse, versionActual: number | undefined): boolean {
  return datos.releases?.some(r => r.track === 'production' && r.releaseLifecycleState === 'RELEASE_LIFECYCLE_STATE_PUBLISHED' &&
    r.activeArtifacts?.some(a => Number.isSafeInteger(Number(a.versionCode)) && Number(a.versionCode) > (versionActual ?? 0))) ?? false
}

/** Exige publicación aprobada y despliegue completo: PUBLISHED también incluye pausados. */
export function versionPublicada(datos: PlayResponse): number | undefined {
  if (!Array.isArray(datos.releases) || !Array.isArray(datos.versionCodesCompletos)) return undefined
  const publicadas = datos.releases.filter(r => r.track === 'production' && r.releaseLifecycleState === 'RELEASE_LIFECYCLE_STATE_PUBLISHED')
  const versiones = publicadas.flatMap(r => r.activeArtifacts ?? [])
    .map(a => Number(a.versionCode))
    .filter(n => Number.isSafeInteger(n) && n > 0 && datos.versionCodesCompletos!.includes(String(n)))
  if (!versiones.length) return undefined
  return Math.max(...versiones)
}

export function crearMonitorVersionPlay(opciones: {
  consultar: (versionActual: number | undefined) => Promise<PlayResponse>
  ahora?: () => number
  intervaloMs?: number
  avisarError?: (error: unknown) => void
}) {
  const ahora = opciones.ahora ?? Date.now
  const intervalo = opciones.intervaloMs ?? 60 * 60 * 1000
  const avisar = opciones.avisarError ?? (() => console.warn('[Play] No se pudo consultar la versión publicada'))
  let version: number | undefined
  let respaldoActual: number | undefined
  let proximaConsulta = 0
  let enCurso: Promise<void> | undefined

  function actualizar(): Promise<void> {
    if (enCurso) return enCurso
    if (ahora() < proximaConsulta) return Promise.resolve()
    proximaConsulta = ahora() + intervalo
    enCurso = (async () => {
      try {
        const encontrada = versionPublicada(await opciones.consultar(version ?? respaldoActual))
        if (encontrada !== undefined) version = encontrada
      } catch (error) { avisar(error) }
    })().finally(() => { enCurso = undefined })
    return enCurso
  }

  return { actualizar, valor: (respaldo: number) => { respaldoActual = respaldo; return version ?? respaldo } }
}

const clave = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON
const monitor = clave ? crearMonitorVersionPlay({
  consultar: async (versionActual) => {
    const credentials = JSON.parse(clave)
    const auth = new GoogleAuth({ credentials, scopes: ['https://www.googleapis.com/auth/androidpublisher'] })
    const cliente = await auth.getClient()
    const base = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/pe.mandaditos.app'
    const opts = { timeout: 10000, retry: false }
    const resultado = await cliente.request<PlayResponse>({ url: `${base}/tracks/production/releases`, ...opts })
    // Evita abrir un edit en cada consulta: solo hace falta cuando Play ya
    // muestra una versión publicada más reciente que la que conocemos.
    if (!necesitaConsultarPista(resultado.data, versionActual)) return resultado.data
    // Google invalida otros edits abiertos con esta cuenta; no se consulta la
    // pista hasta que una versión nueva haya superado la revisión.
    const edit = await cliente.request<{ id: string }>({ url: `${base}/edits`, method: 'POST', data: {}, ...opts })
    const editUrl = `${base}/edits/${encodeURIComponent(edit.data.id)}`
    try {
      const pista = await cliente.request<{ releases?: Array<{ status?: string; versionCodes?: string[] }> }>({ url: `${editUrl}/tracks/production`, ...opts })
      return { ...resultado.data, versionCodesCompletos: (pista.data.releases ?? []).filter(r => r.status === 'completed').flatMap(r => r.versionCodes ?? []) }
    } finally {
      await cliente.request({ url: editUrl, method: 'DELETE', ...opts }).catch(() => {})
    }
  },
}) : undefined

/** Devuelve el dato en caché y refresca sin retrasar la respuesta de la app. */
export function ultimaVersionAndroid(respaldo: number): number {
  if (!monitor) return respaldo
  const actual = monitor.valor(respaldo)
  void monitor.actualizar()
  return actual
}
