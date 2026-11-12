import {withTransaction} from '../db'
import {CheckoutRechazado} from './merchantOrders'
import {recorrido} from '../routes/pricing'
import {getIo} from '../ws/io'
import {MIN_FEE,roundFee,priceOrder} from '../config/pricing'

/** Publica el mismo pedido pagado, sin crear un mandado ni cobrar de nuevo. */
export async function confirmCourierDestination(orderId:string,clientId:string,input:{deliveryAddress:string;deliveryLat:number;deliveryLng:number;deliveryFee:number}) {
  if(!Number.isFinite(input.deliveryFee)||input.deliveryFee<MIN_FEE)throw new CheckoutRechazado('tarifa_invalida',`La oferta mínima es S/ ${MIN_FEE}.`)
  const result=await withTransaction(async client=>{
    const {rows:[o]}=await client.query<{client_id:string;status:string;payment_status:string;courier_delivery_pending:boolean;merchant_id:string;lat:string;lng:string;delivery_radius_km:string}>(
      `SELECT o.client_id,o.status,o.payment_status,o.courier_delivery_pending,o.merchant_id,o.pickup_lat AS lat,o.pickup_lng AS lng,m.delivery_radius_km
       FROM orders o JOIN merchants m ON m.id=o.merchant_id
       WHERE o.id=$1 AND o.order_kind='MERCHANT' FOR UPDATE OF o`,[orderId])
    if(!o||o.client_id!==clientId)throw new CheckoutRechazado('no_encontrado','Pedido no encontrado.')
    const {rows:[kitchen]}=await client.query<{status:string}>('SELECT status FROM merchant_orders WHERE order_id=$1 FOR UPDATE',[orderId])
    if(o.payment_status!=='paid'||kitchen?.status!=='READY')throw new CheckoutRechazado('no_listo','El comercio debe confirmar que el pedido ya está listo y pagado.')
    if(!o.courier_delivery_pending) {
      if(o.status==='PENDING_ASSIGNMENT')return {ok:true,alreadyConfirmed:true}
      throw new CheckoutRechazado('ya_publicado','Este pedido ya está en reparto.')
    }
    if(o.status!=='PREPARING')throw new CheckoutRechazado('mal_estado','Este pedido ya no admite confirmar el destino.')
    const dist=6371*Math.acos(Math.min(1,Math.max(-1,
      Math.cos(input.deliveryLat*Math.PI/180)*Math.cos(Number(o.lat)*Math.PI/180)*Math.cos((Number(o.lng)-input.deliveryLng)*Math.PI/180)
      +Math.sin(input.deliveryLat*Math.PI/180)*Math.sin(Number(o.lat)*Math.PI/180))))
    if(dist>Number(o.delivery_radius_km))throw new CheckoutRechazado('fuera_de_radio',`El destino debe estar a menos de ${o.delivery_radius_km} km del comercio.`)
    const pickup={lat:Number(o.lat),lng:Number(o.lng)},delivery={lat:input.deliveryLat,lng:input.deliveryLng}
    const {rows:charged}=await client.query('SELECT id FROM payments WHERE order_id=$1 AND provider_payment_id IS NOT NULL',[orderId])
    if(charged.length)throw new CheckoutRechazado('precio_congelado','Este reparto ya tiene un cobro emitido.')
    const fee=roundFee(input.deliveryFee)
    const route=recorrido(pickup,delivery)
    await client.query(`UPDATE orders SET delivery_address=$2,delivery_lat=$3,delivery_lng=$4,delivery_fee=$5,
      route_km=$6,route_min=$7,courier_delivery_pending=false,status='PENDING_ASSIGNMENT',published_at=now(),announced_at=NULL WHERE id=$1`,
      [orderId,input.deliveryAddress,input.deliveryLat,input.deliveryLng,fee,route.km,route.min])
    const pricing=priceOrder(fee)
    await client.query(`UPDATE payments SET total_amount=$2,platform_commission=$3,driver_earnings=$4
      WHERE order_id=$1 AND provider_payment_id IS NULL`,[orderId,pricing.totalAmount,pricing.platformCommission,pricing.driverEarnings])
    return {ok:true,deliveryFee:fee}
  })
  getIo().to(`order:${orderId}`).emit('order:status',{orderId,status:'PENDING_ASSIGNMENT',timestamp:new Date().toISOString()})
  return result
}
