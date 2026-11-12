import React,{useCallback,useEffect,useRef,useState} from 'react'
import {ActivityIndicator,KeyboardAvoidingView,Platform,ScrollView,StyleSheet,Text,TouchableOpacity,View} from 'react-native'
import {useFocusEffect,useNavigation,useRoute,type RouteProp} from '@react-navigation/native'
import type {NativeStackNavigationProp} from '@react-navigation/native-stack'
import {useSafeAreaInsets} from 'react-native-safe-area-context'
import {Ionicons} from '@expo/vector-icons'
import {CenterPinMap} from '../../components/CenterPinMap'
import {AutocompleteInput} from '../../components/AutocompleteInput'
import {FeeNegotiator} from '../../components/SearchingSheet'
import {MIN_FEE} from '../../store/errandDraftStore'
import {useSearchInsights} from '../../hooks/useSearchInsights'
import {getTrackingSocket} from '../../ws/trackingSocket'
import {bidService} from '../../services'
import {BidRow} from '../../components/BidRow'
import {ScreenState} from '../../components/ScreenState'
import {useDeviceLocation} from '../../hooks/useDeviceLocation'
import {useReverseGeocode} from '../../hooks/useReverseGeocode'
import {useRoutePreview} from '../../hooks/useRoutePreview'
import {useTrackingSocket} from '../../hooks/useTrackingSocket'
import {useOrderBids} from '../../hooks/useOrderBids'
import {useSilenciarOfertas} from '../../hooks/useSilenciarOfertas'
import {merchantService,orderService,pricingService} from '../../services'
import {notify} from '../../store/feedbackStore'
import {errorMessage} from '../../utils/errorMessage'
import {runCameraCommand,type CameraRef,toLngLat} from '../../components/MapViewSafe'
import {Colors} from '../../theme/colors'
import {typography,radius,clayShadow} from '../../theme/claymorphism'
import type {Coordinates,Order} from '../../types'
import type {CourierStackParamList} from '../../types/navigation'

/** Mismo mapa, búsqueda de dirección y ofertas que Mandados; conserva el pedido de cocina. */
export function CourierDeliveryScreen(){
  const navigation=useNavigation<NativeStackNavigationProp<CourierStackParamList>>()
  const {orderId}=useRoute<RouteProp<CourierStackParamList,'CourierDelivery'>>().params
  const insets=useSafeAreaInsets(),camera=useRef<CameraRef>(null)
  const [order,setOrder]=useState<Order|null>(null),[error,setError]=useState<string|null>(null)
  const [point,setPoint]=useState<Coordinates|null>(null),[address,setAddress]=useState('')
  const [busy,setBusy]=useState(false),[quote,setQuote]=useState<number|null>(null)
  const [typed,setTyped]=useState(false)
  const [addressSelected,setAddressSelected]=useState(false)
  const [panelHeight,setPanelHeight]=useState(320)
  const [offer,setOffer]=useState(MIN_FEE)
  const offerEdited=useRef(false), actionPending=useRef(false)
  const {location,isReal}=useDeviceLocation()
  const {address:resolved,isResolving}=useReverseGeocode(point)
  const fetchOrder=useCallback(async()=>{
    try{setOrder(await orderService.getById(orderId));setError(null)}catch(e){setError(errorMessage(e,'No pudimos cargar el pedido'))}
  },[orderId])
  useFocusEffect(useCallback(()=>{void fetchOrder()},[fetchOrder]))
  useTrackingSocket({orderId,onOrderStatus:()=>{void fetchOrder()}})
  const selecting=!!order?.courierDeliveryPending
  const ready=order?.merchantStatus==='READY'&&order.paymentStatus==='paid'
  const pickup:Coordinates|null=order?.pickupLat!=null&&order.pickupLng!=null?{latitude:order.pickupLat,longitude:order.pickupLng}:null
  const confirmed:Coordinates|null=order?.deliveryLat!=null&&order.deliveryLng!=null?{latitude:order.deliveryLat,longitude:order.deliveryLng}:null
  useEffect(()=>{if(!point&&isReal&&location)setPoint(location)},[point,isReal,location])
  useEffect(()=>{if(resolved&&!typed){setAddress(resolved);setAddressSelected(true)}},[resolved,typed])
  const changePoint=useCallback((p:Coordinates)=>{setPoint(p);setTyped(false);setAddress('');setAddressSelected(false)},[])
  const {route}=useRoutePreview(pickup,selecting?point:confirmed)
  useEffect(()=>{
    if(!pickup||!point||!selecting)return
    let active=true
    const timer=setTimeout(()=>{
      pricingService.quote(pickup,point).then(q=>{if(active){setQuote(q.sugerido);if(!offerEdited.current)setOffer(q.sugerido)}}).catch(()=>{if(active)setQuote(null)})
    },450)
    return()=>{active=false;clearTimeout(timer)}
  },[pickup?.latitude,pickup?.longitude,point?.latitude,point?.longitude,selecting])
  const searching=order?.status==='PENDING_ASSIGNMENT'&&!selecting
  const {suggestion}=useSearchInsights(orderId,searching)
  const {bids,choose,reload}=useOrderBids(orderId,searching)
  useSilenciarOfertas(orderId,true)
  useEffect(()=>{
    const socket=getTrackingSocket()
    const refresh=()=>{void fetchOrder();reload()}
    const feeChanged=(event:{orderId:string})=>{if(event.orderId===orderId)void fetchOrder()}
    socket.on('connect',refresh);socket.on('order:fee',feeChanged)
    return()=>{socket.off('connect',refresh);socket.off('order:fee',feeChanged)}
  },[fetchOrder,reload,orderId])
  const updateFee=async(fee:number)=>{
    if(actionPending.current)return
    actionPending.current=true;setBusy(true)
    try{await orderService.updateDeliveryFee(orderId,fee);await fetchOrder()}
    catch(e){notify.warning('No se cambió tu oferta',errorMessage(e,'Vuelve a intentarlo'))}
    finally{actionPending.current=false;setBusy(false)}
  }
  const reject=async(id:string)=>{
    if(actionPending.current)return
    actionPending.current=true;setBusy(true)
    try{await bidService.reject(orderId,id);reload()}
    catch(e){notify.warning('No se pudo rechazar',errorMessage(e,'Vuelve a intentarlo'))}
    finally{actionPending.current=false;setBusy(false)}
  }
  useEffect(()=>{
    if(order&&['ASSIGNED','PICKED_UP','IN_TRANSIT','DELIVERED','COMPLETED_CONFIRMED','CANCELLED'].includes(order.status))navigation.replace('CourierTracking',{orderId})
  },[order?.status,navigation,orderId])
  const confirm=async()=>{
    if(!point||!addressSelected||address.trim().length<5||!ready||actionPending.current)return
    actionPending.current=true
    setBusy(true)
    try{
      await merchantService.confirmDeliveryDestination(orderId,{deliveryAddress:address.trim(),deliveryLat:point.latitude,deliveryLng:point.longitude,deliveryFee:offer})
      await fetchOrder()
    }catch(e){notify.warning('Revisa la dirección',errorMessage(e,'No pudimos confirmar el destino'))}finally{actionPending.current=false;setBusy(false)}
  }
  const chooseDriver=async(id:string)=>{
    if(actionPending.current)return
    actionPending.current=true;setBusy(true)
    try{const result=await choose(id);if(result.ok)navigation.replace('CourierTracking',{orderId});else notify.warning(result.message)}finally{actionPending.current=false;setBusy(false)}
  }
  if(!order||error)return <ScreenState loading={!order&&!error} error={error} onRetry={fetchOrder}/>
  if(selecting&&!ready)return <View style={[styles.center,{paddingTop:insets.top}]}>
    <Ionicons name="restaurant-outline" size={48} color={Colors.primary}/><Text style={styles.title}>El negocio está preparando tu pedido</Text>
    <Text style={styles.text}>Te avisaremos cuando esté listo para confirmar el destino y elegir repartidor.</Text>
    <TouchableOpacity style={styles.button} onPress={()=>navigation.replace('CourierTracking',{orderId})}><Text style={styles.buttonText}>Ver preparación</Text></TouchableOpacity>
  </View>
  return <KeyboardAvoidingView style={styles.container} behavior={Platform.OS==='ios'?'padding':'height'}>
    <View style={styles.container}>
    <CenterPinMap initialCenter={point??pickup} cameraRef={camera} showPin={selecting} pinColor={Colors.mapDelivery}
      pinTarget={selecting?point:null} onCenterSettled={selecting?changePoint:undefined} bottomInset={panelHeight} topInset={140}
      markers={pickup?[{coords:pickup,color:Colors.mapStore,kind:'package'},...(!selecting&&confirmed?[{coords:confirmed,color:Colors.mapDelivery,kind:'flag' as const}]:[])]:[]}
      fitPoints={!selecting&&pickup&&confirmed?[pickup,confirmed]:undefined} route={route} gesturesEnabled />
    <View style={[styles.top,{top:insets.top+8}]}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Volver al seguimiento" style={styles.back} onPress={()=>navigation.replace('CourierTracking',{orderId})}><Ionicons name="arrow-back" size={22} color={Colors.textPrimary}/></TouchableOpacity>
      <View style={[styles.heading,clayShadow]}><Text style={styles.title}>{selecting?'¿Dónde entregamos tu pedido?':'Elige quién recoge tu pedido'}</Text>
        <Text style={styles.small}>{selecting?'Mueve el mapa o busca tu dirección':'La compra ya está lista en el negocio'}</Text></View>
    </View>
    <View onLayout={event=>setPanelHeight(Math.round(event.nativeEvent.layout.height))} style={[styles.panel,clayShadow,{paddingBottom:Math.max(insets.bottom,16)}]}>
      <ScrollView keyboardShouldPersistTaps="handled" style={styles.scroll} contentContainerStyle={styles.panelContent}>
        <View style={styles.pickup}><Ionicons name="storefront" size={20} color={Colors.primary}/><View style={styles.flex}>
          <Text style={styles.label}>RECOJO · {order.merchantName}</Text><Text style={styles.small} numberOfLines={2}>{order.pickupAddress}</Text>
          <Text style={styles.small} numberOfLines={2}>{order.itemDescription}</Text></View></View>
        {selecting?<>
          <AutocompleteInput value={address} onChangeText={text=>{setAddress(text);setTyped(true);setAddressSelected(false)}} icon="location" iconColor={Colors.mapDelivery}
            placeholder="Dirección de entrega" onSelectAddress={(text,p)=>{setPoint(p);setAddress(text);setTyped(true);setAddressSelected(true);runCameraCommand(()=>camera.current?.easeTo({center:toLngLat(p),duration:400}))}}/>
          <Text style={styles.small}>{isResolving?'Buscando dirección del punto…':quote?`Reparto sugerido: S/ ${quote.toFixed(2)}. Se paga al recibir.`:'Ofrece tu precio por el reparto. El repartidor puede aceptar o proponer otro.'}</Text>
          <FeeNegotiator fee={offer} suggested={quote} busy={busy} onDraftChange={fee=>{offerEdited.current=true;setOffer(fee)}} onConfirm={fee=>{offerEdited.current=true;setOffer(fee)}}/>
          <TouchableOpacity accessibilityRole="button" style={[styles.button,(!point||!addressSelected||address.trim().length<5||busy)&&styles.disabled]} disabled={!point||!addressSelected||address.trim().length<5||busy} onPress={confirm}>
            {busy?<ActivityIndicator color={Colors.white}/>:<Text style={styles.buttonText}>Publicar mi oferta y buscar repartidor</Text>}
          </TouchableOpacity>
        </>:<>
          <Text style={styles.text}>Entrega: {order.deliveryAddress}</Text>
          <Text style={styles.title}>{bids.length?`${bids.length} ofertas para elegir`:'Buscando repartidor'}</Text>
          <Text style={styles.small}>Oferta publicada: S/ {Number(order.deliveryFee).toFixed(2)}. El precio que aceptes se paga al recibir.</Text>
          {!bids.length?<FeeNegotiator fee={Number(order.deliveryFee)} suggested={suggestion?.suggested??null} busy={busy} onConfirm={updateFee}/>:null}
          {bids.map(bid=><View key={bid.id} style={{gap:8}}><BidRow bid={bid} onChoose={chooseDriver} busy={busy}/>
            <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={()=>reject(bid.id)}><Text style={[styles.text,{textAlign:'center',color:Colors.error}]}>Rechazar oferta</Text></TouchableOpacity></View>)}
          {!bids.length?<ActivityIndicator color={Colors.primary}/>:null}
        </>}
      </ScrollView>
    </View>
    </View>
  </KeyboardAvoidingView>
}
const styles=StyleSheet.create({
  container:{flex:1,backgroundColor:Colors.background},flex:{flex:1},top:{position:'absolute',left:16,right:16,flexDirection:'row',alignItems:'flex-start',gap:10},
  back:{width:42,height:42,borderRadius:21,alignItems:'center',justifyContent:'center',backgroundColor:Colors.surface},heading:{flex:1,padding:14,gap:5,borderRadius:radius.lg,backgroundColor:Colors.surface},
  title:{...typography.bodyBold,color:Colors.textPrimary,fontSize:18,lineHeight:25},small:{...typography.small,color:Colors.textSecondary,lineHeight:18},text:{...typography.caption,color:Colors.textPrimary,lineHeight:21},
  panel:{position:'absolute',bottom:0,left:0,right:0,maxHeight:'58%',backgroundColor:Colors.surface,borderTopLeftRadius:24,borderTopRightRadius:24,paddingTop:18},
  scroll:{flexShrink:1},panelContent:{paddingHorizontal:20,gap:14,paddingBottom:8},pickup:{flexDirection:'row',alignItems:'flex-start',gap:10},label:{...typography.small,color:Colors.primaryText,fontFamily:'NunitoSans_800ExtraBold',marginBottom:4},
  button:{minHeight:50,paddingHorizontal:16,paddingVertical:13,borderRadius:radius.lg,backgroundColor:Colors.primary,justifyContent:'center',alignItems:'center'},buttonText:{...typography.bodyBold,color:Colors.white,textAlign:'center'},disabled:{opacity:.5},
  center:{flex:1,justifyContent:'center',alignItems:'center',padding:24,gap:16,backgroundColor:Colors.background},
})
