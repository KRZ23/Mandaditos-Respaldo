import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'
const mobile=resolve(import.meta.dirname,'../../mobile'),ts=createRequire(resolve(mobile,'package.json'))('typescript')
const code=ts.transpileModule(readFileSync(resolve(mobile,'src/components/SearchingSheet.tsx'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText
function harness(onDraftChange?:(fee:number)=>void){
  const states:any[]=[],effects:any[]=[],confirmed:number[]=[]
  let si=0,ei=0
  const react={useState:(initial:any)=>{const i=si++;if(!(i in states))states[i]=initial;return[states[i],(value:any)=>{states[i]=value}]},
    useEffect:(run:Function,deps:any[])=>{const i=ei++;if(!effects[i]||deps.some((v,j)=>v!==effects[i][j])){effects[i]=deps;run()}}}
  const jsx=(type:any,props:any)=>({type,props}),token=new Proxy({},{get:(_,key)=>key})
  const exports:any={}
  const mocks:Record<string,any>={react,'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'},
    'react-native':{View:'View',Text:'Text',TouchableOpacity:'Button',ActivityIndicator:'Spinner',Switch:'Switch',StyleSheet:{create:(value:any)=>value}},
    // SearchingSheet dibuja también la ruta (front-post-produccion): para estas pruebas basta un nombre.
    './RutaPuntos':{RutaPuntos:'RutaPuntos'},
    '@expo/vector-icons':{Ionicons:'Icon'},'../theme/colors':{Colors:token},'../theme/claymorphism':{typography:{},radius:token},
    '../utils':{formatCurrency:(value:number)=>`S/ ${value.toFixed(2)}`},'../store/errandDraftStore':{MIN_FEE:3}}
  runInNewContext(code,{exports,require:(id:string)=>{assert.ok(id in mocks,id);return mocks[id]}})
  let tree:any
  const render=(fee=5)=>{si=ei=0;tree=exports.FeeNegotiator({fee,suggested:7,busy:false,onConfirm:(value:number)=>confirmed.push(value),onDraftChange})}
  const nodes=(node:any):any[]=>node&&typeof node==='object'?[node,...[node.props?.children].flat(Infinity).flatMap(nodes)]:[]
  const button=(label:string)=>nodes(tree).find(n=>n.props?.accessibilityLabel===label)
  const textButton=(text:string)=>nodes(tree).find(n=>n.type==='Button'&&JSON.stringify(n.props.children).includes(text))
  render()
  return{render,button,textButton,confirmed}
}
test('Mandaditos conserva el borrador: subir medio sol no publica hasta confirmar',()=>{
  const h=harness();h.button('Subir S/ 0.50').props.onPress();h.render()
  assert.deepEqual(h.confirmed,[])
  h.textButton('Subir').props.onPress();assert.deepEqual(h.confirmed,[5.5])
})
test('Courier reutiliza el control y recibe el precio elegido antes de publicar el destino',()=>{
  const chosen:number[]=[],h=harness(fee=>chosen.push(fee))
  h.button('Subir S/ 0.50').props.onPress()
  assert.deepEqual(chosen,[5.5]);assert.deepEqual(h.confirmed,[])
})
test('respeta el mínimo y permite aceptar la sugerencia sin imponerla',()=>{
  const chosen:number[]=[],h=harness(fee=>chosen.push(fee));h.render(3);h.render(3)
  assert.equal(h.button('Bajar S/ 0.50').props.disabled,true)
  assert.deepEqual(chosen,[])
  h.button('Usar la tarifa sugerida, S/ 7.00').props.onPress();assert.deepEqual(chosen,[7])
})
