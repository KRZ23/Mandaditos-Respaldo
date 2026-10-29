/**
 * Finanzas del panel (ciclo 86). Espejo de `backend/src/services/finanzas.ts`:
 * son dos paquetes sin código compartido, igual que los eventos del socket.
 *
 * Todo importe es un número en soles; el servidor ya los castea a `float8`.
 */

export interface PeriodoFinanzas {
  from: string
  to: string
}

export interface AlertasFinanzas {
  reembolsosFallidos: number
  reembolsosEnCurso: number
  pagosQrSinConfirmar: number
  pedidosSinPagar: number
  comerciosSinCobro: number
  custodiasAbiertas: number
  documentosPorVencer: number
  entregasSinConfirmar24h: number
}

export interface ResumenFinanzas {
  periodo: PeriodoFinanzas
  volumen: {
    total: number
    comida: number
    tarifas: number
    mandados: { pedidos: number; tarifas: number }
    courier: { pedidos: number; comida: number; tarifas: number }
  }
  repartidores: { ganado: number; entregas: number; sinConfirmar: number; activos: number; km: number }
  comercios: {
    pedidosPagados: number
    vendido: number
    descuentos: number
    cobrado: number
    comisiones: number
    netoComercios: number
    reembolsosComercio: number
  }
  plataforma: {
    turnos: number
    turnosVendidos: number
    turnosCancelados: number
    comisiones: number
    reembolsosAbsorbidos: number
    neto: number
  }
  porMetodo: { metodo: string; pedidos: number; monto: number }[]
  porDia: { fecha: string; mandados: number; courier: number; tarifas: number; comida: number }[]
  cancelaciones: { motivo: string; nombre: string; total: number; esPerdida: boolean }[]
  alertas: AlertasFinanzas
}

export type AlertaRepartidor =
  | 'paga_y_no_gana'
  | 'sin_turno'
  | 'en_revision'
  | 'docs_por_vencer'
  | 'custodia'
  | 'abandonos'
  | 'sin_confirmar'

export interface FilaRepartidor {
  driverId: string
  nombre: string
  placa: string | null
  estadoCuenta: 'ACTIVE' | 'PENDING_REVIEW' | 'SUSPENDED'
  entregas: number
  ganado: number
  promedioPorEntrega: number
  km: number
  mandados: { entregas: number; ganado: number }
  courier: { entregas: number; ganado: number }
  turnoPagado: number
  neto: number
  diasActivos: number
  sinConfirmar: number
  abandonos: number
  pesoAbandonos24h: number
  relevosEntregados: number
  calificacion: number | null
  resenas: number
  turnoVigente: boolean
  enLinea: boolean
  ultimaPosicion: string | null
  enCurso: boolean
  custodiaAbierta: boolean
  documentosPorVencer: number
  alertas: AlertaRepartidor[]
}

export interface DetalleRepartidor extends FilaRepartidor {
  periodo: PeriodoFinanzas
  entregasDetalle: {
    orderId: string
    fecha: string
    tipo: 'ERRAND' | 'MERCHANT'
    descripcion: string | null
    comercio: string | null
    km: number
    tarifa: number
    publicada: number | null
    estado: string
    relevo: boolean
  }[]
  turnos: { id: string; tipo: string; estado: string; pagado: number; desde: string; hasta: string; creado: string }[]
  porDia: { fecha: string; entregas: number; ganado: number }[]
}

export type AlertaComercio = 'sin_cobro' | 'qr_sin_confirmar' | 'reembolso_fallido' | 'tarde'

export interface FilaComercio {
  merchantId: string
  nombre: string
  grupoId: string | null
  grupo: string | null
  rubro: string
  estado: string
  modoCobro: string
  cobroConectado: boolean
  pedidos: number
  pagados: number
  vendido: number
  descuentos: number
  cobrado: number
  comision: number
  neto: number
  ticketPromedio: number
  reembolsos: { comercio: number; plataforma: number; fallidos: number }
  cancelados: { motivo: string; total: number }[]
  prepPrometida: number | null
  prepReal: number | null
  pctTarde: number | null
  tarifasGeneradas: number
  calificacion: number | null
  alertas: AlertaComercio[]
}

export interface FilaGrupo {
  grupoId: string | null
  grupo: string
  locales: FilaComercio[]
  pedidos: number
  pagados: number
  vendido: number
  descuentos: number
  cobrado: number
  comision: number
  neto: number
  tarifasGeneradas: number
  reembolsos: { comercio: number; plataforma: number; fallidos: number }
  alertas: AlertaComercio[]
}

export interface DetalleComercio extends FilaComercio {
  periodo: PeriodoFinanzas
  productos: { nombre: string; cantidad: number; importe: number }[]
  porDia: { fecha: string; pedidos: number; cobrado: number }[]
  porMetodo: { metodo: string; pedidos: number; monto: number }[]
  reembolsosDetalle: {
    id: string
    orderId: string
    monto: number
    tipo: string
    motivo: string
    culpa: string
    absorbe: string
    estado: string
    fecha: string
  }[]
}

export type OrdenRepartidores = 'ganado' | 'neto' | 'entregas' | 'abandonos'
