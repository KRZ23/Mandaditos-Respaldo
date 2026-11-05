export const Colors = {
  // Brand
  primary: '#F15A24',        // Vibrant orange CTA
  primaryDark: '#D14A1A',    // Darker orange (pressed)
  success: '#00BFA6',        // Teal
  warning: '#F7941D',        // Amber/Tertiary
  error: '#FF4757',
  info: '#3B82F6',

  // Backgrounds (Light/Warm — Claymorphism)
  background: '#FFF5F0',     // Warm cream
  surface: '#FFFFFF',        // White cards
  surfaceElevated: '#FFFFFF',
  border: '#F0E6F6',         // Soft lavender border

  // Text (Secondary = Secondary color, Neutral = Neutral color)
  textPrimary: '#1A1853',    // Dark navy (Secondary)
  // Contraste medido sobre `background` (#FFF5F0), que es donde vive casi
  // todo el texto: #64748B daba 4.44:1, a un pelo del 4.5 de WCAG AA.
  textSecondary: '#5E6B7E',  // Slate gray (Neutral) — 5.0:1 sobre crema
  // Pistas, marcadores de posición y lo deshabilitado. #94A3B8 daba 2.4:1 y
  // las pistas no se leían al sol; esto da 3.3:1, que es lo que se pide a un
  // icono o a un texto que no es el contenido.
  textDisabled: '#7C8AA0',   // Lighter slate

  // Texto de color sobre fondo claro (ciclo 88). Los acentos de arriba son
  // para rellenos, iconos y bordes: como color de LETRA no llegan a 4.5:1
  // —el naranja da 3.1 sobre crema, el teal 2.3, el ámbar 2.3—. Estas son las
  // mismas tintas un tono más oscuras, todas ≥ 4.5:1 sobre surface, background
  // y chipBg.
  primaryText: '#BD3F17',
  successText: '#007A6B',
  warningText: '#A85200',
  errorText: '#CC2B3B',
  infoText: '#2563EB',

  // Semantic
  online: '#00BFA6',
  offline: '#64748B',
  mapRoute: '#F15A24',
  mapStore: '#F15A24',     // recojo: el naranja de marca, no el ámbar de aviso
  mapDelivery: '#00BFA6',

  // Fondo con opacidad baja (para badges/alertas sutiles)
  errorBg: '#FF475710',      // ~6% error
  warningBg: '#F7941D12',    // ~7% warning
  successBg: '#00BFA618',    // ~9% success
  chipBg: '#FEF0E8',         // Tint very light of primary

  // Huesos de los skeletons de carga: se distinguen tanto sobre `surface`
  // (blanco) como sobre `background` (crema) sin parecer un bloque gris frío.
  skeleton: '#F0E4DC',

  // ── Neutros puros ──
  // `white` es la letra/icono SOBRE un relleno de color (botón naranja, banner)
  // y el blanco de dibujos; para el fondo de una tarjeta va `surface`.
  white: '#FFFFFF',
  black: '#000000',             // solo `shadowColor`

  // ── Sobre un relleno de color o una foto ──
  onPrimaryMuted: 'rgba(255,255,255,0.8)',   // texto secundario sobre naranja/foto
  onPrimarySubtle: 'rgba(255,255,255,0.25)', // pastilla translúcida sobre naranja/foto
  surfaceGlass: 'rgba(255,255,255,0.92)',    // tarjeta flotante sobre el mapa

  // ── Velos ──
  overlay: 'rgba(26,24,83,0.45)',     // fondo de toda hoja, modal y diálogo
  overlayPhoto: 'rgba(0,0,0,0.62)',   // visor de foto a pantalla completa
  imageScrim: 'rgba(0,0,0,0.38)',     // degradado para leer texto sobre una foto
  shadow: 'rgba(26,24,83,0.28)',      // sombra dibujada (pie del pin)

  // ── Bordes y fondos de estado (complementan *Bg) ──
  primaryBorder: '#FCDCCB',
  borderWarm: '#E6D2C7',              // borde de inputs del login
  warningBorder: '#F7941D47',         // ~28 %
  successBorder: '#00BFA640',         // ~25 %
  infoBg: '#3B82F612',                // ~7 %
  errorSurface: '#FFF1F2',            // fondo opaco de alerta de error
  errorBorder: '#F2B8C0',
};

// React Navigation Theme — Light/Warm for Claymorphism
export const NavigationTheme = {
  dark: false,
  colors: {
    primary: Colors.primary,
    background: Colors.background,
    card: Colors.surface,
    text: Colors.textPrimary,
    border: Colors.border,
    notification: Colors.primary,
  },
  fonts: {
    regular: { fontFamily: 'NunitoSans_400Regular', fontWeight: '400' as const },
    medium: { fontFamily: 'NunitoSans_500Medium', fontWeight: '500' as const },
    bold: { fontFamily: 'NunitoSans_700Bold', fontWeight: '700' as const },
    heavy: { fontFamily: 'NunitoSans_800ExtraBold', fontWeight: '900' as const },
  },
};

// Keep backward compatibility
export const NavigationDarkTheme = NavigationTheme;

/**
 * Mezcla un color con el fondo y devuelve el resultado OPACO.
 *
 * Existe por un artefacto de Android: `elevation` dibuja la sombra según el
 * contorno de la vista, y si el fondo es semitransparente —`Colors.primary +
 * '22'` y compañía— la sombra se ve A TRAVÉS del relleno y aparece como un
 * rectángulo gris dentro del componente. Se veía en el interruptor de
 * disponibilidad del repartidor y en el botón de chat.
 *
 * Con el color ya compuesto, el fondo es opaco, la sombra queda por fuera y el
 * aspecto es idéntico al que se buscaba con el alfa.
 *
 * @param color color de acento, en `#RRGGBB`
 * @param alpha 0..1 — la misma proporción que tendría el sufijo hexadecimal
 * @param base  sobre qué se apoya; por defecto la superficie de las tarjetas
 */
export function tint(color: string, alpha: number, base: string = Colors.surface): string {
  const leer = (hex: string): [number, number, number] => {
    const limpio = hex.replace('#', '')
    return [
      parseInt(limpio.slice(0, 2), 16),
      parseInt(limpio.slice(2, 4), 16),
      parseInt(limpio.slice(4, 6), 16),
    ]
  }
  const [r1, g1, b1] = leer(base)
  const [r2, g2, b2] = leer(color)
  const mezclar = (a: number, b: number) => Math.round(a * (1 - alpha) + b * alpha)
  const hex = (n: number) => n.toString(16).padStart(2, '0')
  return `#${hex(mezclar(r1, r2))}${hex(mezclar(g1, g2))}${hex(mezclar(b1, b2))}`
}

const LEGIBLE: Record<string, string> = {
  [Colors.primary]: Colors.primaryText,
  [Colors.primaryDark]: Colors.primaryText,
  [Colors.success]: Colors.successText,
  [Colors.online]: Colors.successText,
  [Colors.warning]: Colors.warningText,
  [Colors.error]: Colors.errorText,
  [Colors.info]: Colors.infoText,
}

/**
 * La variante de LETRA de un acento (ciclo 88).
 *
 * Para las insignias y etiquetas cuyo color sale de un mapa por estado: el
 * mismo color pinta el fondo tenue, el punto y el texto, y como texto los
 * acentos no llegan a 4.5:1. Lo que no es un acento se devuelve igual.
 */
export function legible(color: string): string {
  return LEGIBLE[color.toUpperCase()] ?? LEGIBLE[color] ?? color
}
