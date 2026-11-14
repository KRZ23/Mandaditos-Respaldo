// ============================================================
// DNI y fecha de nacimiento en el registro (2026-11-09)
// ============================================================
// Copia de las reglas de `backend/src/config/identidad.ts` para avisar mientras
// se escribe. Quien decide es el servidor: si se cambia la edad mínima, se
// cambia allá y acá.

export const EDAD_MINIMA = 18
const EDAD_MAXIMA = 110

export const DNI_RE = /^\d{8}$/

/** Deja solo dígitos y corta en 8: el DNI se pega a veces con espacios o guiones. */
export function limpiarDni(texto: string): string {
  return texto.replace(/\D/g, '').slice(0, 8)
}

/**
 * Máscara `DD/MM/AAAA` mientras se escribe: el usuario solo teclea números y
 * las barras aparecen solas. Borrar una barra borra el dígito de antes.
 */
export function enmascararFecha(texto: string): string {
  const d = texto.replace(/\D/g, '').slice(0, 8)
  if (d.length <= 2) return d
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`
}

interface Fecha {
  y: number
  m: number
  d: number
}

/** `DD/MM/AAAA` → fecha real del calendario, o `null`. */
function leerFecha(texto: string): Fecha | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texto)
  if (!m) return null
  const d = Number(m[1])
  const mes = Number(m[2])
  const y = Number(m[3])
  if (mes < 1 || mes > 12 || d < 1) return null
  const bisiesto = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
  const dias = [31, bisiesto ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mes - 1]
  return d > dias ? null : { y, m: mes, d }
}

/** Hoy en Lima, como el servidor (el teléfono puede estar en otra zona). */
function hoyEnLima(): Fecha {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const v = (t: string) => Number(partes.find((p) => p.type === t)?.value)
  return { y: v('year'), m: v('month'), d: v('day') }
}

function edadEn(n: Fecha, hoy: Fecha): number {
  const cumplio = hoy.m > n.m || (hoy.m === n.m && hoy.d >= n.d)
  return hoy.y - n.y - (cumplio ? 0 : 1)
}

export type LecturaFecha =
  | { estado: 'incompleta' }
  | { estado: 'error'; mensaje: string }
  | { estado: 'ok'; edad: number; iso: string }

/**
 * Qué decir de lo escrito hasta ahora: nada mientras falten dígitos, el motivo
 * si no sirve, o la edad y la fecha en el formato de la API (`AAAA-MM-DD`).
 */
export function leerFechaNacimiento(texto: string): LecturaFecha {
  if (texto.replace(/\D/g, '').length < 8) return { estado: 'incompleta' }
  const f = leerFecha(texto)
  if (!f) return { estado: 'error', mensaje: 'Esa fecha no existe. Revisa el día y el mes.' }
  const edad = edadEn(f, hoyEnLima())
  if (edad < 0) return { estado: 'error', mensaje: 'La fecha no puede ser posterior a hoy.' }
  if (edad < EDAD_MINIMA) return { estado: 'error', mensaje: `Tienes que ser mayor de ${EDAD_MINIMA} años para usar Mandaditos.` }
  if (edad > EDAD_MAXIMA) return { estado: 'error', mensaje: 'Revisa el año de tu fecha de nacimiento.' }
  const p = (n: number) => String(n).padStart(2, '0')
  return { estado: 'ok', edad, iso: `${f.y}-${p(f.m)}-${p(f.d)}` }
}

// ---------- Nombres y apellidos ----------
// Copia de `motivoNombre` del backend (config/identidad.ts): letras, tildes, ñ,
// apóstrofo y guion; cada palabra de 2 letras o más; alguna vocal; sin tres
// letras iguales seguidas. Corta "G G", "asd123" y "aaaa".

const NOMBRE_MAX = 60

export function normalizarNombre(texto: string): string {
  return texto.trim().replace(/\s+/g, ' ')
}

/** El mensaje de por qué no sirve, o `null` si sirve. */
export function errorDeNombre(texto: string, campo: 'nombres' | 'apellidos'): string | null {
  const n = normalizarNombre(texto)
  const ej = campo === 'nombres' ? 'María Fernanda' : 'Rojas Díaz'
  if (!n) return `Ingresa tus ${campo}.`
  if (n.length > NOMBRE_MAX) return `Tus ${campo} no pueden pasar de ${NOMBRE_MAX} caracteres.`
  if (!/^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ' -]*$/.test(n)) return `Tus ${campo} solo pueden tener letras (por ejemplo, ${ej}).`
  const palabras = n.split(/[ -]+/).map((p) => p.replace(/'/g, '')).filter(Boolean)
  const completo = `Escribe tus ${campo} completos, sin iniciales ni abreviaturas (por ejemplo, ${ej}).`
  if (palabras.some((p) => p.length < 2)) return completo
  if (!/[aeiouáéíóúàèìòùäëïöüy]/i.test(n)) return completo
  if (/([A-Za-zÀ-ÖØ-öø-ÿ])\1\1/i.test(n)) return completo
  return null
}

// ---------- Celular (2026-11-14) ----------
// Copia de `motivoCelular` del backend: 9 dígitos que empiezan con 9, sin
// números de relleno (999999999, 900000000, 912345678, 987654321).

/** `+51 914 161 217` → `914161217`. No valida: solo limpia. */
export function normalizarCelular(texto: string): string {
  const d = texto.replace(/\D/g, '')
  return d.length === 11 && d.startsWith('51') ? d.slice(2) : d
}

/** El mensaje de por qué no sirve, o `null` si sirve. */
export function errorDeCelular(texto: string): string | null {
  const n = normalizarCelular(texto)
  if (!/^9\d{8}$/.test(n)) return 'Ingresa un celular peruano válido (9 dígitos, empieza con 9).'
  if (/^9(\d)\1{7}$/.test(n) || n === '912345678' || n === '987654321') {
    return 'Ingresa tu número de celular real: el repartidor lo usa para llamarte.'
  }
  return null
}
