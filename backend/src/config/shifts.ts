/**
 * Ciclo 60: Configuración de turnos para repartidores.
 *
 * Los drivers pagan una suscripción por acceso a un turno.
 * Compra externa por ahora — el admin asigna manualmente.
 */

export const SHIFT_CONFIG = {
  MORNING: {
    label: 'Turno Diurno',
    hours: '06:00 – 18:00',
    price: 20.00,
    description: 'Acceso a órdenes de 6:00 AM a 6:00 PM',
  },
  NIGHT: {
    label: 'Turno Nocturno',
    hours: '18:00 – 06:00',
    price: 20.00,
    description: 'Acceso a órdenes de 6:00 PM a 6:00 AM',
  },
  BOTH: {
    label: 'Ambos Turnos',
    hours: '06:00 – 06:00',
    price: 30.00,
    description: 'Acceso ilimitado las 24 horas',
  },
} as const;

export type ShiftType = keyof typeof SHIFT_CONFIG;

/** DESACTIVADO: compra externa por ahora */
export const SHIFT_PURCHASE_ENABLED = false;

/** Zona horaria del negocio */
export const BUSINESS_TIMEZONE = 'America/Lima';
