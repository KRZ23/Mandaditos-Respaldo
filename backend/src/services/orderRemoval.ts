import { query, queryOne } from '../db'

/**
 * Borra el pedido solo si no quedó rastro de dinero apuntándole.
 *
 * El diseño del ciclo 38 es que la cancelada se va de la base OLTP: el hecho
 * ya viajó al DW con el trigger del UPDATE, y el historial de la app solo
 * muestra completados. Eso funciona mientras nada financiero la referencie.
 *
 * `merchant_charges` y `refunds` son las dos tablas que apuntan a `orders`
 * SIN `ON DELETE CASCADE`, y no es un olvido: guardan cuánto se le cobró al
 * cliente, la comisión, lo que se le pagó al comercio y la referencia de la
 * pasarela. Borrarlas porque alguien canceló destruiría el rastro del dinero.
 *
 * Cuando ese rastro existe, el pedido se queda con `status = 'CANCELLED'`,
 * que es lo que ya escribió quien llamó acá. La cancelación vale igual; lo
 * único que no ocurre es la limpieza.
 *
 * Antes se hacía `DELETE` a secas y Postgres lo rechazaba con la violación de
 * `merchant_charges_order_id_fkey`: cancelar un pedido de comercio ya pagado
 * devolvía 500 —desde el panel admin y desde el propio local— aunque el
 * estado ya hubiera quedado en CANCELLED. El admin veía un error, reintentaba,
 * y cada reintento volvía a notificar al cliente y a duplicar la auditoría.
 *
 * @returns `true` si el pedido se borró; `false` si se conservó por dinero.
 */
export async function borrarPedidoSiNoTieneDinero(orderId: string): Promise<boolean> {
  const conDinero = await queryOne<{ existe: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM merchant_charges WHERE order_id = $1
       UNION ALL
       SELECT 1 FROM refunds WHERE order_id = $1
     ) AS existe`,
    [orderId],
  )

  if (conDinero?.existe) return false

  await query('DELETE FROM orders WHERE id = $1', [orderId])
  return true
}
