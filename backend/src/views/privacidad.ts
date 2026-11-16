import { APP, EMPRESA, SOPORTE, envolverPagina } from './legalLayout'
import { DIAS_CHAT_COMERCIO } from '../services/chatComercio'
import {
  DIAS_COPIA_ARCHIVOS_ELIMINADOS,
  DIAS_COPIA_BASE,
  DIAS_DE_CHAT,
  DIAS_DE_RASTRO_GPS,
  TERMS_VERSION,
} from '../config/legal'

// ============================================================
// Política de privacidad (ciclo 67)
// ============================================================
// Play bloquea el envío sin una URL pública con la política, y la pantalla de
// consentimiento de Google la pide para "Continuar con Google" (plan 90).
//
// Está escrita contra lo que el código hace de verdad, no contra una plantilla:
// cada dato que se nombra acá existe en una tabla, y cada plazo que se promete
// lo cumple un barrido o una ley. El plazo del rastro de ubicación se importa
// de `config/legal` a propósito — si alguien cambia el número allá, esta
// página cambia sola y no queda mintiendo.
//
// Ciclo 71: ese plazo lo ejecuta `fn_purgar_gps_history(30)`, un trabajo de
// pg_cron que existe desde el ciclo 37. El barrido en Node que el ciclo 67
// agregó con 90 días lo duplicaba y lo contradecía: la base ya borraba a los
// 30, así que la página prometía guardar el triple de lo que se guardaba.
//
// NO es un documento revisado por un abogado. Dice lo que el sistema hace; el
// encuadre legal (base de licitud, derechos ARCO, el rol de la Ley 29733 y su
// reglamento) tiene que revisarlo alguien con título antes de publicarlo.

/** Se actualiza a mano cuando cambia el texto: es lo que mira el usuario. */
const ACTUALIZADA = TERMS_VERSION

const CONTENIDO = `
<div class="tarjeta">
  <p>Esta política explica qué datos recoge la aplicación <strong>${APP}</strong>,
     para qué los usa, con quién los comparte y cuánto los guarda. Aplica a las
     tres formas de usarla: como cliente, como repartidor y como comercio.</p>
  <p>El responsable del tratamiento es <strong>${EMPRESA}</strong>. Para
     cualquier consulta o para ejercer tus derechos, escribí a
     <a href="mailto:${SOPORTE}">${SOPORTE}</a>.</p>
</div>

<h2>Qué recogemos y para qué</h2>
<table>
  <tr><th>Dato</th><th>Para qué</th></tr>
  <tr>
    <td>Nombre, correo y teléfono</td>
    <td>Crear tu cuenta, identificarte y que el cliente y el repartidor puedan
        coordinar la entrega.</td>
  </tr>
  <tr>
    <td>DNI</td>
    <td>Que cada persona tenga una sola cuenta. Lo pedimos al registrarte; no
        lo mostramos a repartidores ni a comercios y no lo consultamos con
        RENIEC.</td>
  </tr>
  <tr>
    <td>Fecha de nacimiento</td>
    <td>Comprobar que eres mayor de 18 años, que es la edad mínima para usar
        el servicio. Calculamos tu edad a partir de ella; no la mostramos a
        nadie.</td>
  </tr>
  <tr>
    <td>Si entras con Google: tu nombre, tu correo y un identificador de tu
        cuenta de Google</td>
    <td>Crear tu cuenta o reconocerla la próxima vez, sin contraseña. Google nos
        los manda firmados y los comprobamos en nuestro servidor. No recibimos
        tu contraseña de Google, ni tus contactos, ni acceso a tu correo, y no
        guardamos tu foto de Google.</td>
  </tr>
  <tr>
    <td>Foto de perfil (opcional)</td>
    <td>Que puedan reconocerte en la puerta. Se puede quitar cuando quieras.</td>
  </tr>
  <tr>
    <td>Direcciones y coordenadas del pedido</td>
    <td>Calcular la ruta y la tarifa, y llevar el encargo.</td>
  </tr>
  <tr>
    <td>Ubicación precisa del repartidor, también en segundo plano</td>
    <td>Mostrarle al cliente dónde viene su pedido mientras la entrega está en
        curso. Solo se recoge de repartidores y solo con el turno activo.</td>
  </tr>
  <tr>
    <td>Documentos del repartidor (DNI, licencia, SOAT, registro MTC)</td>
    <td>Verificar que quien reparte puede hacerlo legalmente.</td>
  </tr>
  <tr>
    <td>Mensajes y fotos del chat con el repartidor</td>
    <td>Coordinar la entrega. Van <strong>cifrados de punta a punta</strong>:
        el servidor guarda los bytes y no puede leerlos.</td>
  </tr>
  <tr>
    <td>Mensajes del chat con el local</td>
    <td>Coordinar un pedido de comida y su reembolso. <strong>No</strong> van cifrados de
        punta a punta: los lee el equipo del local que te atiende y, si presentas un
        reclamo, nuestro equipo de soporte para resolverlo.</td>
  </tr>
  <tr>
    <td>Historial de pedidos, cobros y reembolsos</td>
    <td>Cobrar, pagar al repartidor, emitir comprobantes y resolver reclamos.</td>
  </tr>
  <tr>
    <td>Identificador de notificaciones del teléfono</td>
    <td>Avisarte cuando tu pedido cambia de estado.</td>
  </tr>
</table>

<h2>Datos de terceros</h2>
<p>Cuando mandas un encargo a otra persona nos das su nombre, teléfono y
   dirección. Los usamos solo para esa entrega y no para contactarla por otro
   motivo. Al escribirlos, confirmas que tienes su permiso para dárnoslos.</p>

<h2>Pagos</h2>
<p>Los pagos de los pedidos a comercios, con tarjeta o Yape, los procesa
   <strong>Mercado Pago</strong>, y el dinero va a la cuenta del comercio.
   <strong>Los datos de tu tarjeta nunca llegan a nuestros servidores</strong>:
   la tarjeta se escribe en la página de Mercado Pago, y el celular y el código
   de Yape viajan directo a Mercado Pago. Nos devuelve solo un identificador de
   la operación y si salió bien. Guardamos el monto, el método y ese
   identificador para la contabilidad. Para cobrar, Mercado Pago recibe tu
   correo electrónico.</p>
<p>Si el comercio cobra con su propio QR de Yape, le pagas directo desde tu app
   y nos subes la <strong>captura del pago</strong>. La guardamos como respaldo
   del pedido para resolver reclamos: la ven solo tú, ese comercio y el equipo de
   la plataforma, nunca se publica. Al comercio le mostramos tu primer nombre y la
   inicial del apellido para que encuentre tu pago, y si hay que devolverte
   dinero, tu celular.</p>

<h2>Con quién se comparten</h2>
<ul>
  <li><strong>Entre las partes del pedido.</strong> El repartidor ve la
      dirección y el teléfono de contacto; el cliente ve el nombre, la foto y
      la ubicación en vivo del repartidor. Nada más.</li>
  <li><strong>Proveedores que hacen funcionar el servicio:</strong> el
      procesador de pagos, el proveedor de alojamiento de la base de datos, el
      proveedor donde se guardan las copias de seguridad (cifradas), el
      servicio de notificaciones y el de correo. Tratan los datos por encargo
      nuestro y para nada más.</li>
  <li><strong>Google</strong>, solo si eliges “Continuar con Google”: Google
      sabe que entraste a ${APP} con tu cuenta. No le mandamos nada de lo que
      haces en la app.</li>
  <li><strong>Autoridades</strong>, cuando una norma o una orden lo exija.</li>
</ul>
<p><strong>No vendemos datos personales ni los usamos para publicidad de
   terceros.</strong></p>

<h2>Cuánto los guardamos</h2>
<table>
  <tr><th>Dato</th><th>Plazo</th></tr>
  <tr>
    <td>Rastro de ubicación del repartidor</td>
    <td>${DIAS_DE_RASTRO_GPS} días, y después se borra solo.</td>
  </tr>
  <tr>
    <td>Mensajes y fotos del chat con el repartidor</td>
    <td>${DIAS_DE_CHAT} días después de cerrado el pedido.</td>
  </tr>
  <tr>
    <td>Mensajes del chat con el local</td>
    <td>${DIAS_CHAT_COMERCIO / 365} años: es la prueba de lo acordado si hay un reclamo.</td>
  </tr>
  <tr>
    <td>Datos de tu cuenta</td>
    <td>Mientras la cuenta exista. Al borrarla desaparecen del servicio; las
        copias de seguridad se explican más abajo.</td>
  </tr>
  <tr>
    <td>Pedidos, cobros y reembolsos</td>
    <td>El plazo que exige la normativa contable y tributaria. Tras borrar la
        cuenta quedan sin tu nombre.</td>
  </tr>
  <tr>
    <td>Copias de seguridad</td>
    <td>Son copias cifradas, guardadas fuera del servidor. Un dato que borras
        puede seguir en la copia de la base de datos hasta ${DIAS_COPIA_BASE}
        días. Una foto o un documento que se borra sale de la copia de
        archivos a los ${DIAS_COPIA_ARCHIVOS_ELIMINADOS} días.</td>
  </tr>
  <tr>
    <td>Reclamos del Libro de Reclamaciones</td>
    <td>Dos años, como manda el D.S. 011-2011-PCM.</td>
  </tr>
</table>

<h2>Tus derechos</h2>
<p>Puedes pedirnos acceder a tus datos, corregirlos, borrarlos u oponerte a
   ciertos tratamientos, según la Ley 29733 de Protección de Datos Personales.
   Varias cosas las puedes hacer tú mismo desde la app: cambiar tu nombre y
   teléfono, poner o quitar tu foto y
   <a href="/borrar-cuenta">borrar tu cuenta</a>. Para lo demás, escríbenos a
   <a href="mailto:${SOPORTE}">${SOPORTE}</a>.</p>

<h2>Seguridad</h2>
<p>Las contraseñas se guardan cifradas con bcrypt y nunca en claro. El chat con
   el repartidor va cifrado de punta a punta; el chat con el local no, por lo
   explicado arriba. Las fotos y los documentos no se sirven desde una
   carpeta pública: cada descarga exige sesión. Las copias de seguridad se
   cifran antes de salir del servidor. Todo el tráfico entre la app y
   el servidor viaja por HTTPS.</p>

<h2>Menores</h2>
<p>El servicio es para mayores de 18 años. No recogemos datos de menores a
   sabiendas; si detectamos una cuenta de un menor, la damos de baja.</p>

<h2>Cambios</h2>
<p>Si esta política cambia, actualizamos la fecha de arriba y avisamos dentro de
   la app cuando el cambio sea importante.</p>
`

export function paginaPrivacidad(): string {
  return envolverPagina({
    titulo: 'Política de privacidad',
    contenido: CONTENIDO,
    actualizado: ACTUALIZADA,
  })
}
