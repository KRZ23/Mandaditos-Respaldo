/** Prioridad comercial del inicio de Courier; no cambia el catálogo ni el checkout. */
export function courierPriority(kind: string): number {
  return ({ RESTAURANTE: 0, OTRO: 0, LICORERIA: 1, FARMACIA: 2 } as Record<string,number>)[kind] ?? 3
}
export function inCourierFocus(kind: string): boolean { return courierPriority(kind)<3 }
