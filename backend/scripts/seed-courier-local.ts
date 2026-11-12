/** Datos ficticios para Courier. Solo Docker local; nunca se ejecuta como migración. */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { deflateSync } from 'node:zlib'
import dotenv from 'dotenv'
import bcrypt from 'bcrypt'

const root = resolve(import.meta.dirname, '..')
dotenv.config({ path: resolve(root, '.env') })
const docker = dotenv.parse(readFileSync(resolve(root, '.env.docker')))
const connection = new URL(process.env.DATABASE_URL!)
if (!['localhost', '127.0.0.1'].includes(connection.hostname) || connection.port !== docker.PGPORT ||
    decodeURIComponent(connection.pathname.slice(1)) !== docker.POSTGRES_DB ||
    decodeURIComponent(connection.username) !== (docker.PGUSER || docker.POSTGRES_USER) ||
    decodeURIComponent(connection.password) !== docker.POSTGRES_PASSWORD) throw Error('Solo se permite la base Docker local')

const id = (key: string) => {
  const hex = createHash('sha256').update(`courier-demo-local-2026:${key}`).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}
// Imagen de prueba con texto; no contiene un QR ni una cuenta de cobro real.
function demoImage() {
  const width = 480, height = 280
  const pixels = Buffer.alloc((width * 3 + 1) * height, 255)
  for (let y = 0; y < height; y++) pixels[y * (width * 3 + 1)] = 0
  const font: Record<string, string[]> = {
    D:['11110','10001','10001','10001','10001','10001','11110'], E:['11111','10000','10000','11110','10000','10000','11111'],
    M:['10001','11011','10101','10101','10001','10001','10001'], O:['01110','10001','10001','10001','10001','10001','01110'],
    N:['10001','11001','11001','10101','10011','10011','10001'], P:['11110','10001','10001','11110','10000','10000','10000'],
    A:['01110','10001','10001','11111','10001','10001','10001'], G:['01111','10000','10000','10111','10001','10001','01110'],
    R:['11110','10001','10001','11110','10100','10010','10001'], ' ':['00000','00000','00000','00000','00000','00000','00000'],
  }
  for (const [text, yStart, scale] of [['DEMO', 45, 10], ['NO PAGAR', 170, 7]] as const) {
    const xStart = Math.floor((width - text.length * 6 * scale) / 2);
    [...text].forEach((letter, index) => font[letter].forEach((row, y) => [...row].forEach((bit, x) => {
      if (bit !== '1') return
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
        const offset = (yStart + y * scale + dy) * (width * 3 + 1) + 1 + (xStart + (index * 6 + x) * scale + dx) * 3
        pixels[offset] = 220; pixels[offset + 1] = 45; pixels[offset + 2] = 60
      }
    })))
  }
  function chunk(name: string, data: Buffer) {
    const body = Buffer.concat([Buffer.from(name), data])
    let crc = 0xffffffff
    for (const byte of body) { crc ^= byte; for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0) }
    const size = Buffer.alloc(4), checksum = Buffer.alloc(4)
    size.writeUInt32BE(data.length); checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0)
    return Buffer.concat([size, body, checksum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))])
}

type Product = [string, number, string]
const shops: { slug: string; name: string; kind: string; lat: number; lng: number; address: string; categories: [string, Product[]][]; promo: { name: string; kind: string; value?: number; scope: string; min?: number; buy?: number; pay?: number } }[] = [
  { slug:'pollo', name:'Brasa del Puerto · Demo', kind:'RESTAURANTE', lat:-5.0888, lng:-81.1138, address:'Av. Miguel Grau 210, Paita (local ficticio)',
    categories:[['Pollos y combos', [['Cuarto de pollo',18,'Papas, ensalada y cremas.'],['Medio pollo',34,'Ideal para dos, con papas y ensalada.'],['Combo familiar',62,'Pollo entero, papas, ensalada y chicha.']]],['Bebidas', [['Chicha morada 1 L',8,'Preparada en casa.'],['Maracuyá 1 L',9,'Refresco de fruta.']]]],
    promo:{name:'20% en pollos y combos',kind:'PORCENTAJE',value:20,scope:'CATEGORIA'} },
  { slug:'pizza', name:'Pizza Faro · Demo', kind:'RESTAURANTE', lat:-5.0855, lng:-81.1118, address:'Jirón Junín 145, Paita (local ficticio)',
    categories:[['Pizzas', [['Pizza americana personal',22,'Jamón, mozzarella y salsa de tomate.'],['Pizza hawaiana',25,'Jamón, piña y mozzarella.'],['Pizza vegetariana',24,'Pimiento, champiñón y aceitunas.']]],['Complementos', [['Pan al ajo',7,'Cuatro unidades.'],['Limonada 1 L',8,'Limonada fresca.']]]],
    promo:{name:'Americana a S/ 16.90',kind:'PRECIO_FIJO',value:16.9,scope:'ITEM'} },
  { slug:'bodega', name:'Bodega La Esquina · Demo', kind:'BODEGA', lat:-5.0912, lng:-81.1151, address:'Calle Arequipa 340, Paita (local ficticio)',
    categories:[['Despensa', [['Arroz 1 kg',5,'Bolsa de arroz extra.'],['Aceite vegetal 1 L',10,'Botella sellada.'],['Pack de galletas',8,'Seis paquetes variados.']]],['Bebidas', [['Agua sin gas 2.5 L',5,'Botella familiar.'],['Néctar de durazno 1 L',6,'Envase de un litro.']]]],
    promo:{name:'S/ 5 menos desde S/ 30',kind:'MONTO',value:5,scope:'PEDIDO',min:30} },
  { slug:'dulces', name:'Dulce Marea · Demo', kind:'OTRO', lat:-5.0872, lng:-81.1161, address:'Jirón Bolívar 180, Paita (local ficticio)',
    categories:[['Postres', [['Brownie de chocolate',7,'Porción individual.'],['Tres leches',10,'Porción refrigerada.'],['Cheesecake de maracuyá',12,'Porción con cobertura de fruta.']]],['Bebidas', [['Café americano',6,'Vaso de 250 ml.'],['Chocolate caliente',8,'Vaso de 250 ml.']]]],
    promo:{name:'Brownies 2x1',kind:'CANTIDAD',scope:'ITEM',buy:2,pay:1} },
  { slug:'cuidado', name:'Botica Costa Salud · Demo', kind:'FARMACIA', lat:-5.0899, lng:-81.1103, address:'Av. Bolognesi 420, Paita (local ficticio)',
    categories:[['Cuidado personal', [['Protector solar FPS 50',35,'Envase sellado, 50 ml.'],['Jabón líquido 250 ml',12,'Higiene diaria.'],['Alcohol en gel 250 ml',9,'Envase con dispensador.']]],['Accesorios', [['Caja de curitas',6,'Diez unidades.'],['Agua 625 ml',2.5,'Botella personal.']]]],
    promo:{name:'10% en cuidado personal',kind:'PORCENTAJE',value:10,scope:'CATEGORIA'} },

  { slug:'licoreria', name:'Licorería Faro Nocturno · Demo', kind:'LICORERIA', lat:-5.0864, lng:-81.1132, address:'Av. San Martín 250, Paita (local ficticio)',
    categories:[['Cervezas y licores', [['Pack de cerveza rubia x6',24,'Seis botellas de 330 ml. Solo mayores de edad.'],['Vino tinto 750 ml',30,'Botella sellada. Solo mayores de edad.'],['Pisco quebranta 750 ml',38,'Botella sellada. Solo mayores de edad.']]],['Complementos', [['Agua sin gas 2.5 L',5,'Botella familiar.'],['Gaseosa 1.5 L',7,'Botella sellada.']]]],
    promo:{name:'10% en cervezas y licores',kind:'PORCENTAJE',value:10,scope:'CATEGORIA'} },
]

// Fotografías de muestra de Unsplash, descargadas al servidor LOCAL.
const photos: Record<string, string> = {
  pollo:'photo-1532550907401-a500c9a57435', pizza:'photo-1513104890138-7c749659a591',
  bodega:'photo-1542838132-92c53300491e', dulces:'photo-1578985545062-69928b1d9587',
  cuidado:'photo-1556229010-6c3f2c9ca5f8', licoreria:'photo-1510812431401-41d2bd2722f3',
  refresco:'photo-1600271886742-f049cd451bba', pan:'photo-1509440159596-0249088772ff',
  arroz:'photo-1586201375761-83865001e31c', aceite:'photo-1474979266404-7eaacbcd87c5',
  galletas:'photo-1499636136210-6f4ee915583e', agua:'photo-1548839140-29a749e1cf4d',
  brownie:'photo-1606313564200-e75d5e30476c', cheesecake:'photo-1533134242443-d4fd215305ad',
  cafe:'photo-1509042239860-f550ce710b93', botica:'photo-1584308666744-24d5c474f2ae',
  cerveza:'photo-1608270586620-248524c67de9',
}
const productPhotos: Record<string, string[]> = {
  pollo:['pollo','pollo','pollo','refresco','refresco'],
  pizza:['pizza','pizza','pizza','pan','refresco'],
  bodega:['arroz','aceite','galletas','agua','refresco'],
  dulces:['brownie','dulces','cheesecake','cafe','cafe'],
  cuidado:['cuidado','cuidado','cuidado','botica','agua'],
  licoreria:['cerveza','licoreria','licoreria','agua','refresco'],
}
const photoName = (key: string) => `merchant_${id(`photo:${key}`).replaceAll('-', '')}.jpg`

async function main() {
  const { pool, withTransaction } = await import('../src/db')
  const { UPLOADS_DIR } = await import('../src/config/uploads')
  const filename = `merchant_${id('qr-demo').replaceAll('-', '')}.png`
  mkdirSync(UPLOADS_DIR, { recursive:true })
  writeFileSync(resolve(UPLOADS_DIR, filename), demoImage())
  try {
    const { existsSync } = await import('node:fs')
    for (const [key, photo] of Object.entries(photos)) {
      const path = resolve(UPLOADS_DIR, photoName(key))
      if (existsSync(path)) continue
      const response = await fetch(`https://images.unsplash.com/${photo}?auto=format&fit=crop&w=900&q=80&fm=jpg`, { signal: AbortSignal.timeout(25_000) })
      if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) throw Error(`Foto no disponible: ${key} (${response.status})`)
      writeFileSync(path, Buffer.from(await response.arrayBuffer()))
      console.log(`Fotografía descargada: ${key}`)
    }
    const password = await bcrypt.hash('password123', 10)
    await withTransaction(async c => {
      const userId = id('owner')
      await c.query(`INSERT INTO users (id,email,password_hash,first_name,last_name,role)
        VALUES ($1,'courier.demo@mandaditos.test',$2,'Comercios','Demo','MERCHANT') ON CONFLICT (id) DO NOTHING`, [userId,password])
      for (const [shopIndex, shop] of shops.entries()) {
        const merchantId=id(shop.slug)
        await c.query(`INSERT INTO merchants (id,name,kind,address,lat,lng,status,is_open,default_prep_minutes,close_margin_minutes,
          delivery_radius_km,commission_rate,payment_mode,payment_qr_file_name,payment_qr_holder,payment_qr_phone,immediate_dispatch)
          VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE',true,$7,10,8,0,'QR_MANUAL',$8,'DEMO - NO REALIZAR PAGOS',$10,$9)
          ON CONFLICT (id) DO UPDATE SET is_open=true,status='ACTIVE',paused_until=NULL,payment_mode='QR_MANUAL',
            payment_qr_file_name=EXCLUDED.payment_qr_file_name,payment_qr_holder=EXCLUDED.payment_qr_holder,payment_qr_phone=EXCLUDED.payment_qr_phone`,
          [merchantId,shop.name,shop.kind,shop.address,shop.lat,shop.lng,shop.kind==='RESTAURANTE'?20:5,filename,shop.kind!=='RESTAURANTE',`00000000${shopIndex+1}`])
        await c.query(`INSERT INTO merchant_users (merchant_id,user_id,merchant_role,is_on_call) VALUES ($1,$2,'OWNER',true) ON CONFLICT DO NOTHING`,[merchantId,userId])
        const {rows:[local]}=await c.query('SELECT group_id FROM merchants WHERE id=$1',[merchantId])
        await c.query('UPDATE merchants SET logo_file_name=$2 WHERE id=$1',[merchantId,photoName(shop.slug)])
        await c.query('UPDATE merchant_groups SET logo_file_name=$2 WHERE id=$1',[local.group_id,photoName(shop.slug)])
        const {rows:[list]}=await c.query('SELECT list_id FROM merchant_menu_lists WHERE merchant_id=$1 ORDER BY list_id LIMIT 1',[merchantId])
        await c.query('UPDATE menu_lists SET logo_file_name=$2 WHERE id=$1',[list.list_id,photoName(shop.slug)])
        for(let day=0;day<7;day++) {
          await c.query(`INSERT INTO merchant_hours (merchant_id,weekday,opens_at,closes_at)
            SELECT $1,$2,'00:00','23:59:59' WHERE NOT EXISTS (SELECT 1 FROM merchant_hours WHERE merchant_id=$1 AND weekday=$2)`,[merchantId,day])
        }
        for(const [catIndex,[name,products]] of shop.categories.entries()) {
          const categoryId=id(`${shop.slug}:cat:${catIndex}`)
          await c.query(`INSERT INTO menu_categories (id,merchant_id,list_id,name,sort_order) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING`,[categoryId,merchantId,list.list_id,name,catIndex])
          for(const [index,[product,price,description]] of products.entries()) {
            const itemId=id(`${shop.slug}:item:${catIndex}:${index}`)
            await c.query(`INSERT INTO menu_items (id,merchant_id,group_id,name,description,price,sort_order)
              VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,[itemId,merchantId,local.group_id,product,description,price,index])
            const photoKey=productPhotos[shop.slug][catIndex===0?index:shop.categories[0][1].length+index]
            await c.query(`UPDATE menu_items SET photo_url=$2,requires_age_check=$3,sale_starts_at=$4,sale_ends_at=$5 WHERE id=$1`,
              [itemId,`http://localhost:3000/merchant-images/${photoName(photoKey)}`,shop.kind==='LICORERIA' && catIndex===0,
                shop.kind==='LICORERIA' && catIndex===0?'00:00':null,shop.kind==='LICORERIA' && catIndex===0?'23:59:59':null])
            await c.query(`INSERT INTO menu_list_items (list_id,item_id,category_id,sort_order) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,[list.list_id,itemId,categoryId,index])
            if(catIndex===0 && index===0 && ['pollo','pizza','dulces'].includes(shop.slug)) {
              const groupId=id(`${shop.slug}:options`)
              await c.query(`INSERT INTO menu_option_groups (id,item_id,name,min_select,max_select) VALUES ($1,$2,'Agrega una bebida',0,1) ON CONFLICT (id) DO NOTHING`,[groupId,itemId])
              for (const [option,[label,delta]] of [['Chicha personal',4],['Limonada personal',5]].entries()) {
                await c.query(`INSERT INTO menu_options (id,group_id,name,price_delta,sort_order) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING`,[id(`${shop.slug}:option:${option}`),groupId,label,delta,option])
              }
            }
          }
        }
        const promo=shop.promo
        const target=promo.scope==='PEDIDO'?null:promo.scope==='ITEM'?id(`${shop.slug}:item:0:0`):id(`${shop.slug}:cat:0`)
        await c.query(`INSERT INTO menu_promotions (id,merchant_id,name,kind,value,buy_qty,pay_qty,scope,target_id,min_order,conditions_text,starts_at,ends_at,is_active)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now()-interval '1 minute',now()+interval '30 days',true)
          ON CONFLICT (id) DO UPDATE SET starts_at=EXCLUDED.starts_at,ends_at=EXCLUDED.ends_at,is_active=true`,
          [id(`${shop.slug}:promo`),merchantId,promo.name,promo.kind,promo.value??null,promo.buy??null,promo.pay??null,promo.scope,target,promo.min??null,
            `Promoción ficticia para pruebas. ${promo.name}. Vigente 30 días. No acumulable; no incluye reparto.`])
        await c.query('UPDATE menu_promotions SET banner_url=$2 WHERE id=$1',
          [id(`${shop.slug}:promo`),`http://localhost:3000/merchant-images/${photoName(shop.slug)}`])
      }
    })
    const {comprobarDisponibilidad}=await import('../src/services/merchantAvailability')
    const {cartaDelLocal}=await import('../src/services/catalogo')
    const {promosVigentes,aplicarPromo}=await import('../src/services/menuPricing')
    for(const shop of shops) {
      const merchantId=id(shop.slug), available=await comprobarDisponibilidad(merchantId)
      const items=await cartaDelLocal(merchantId), promos=await promosVigentes(merchantId)
      if(!available.abierto || items.length!==5 || promos.length!==1) throw Error(`Datos incompletos: ${shop.name}: ${JSON.stringify(available)}`)
      const first=items.find(i=>i.item_id===id(`${shop.slug}:item:0:0`))!
      const price=aplicarPromo(Number(first.price),first.category_id,first.item_id,promos)
      console.log(JSON.stringify({id:merchantId,name:shop.name,available:available.abierto,products:items.length,promotion:promos[0].name,firstPrice:price.unitPrice}))
    }
    console.log('Cuenta de comercio: courier.demo@mandaditos.test / password123')
  } finally { await pool.end() }
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
