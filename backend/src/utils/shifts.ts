/**
 * Ciclo 60: Utilidades para turnos de repartidores.
 */

import type { ShiftType } from '../config/shifts';

/**
 * Determina el turno actual según la hora en Perú.
 * MORNING = 06:00–18:00, NIGHT = 18:00–06:00
 */
export function getCurrentShift(): ShiftType {
  const now = new Date();
  // Peru = UTC-5
  const hourPeru = (now.getUTCHours() - 5 + 24) % 24;
  return hourPeru >= 6 && hourPeru < 18 ? 'MORNING' : 'NIGHT';
}

/**
 * Verifica si un tipo de suscripción cubre el turno actual.
 * 'BOTH' cubre siempre. 'MORNING' solo cubre MORNING. etc.
 */
export function shiftCoversCurrent(shiftType: ShiftType): boolean {
  const current = getCurrentShift();
  return shiftType === 'BOTH' || shiftType === current;
}

/**
 * Verifica si dos tipos de turno se superponen.
 * 'BOTH' se superpone con todo. Dos turnos del mismo tipo se superponen.
 * MORNING y NIGHT NO se superponen (son turnos complementarios).
 */
export function overlapsShift(a: ShiftType, b: ShiftType): boolean {
  return a === 'BOTH' || b === 'BOTH' || a === b;
}

/**
 * Calcula la hora de inicio del siguiente turno MORNING (06:00 PM Perú).
 */
export function nextMorningStart(): Date {
  const now = new Date();
  const hourPeru = (now.getUTCHours() - 5 + 24) % 24;
  const result = new Date(now);
  // Si ya pasaron las 06:00 PM, el próximo MORNING es mañana
  if (hourPeru >= 18) {
    result.setUTCDate(result.getUTCDate() + 1);
  }
  // 06:00 PM Perú = 11:00 UTC
  result.setUTCHours(11, 0, 0, 0);
  return result;
}

/**
 * Calcula la hora de inicio del siguiente turno NIGHT (06:00 AM Perú).
 */
export function nextNightStart(): Date {
  const now = new Date();
  const hourPeru = (now.getUTCHours() - 5 + 24) % 24;
  const result = new Date(now);
  // Si ya pasaron las 06:00 AM, el próximo NIGHT es esta noche
  if (hourPeru >= 6) {
    // 06:00 PM Perú = 23:00 UTC del día anterior → hoy a las 23:00 UTC
    result.setUTCHours(23, 0, 0, 0);
  } else {
    // Antes de las 6 AM → esta madrugada
    result.setUTCHours(23, 0, 0, 0);
    result.setUTCDate(result.getUTCDate() - 1);
  }
  return result;
}
