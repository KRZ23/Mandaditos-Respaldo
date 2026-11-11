// ============================================================
// Números de emergencia por región (2026-11-09)
// ============================================================
// El botón SOS llama a los números de la ciudad donde ESTÁ la persona, no a los
// de Paita para todos: alguien en Sullana que marca al serenazgo de Paita
// pierde minutos que no tiene.
//
// Las regiones (centro y radio) viven acá; los números, en variables de
// entorno, para cambiarlos sin publicar la app:
//
//   SOS_<REGION>_<SERVICIO>     p. ej. SOS_PAITA_SERENAZGO=073211234
//   SOS_NACIONAL_<SERVICIO>     lo que se usa si la región no tiene ese número
//   SOS_SOPORTE                 el teléfono de Mandaditos (opcional)
//
// Servicios: POLICIA, SERENAZGO, BOMBEROS, SAMU. Los nacionales traen por
// defecto los números oficiales del Perú (PNP 105, Bomberos 116, SAMU 106). El
// serenazgo es municipal y no tiene número nacional: sin variable no se muestra.

export interface RegionSos {
  id: string
  nombre: string
  lat: number
  lng: number
  radioKm: number
}

export const REGIONES_SOS: RegionSos[] = [
  { id: 'PAITA', nombre: 'Paita', lat: -5.0892, lng: -81.1144, radioKm: 20 },
  { id: 'SULLANA', nombre: 'Sullana', lat: -4.9039, lng: -80.6853, radioKm: 20 },
  { id: 'PIURA', nombre: 'Piura', lat: -5.1945, lng: -80.6328, radioKm: 25 },
]

export const SERVICIOS_SOS = [
  { id: 'POLICIA', etiqueta: 'Policía', icono: 'shield', nacional: '105' },
  { id: 'SERENAZGO', etiqueta: 'Serenazgo', icono: 'walk', nacional: '' },
  { id: 'BOMBEROS', etiqueta: 'Bomberos', icono: 'flame', nacional: '116' },
  { id: 'SAMU', etiqueta: 'Ambulancia (SAMU)', icono: 'medkit', nacional: '106' },
] as const

export type ServicioSos = (typeof SERVICIOS_SOS)[number]['id'] | 'SOPORTE'

const RADIO_TIERRA_KM = 6371
function distanciaKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = (g: number) => (g * Math.PI) / 180
  const dLat = rad(bLat - aLat)
  const dLng = rad(bLng - aLng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2
  return 2 * RADIO_TIERRA_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** La región más cercana que contiene el punto, o `null` si no cae en ninguna. */
export function regionDe(lat: number, lng: number): RegionSos | null {
  let mejor: { region: RegionSos; km: number } | null = null
  for (const region of REGIONES_SOS) {
    const km = distanciaKm(lat, lng, region.lat, region.lng)
    if (km <= region.radioKm && (!mejor || km < mejor.km)) mejor = { region, km }
  }
  return mejor?.region ?? null
}

/** Solo dígitos, `+` y espacios: un número mal escrito en la variable no debe abrir otra cosa. */
const limpiar = (v: string | undefined) => (v ?? '').replace(/[^\d+]/g, '')

export interface ContactoSos {
  servicio: ServicioSos
  etiqueta: string
  icono: string
  telefono: string
  /** De dónde salió: la región o el número nacional. */
  alcance: 'REGION' | 'NACIONAL'
}

export function contactosSos(
  region: RegionSos | null,
  env: NodeJS.ProcessEnv = process.env,
): ContactoSos[] {
  const contactos: ContactoSos[] = []
  for (const s of SERVICIOS_SOS) {
    const regional = region ? limpiar(env[`SOS_${region.id}_${s.id}`]) : ''
    const nacional = limpiar(env[`SOS_NACIONAL_${s.id}`]) || s.nacional
    const telefono = regional || nacional
    if (!telefono) continue
    contactos.push({
      servicio: s.id,
      etiqueta: s.etiqueta,
      icono: s.icono,
      telefono,
      alcance: regional ? 'REGION' : 'NACIONAL',
    })
  }
  const soporte = limpiar(env.SOS_SOPORTE)
  if (soporte) {
    contactos.push({ servicio: 'SOPORTE', etiqueta: 'Soporte Mandaditos', icono: 'headset', telefono: soporte, alcance: 'NACIONAL' })
  }
  return contactos
}
