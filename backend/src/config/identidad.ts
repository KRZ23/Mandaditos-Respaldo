// ============================================================
// DNI y edad del registro (2026-11-09)
// ============================================================
// Reglas puras, sin base: las prueba `test/identidad.test.ts`. La app tiene
// una copia de `edadEn` para avisar antes de enviar (`mobile/src/utils/identidad.ts`),
// pero quien decide es el servidor.

/** El servicio es para mayores de 18 (política de privacidad, "Menores"). */
export const EDAD_MINIMA = 18
/** Más que esto es casi seguro un error de tipeo en el año. */
export const EDAD_MAXIMA = 110

/** DNI peruano: 8 dígitos, ceros a la izquierda incluidos. */
export const DNI_RE = /^\d{8}$/

/** Zona de la fecha de "hoy": un registro a las 11 p. m. de Lima ya es "mañana" en UTC. */
const ZONA = process.env.BUSINESS_TIMEZONE ?? 'America/Lima'

export interface Fecha {
  y: number
  m: number
  d: number
}

/**
 * `AAAA-MM-DD` → fecha, o `null` si no existe en el calendario (31 de
 * febrero, 2023-02-29…). `Date` no sirve para validar: corre el 31/02 al 3/03
 * sin avisar.
 */
export function parsearFecha(texto: string): Fecha | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto)
  if (!m) return null
  const y = Number(m[1])
  const mes = Number(m[2])
  const d = Number(m[3])
  if (mes < 1 || mes > 12 || d < 1) return null
  const bisiesto = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
  const dias = [31, bisiesto ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mes - 1]
  if (d > dias) return null
  return { y, m: mes, d }
}

/** Hoy en Lima, no en la zona del servidor. */
export function hoyEnLima(ahora: Date = new Date()): Fecha {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(ahora)
  const v = (t: string) => Number(partes.find((p) => p.type === t)?.value)
  return { y: v('year'), m: v('month'), d: v('day') }
}

/**
 * Años cumplidos el día `hoy`. Se cumplen el día del cumpleaños, no al día
 * siguiente. Quien nació un 29 de febrero los cumple el 1 de marzo en los años
 * no bisiestos (lo usual en Perú para trámites).
 */
export function edadEn(nacimiento: Fecha, hoy: Fecha): number {
  let edad = hoy.y - nacimiento.y
  const yaCumplio = hoy.m > nacimiento.m || (hoy.m === nacimiento.m && hoy.d >= nacimiento.d)
  if (!yaCumplio) edad--
  return edad
}

export type MotivoFecha = 'invalida' | 'futura' | 'menor' | 'muy_antigua'

/** Por qué una fecha de nacimiento no sirve para registrarse, o `null` si sirve. */
export function motivoFechaNacimiento(texto: string, hoy: Fecha = hoyEnLima()): MotivoFecha | null {
  const f = parsearFecha(texto)
  if (!f) return 'invalida'
  const edad = edadEn(f, hoy)
  if (edad < 0 || (f.y === hoy.y && (f.m > hoy.m || (f.m === hoy.m && f.d > hoy.d)))) return 'futura'
  if (edad < EDAD_MINIMA) return 'menor'
  if (edad > EDAD_MAXIMA) return 'muy_antigua'
  return null
}

export const MENSAJE_FECHA: Record<MotivoFecha, string> = {
  invalida: 'Ingresa una fecha de nacimiento válida.',
  futura: 'La fecha de nacimiento no puede ser posterior a hoy.',
  menor: `Para usar Mandaditos tienes que ser mayor de ${EDAD_MINIMA} años.`,
  muy_antigua: 'Revisa el año de tu fecha de nacimiento.',
}

// ---------- Nombres y apellidos ----------
// Que se escriba un nombre de verdad y no "G G", "asd" o "123". No es un
// diccionario: son reglas de forma que cualquier nombre peruano cumple
// (tildes, ñ, apóstrofo de D'Angelo, guion de Pérez-Albela, "de la Cruz").

export const NOMBRE_MAX = 60

/** Espacios repetidos fuera, extremos recortados. */
export function normalizarNombre(texto: string): string {
  return texto.trim().replace(/\s+/g, ' ')
}

export type MotivoNombre = 'vacio' | 'caracteres' | 'corto' | 'sin_vocal' | 'repetido' | 'largo'

/** Por qué no sirve como nombre o apellido, o `null` si sirve. */
export function motivoNombre(texto: string): MotivoNombre | null {
  const n = normalizarNombre(texto)
  if (!n) return 'vacio'
  if (n.length > NOMBRE_MAX) return 'largo'
  // Letras latinas con tildes, ñ y ü (rango explícito: el Hermes de la app no
  // siempre entiende \p{L}), espacio, apóstrofo y guion.
  if (!/^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ' -]*$/.test(n)) return 'caracteres'
  const palabras = n.split(/[ -]+/).map((p) => p.replace(/'/g, '')).filter(Boolean)
  // Cada palabra de 2 letras o más: corta "G G" y las iniciales sueltas.
  if (palabras.some((p) => p.length < 2)) return 'corto'
  if (!/[aeiouáéíóúàèìòùäëïöüy]/i.test(n)) return 'sin_vocal'
  // "aaaa", "jjjj": tres iguales seguidas no aparecen en un nombre real.
  if (/([A-Za-zÀ-ÖØ-öø-ÿ])\1\1/i.test(n)) return 'repetido'
  return null
}

export function mensajeNombre(motivo: MotivoNombre, campo: 'nombres' | 'apellidos'): string {
  const ej = campo === 'nombres' ? 'María Fernanda' : 'Rojas Díaz'
  switch (motivo) {
    case 'vacio':
      return `Ingresa tus ${campo}.`
    case 'largo':
      return `Tus ${campo} no pueden pasar de ${NOMBRE_MAX} caracteres.`
    case 'caracteres':
      return `Tus ${campo} solo pueden tener letras (por ejemplo, ${ej}).`
    default:
      return `Escribe tus ${campo} completos, sin iniciales ni abreviaturas (por ejemplo, ${ej}).`
  }
}

// ---------- Celular (2026-11-14) ----------
// El registro aceptaba cualquier texto: quedaron "999999999" y "91416121 7".
// Se guarda siempre como 9 dígitos, sin espacios ni +51: así lo leen el
// contacto, WhatsApp (`toE164Peru` en la app) y el panel.

/** `+51 914 161 217`, `914-161-217` → `914161217`. No valida: solo limpia. */
export function normalizarCelular(texto: string): string {
  const d = texto.replace(/\D/g, '')
  return d.length === 11 && d.startsWith('51') ? d.slice(2) : d
}

export type MotivoCelular = 'formato' | 'relleno'

/**
 * Por qué no sirve como celular, o `null` si sirve.
 *
 * `relleno` corta lo que se escribe para pasar el formulario: el 9 seguido de
 * ocho dígitos iguales (999999999, 900000000) y las escaleras 912345678 /
 * 987654321. No es una lista de números reales: ese control lo daría un SMS.
 */
export function motivoCelular(texto: string): MotivoCelular | null {
  const n = normalizarCelular(texto)
  if (!/^9\d{8}$/.test(n)) return 'formato'
  if (/^9(\d)\1{7}$/.test(n)) return 'relleno'
  if (n === '912345678' || n === '987654321') return 'relleno'
  return null
}

export const MENSAJE_CELULAR: Record<MotivoCelular, string> = {
  formato: 'Ingresa un celular peruano válido (9 dígitos, empieza con 9).',
  relleno: 'Ingresa tu número de celular real: el repartidor lo usa para llamarte.',
}

export type DatoPorCorregir = 'firstName' | 'lastName' | 'phone'

/**
 * Lo que una cuenta ya creada tiene que corregir antes de seguir usando la app.
 * Son las cuentas anteriores a estas reglas ("C C", "999999999"): la app las
 * lleva a una pantalla que lo pide, en vez de tocar la base a mano.
 */
export function datosPorCorregir(u: {
  first_name?: string | null
  last_name?: string | null
  phone?: string | null
}): DatoPorCorregir[] {
  const faltan: DatoPorCorregir[] = []
  if (motivoNombre(u.first_name ?? '')) faltan.push('firstName')
  if (motivoNombre(u.last_name ?? '')) faltan.push('lastName')
  // Lo guardado se mira tal cual, sin normalizar: "91416121 7" se guardó mal
  // escrito y no hay cómo saber si el número es ese. Se le pregunta.
  const tel = u.phone ?? ''
  if (tel !== normalizarCelular(tel) || motivoCelular(tel)) faltan.push('phone')
  return faltan
}
