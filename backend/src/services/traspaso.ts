import type { ReleaseResult } from './orderRelease'
import { avisarReserva, avisarUrgencia } from './sugerencias'

// ============================================================
// Lo que pasa después de que un repartidor suelta un mandado (plan 93)
// ============================================================
// `releaseDelivery` decide dentro de su transacción si el mandado vuelve a la
// bolsa como urgente o reserva la primera sugerencia (fase 3). Los avisos van
// acá, después del commit, para que una push lenta nunca deje la transacción
// abierta ni un aviso salga por algo que al final no se guardó.
//
// Se llama desde `releaseDelivery` mismo, así los cuatro sitios que sueltan
// (el repartidor, el barrido, el admin y la suspensión) avisan igual sin que
// ninguno tenga que acordarse.

export async function despuesDeSoltar(resultado: ReleaseResult): Promise<void> {
  if (!resultado.ok || !resultado.order || resultado.agotado) return
  const orderId = resultado.order.id

  // Con sugerencias: al sugerido, o a los admins si no había a quién.
  if (resultado.reserva) return avisarReserva(resultado.reserva, orderId)
  // Sin sugerencias: urgente si se soltó con el encargo encima.
  if (resultado.urgente) return avisarUrgencia(orderId)
}
