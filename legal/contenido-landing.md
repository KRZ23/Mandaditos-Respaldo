# Contenido para la landing de Mandaditos

Texto listo para copiar. Lo que va entre `⟨corchetes⟩` es dato que yo no tengo y tenés que poner vos.

---

## Datos del proveedor

| Dato | Valor |
|---|---|
| Nombre comercial | **Mandaditos** |
| RUC | **10754611915** |
| Razón social | Tus apellidos y nombres según SUNAT — ver abajo |
| Soporte | `soporte.mandaditos@codigma.pe` — ya es el valor por defecto del backend |
| WhatsApp | No hay. Quité el botón; el correo queda como único canal |
| Play Store | No hay. La portada dice "próximamente" en vez de enlazar a nada |
| Libro de Reclamaciones | Existe. Sección 7 con lo que exige la norma |

### Marca y razón social no son lo mismo

El RUC **10754611915** es válido —verificador calculado con el algoritmo de SUNAT: pesos
5,4,3,2,7,6,5,4,3,2; suma 138; resto 6; dígito 5— y empieza en **10**, o sea **persona natural con
negocio**, con el DNI dentro: `10` + `75461191` + `5`. Una S.A.C. tendría RUC que empieza en 20.

Eso no impide operar: una persona natural con negocio puede prestar el servicio, facturar, cobrar
y atender reclamos igual. Lo único que no se puede es **firmar como "S.A.C."**, porque esa sociedad
todavía no existe.

Por eso el producto usa dos nombres distintos, y conviene tener claro cuál va dónde:

| | Qué es | Dónde aparece |
|---|---|---|
| **Nombre comercial** | `Mandaditos` | La marca: portada, ficha de Play, nombre de la app, títulos |
| **Razón social** | Tus apellidos y nombres | Donde la ley pide identificar al proveedor: pie de página, Términos, Libro de Reclamaciones, boletas |

**Tu razón social es tu propio nombre.** En un RUC tipo 10 SUNAT no registra ninguna denominación:
lo que muestra son los apellidos y nombres del titular, y *eso* es la razón social. No hay nada más
que averiguar. Abrí
[SUNAT — Consulta RUC](https://e-consultaruc.sunat.gob.pe/cl-ti-itmrconsruc/FrameCriterioBusquedaWeb.jsp),
buscá el RUC y copiá la cabecera tal cual la muestra: `10754611915 - APELLIDOS NOMBRES`.

### Ya está parametrizado en el código

Antes el nombre estaba escrito a mano en cuatro lugares. Ahora sale de una variable, así que el día
que exista la S.A.C. se cambia una línea por lado y no hay que buscar por todo el repositorio:

| Dónde | Variable |
|---|---|
| Backend (`/privacidad`, `/borrar-cuenta`) | `LEGAL_NAME` y `LEGAL_RUC` en `.env` |
| App (Términos y Condiciones) | `EXPO_PUBLIC_LEGAL_NAME` en `mobile/.env` |

**Las dos tienen que decir exactamente lo mismo**, o la web y la app declaran proveedores distintos.
Van vacías en las plantillas a propósito: es un dato personal tuyo y no corresponde que quede
escrito en el repositorio. Mientras estén vacías, las páginas identifican al proveedor solo por
RUC — alcanza para probar, no para publicar.

Los Términos subieron a versión **2026-09-24** por este cambio, así que **todos los usuarios los
van a tener que aceptar otra vez**. Es lo correcto: cambió quién es la contraparte del contrato, y
eso no es una corrección de redacción.

En este documento dejo `⟨razón social⟩` donde va tu nombre. El RUC ya está puesto.

---

## Antes de copiar nada: qué duplicar y qué enlazar

El backend **ya publica** dos páginas legales, y son las URLs que van en Play Console:

| Página | Dónde vive hoy | Qué hacer en la landing |
|---|---|---|
| Política de privacidad | `⟨dominio-backend⟩/privacidad` | **Enlazar**, no copiar |
| Borrar mi cuenta | `⟨dominio-backend⟩/borrar-cuenta` | **Enlazar**, no copiar |
| Términos y condiciones | Solo dentro de la app | **Publicar en la landing** — hoy no existen en web |

**Por qué no copiar las dos primeras.** El plazo de retención del GPS sale de una constante del
código y lo ejecuta un trabajo de la base; el día que cambie, la página del backend cambia sola y
una copia en la landing se queda mintiendo. Ya nos pasó una vez: la política decía 90 días y la
base borraba a los 30.

**Por qué sí publicar los términos.** Son el único documento que no se puede leer sin instalar la
app, y tanto Play como Indecopi esperan poder leerlos desde afuera.

> Si querés que todo cuelgue de un solo dominio, apuntá `mandaditos.⟨tld⟩` al backend, o hacé que
> la landing redirija `/privacidad` y `/borrar-cuenta` al backend. Lo que no conviene es tener dos
> textos vivos del mismo documento.

> **Si editás el texto de los términos**, hay que subir `TERMS_VERSION` en
> `backend/src/config/legal.ts` **y** en `mobile/src/config/legal.ts`. Ese string es lo que queda
> guardado cuando alguien acepta: si el texto cambia y la versión no, el registro dice que aceptó
> algo que ya no existe.

---

## 1. Portada (hero)

**Titular:** Mandaditos — tu mandado, en minutos

**Bajada:** Pide un mandado o compra en tus comercios favoritos de Paita. Vos ofreces tu precio,
los repartidores cerca contraofertan, y elegís con quién.

**Botones:** `Quiero repartir` · `Soy un comercio`

**Aviso de descarga:** En Google Play, próximamente. Dejanos tu correo y te avisamos.
⟨O quitá el bloque hasta que la app esté publicada — prometer una descarga que no existe es peor
que no mencionarla.⟩

**Debajo, en chico:** Operado por ⟨razón social⟩ · RUC 10754611915 · Paita, Piura

---

## 2. Cómo funciona

Tres pasos, con el mismo orden que la app:

1. **Decinos qué y adónde.** Marcás el punto de recojo y el de entrega en el mapa; la app te
   muestra la distancia de la ruta.
2. **Ofrecé tu precio.** Te sugerimos uno según la distancia y la hora, y te mostramos cuánto es
   por kilómetro. Podés subirlo o bajarlo.
3. **Elegí repartidor.** Los que están cerca te contraofertan. Ves su nombre, sus mandados hechos
   y a qué distancia está. Elegís vos, no un algoritmo.

**Frase de cierre:** El precio del reparto se negocia. No hay tarifa impuesta.

---

## 3. Courier — comercios

**Titular:** Comida, farmacia, licorería y bodegas

**Texto:** Comprá en comercios de Paita desde la app. Pagás los productos con Yape, Plin o tarjeta,
y el reparto lo negociás con el repartidor como en cualquier mandado. En los comercios que no
necesitan preparación, tu pedido sale a buscar repartidor apenas lo confirmás — sin esperas de más.

---

## 4. Para repartidores

**Titular:** Ganá con tu moto, a tu precio

- **Vos ponés el precio.** Ofertás lo que te conviene por cada mandado y el cliente elige.
- **Hoy te quedás con el 100 % de la tarifa.** La plataforma no retiene comisión sobre el reparto.
- **Trabajás por turnos.** Diurno (06:00–18:00), nocturno (18:00–06:00) o ambos.
- **Cobrás más de noche.** La tarifa sugerida sube 15 % de 18:00 a 23:00 y 30 % de 23:00 a 06:00.

**Qué necesitás:** DNI, licencia de conducir y SOAT vigentes, una moto y la inscripción en el
registro de repartidores del D.S. 006-2025-MTC (`plan/33` §5).

**Botón:** `Quiero repartir` → `mailto:soporte.mandaditos@codigma.pe?subject=Quiero repartir`
⟨o un formulario, si tu landing ya tiene uno⟩

> El alta de repartidores es interna: no se crean desde la app.

---

## 5. Para comercios

**Titular:** Vendé sin montar tu propio delivery

- Tus productos en la app, con tu carta, tus precios y tus horarios.
- Los repartidores llegan solos: no contratás ni coordinás a nadie.
- Panel propio para ver los pedidos y avisar cuándo están listos.
- Comisión sobre el subtotal de productos, acordada con vos.

**Botón:** `Registrar mi comercio` → `mailto:soporte.mandaditos@codigma.pe?subject=Registrar mi comercio`
⟨o un formulario, si tu landing ya tiene uno⟩

---

## 6. Preguntas frecuentes

**¿Cuánto cuesta un mandado?**
Depende de la distancia y la hora. La app te sugiere un precio y te muestra cuánto es por
kilómetro; abajo de cierta distancia el mínimo es S/ 3.00. Vos podés ofrecer otro, y el repartidor
puede contraofertar.

**¿Dónde operan?**
En Paita, Piura. ⟨Ajustá si ya cubren más zonas.⟩

**¿Cómo pago?**
El reparto, en efectivo, Yape o Plin al repartidor. Las compras en comercios se pagan en la app
con Yape, Plin o tarjeta.

**¿Puedo mandar cualquier cosa?**
No. No se transportan sustancias ilícitas, armas ni artículos restringidos por ley. Tampoco
conviene enviar documentos personales u objetos de valor irremplazable: mirá el punto 5 de los
términos.

**¿Cómo borro mi cuenta?**
Desde Perfil → Eliminar mi cuenta, o desde ⟨dominio-backend⟩/borrar-cuenta si ya desinstalaste la
app.

**¿Cómo los contacto?**
Escribinos a soporte.mandaditos@codigma.pe.

---

## 7. Pie de página

```
⟨razón social⟩ · RUC 10754611915 · Paita, Piura
Soporte: soporte.mandaditos@codigma.pe

Términos y Condiciones · Política de Privacidad · Borrar mi cuenta · Libro de Reclamaciones
```

- **Términos y Condiciones** → la página de la sección 8, en tu landing.
- **Política de Privacidad** → `⟨dominio-backend⟩/privacidad`
- **Borrar mi cuenta** → `⟨dominio-backend⟩/borrar-cuenta`
- **Libro de Reclamaciones** → `⟨URL de tu libro virtual⟩`. Ojo: en el pie **no alcanza**. Ver la
  sección siguiente.

---

## 7.b Libro de Reclamaciones — dónde va y qué tiene que decir

El reglamento (**D.S. 011-2011-PCM**, con el Anexo III que agregó el **D.S. 006-2014-PCM** para
proveedores virtuales) no pide un enlace cualquiera: pide un **aviso claramente identificable en
la página de inicio**, con enlace al libro virtual. Y la **Ley 32495**, de noviembre de 2025,
metió explícitamente a las plataformas digitales.

**Qué hay que cumplir:**

| Requisito | Cómo se ve en la landing |
|---|---|
| Aviso **en la página de inicio**, claramente identificable | Un bloque visible, no solo la línea del pie |
| A **menos de dos clics** del inicio | Inicio → Libro. El pie cuenta como un clic si está en todas las páginas |
| Disponible **24/7** | Tu libro ya existe; verificá que no dependa de horario ni de login |
| **Constancia con código único** al reclamante | Debe entregarla el libro, no la landing |
| Conservación **2 años** | Del lado de quien guarda los reclamos |

**Texto del aviso** (formato del Anexo III; tomá el arte y la redacción exacta del
[PDF oficial del D.S. 011-2011-PCM](https://cdn.www.gob.pe/uploads/document/file/662494/Decreto_Supremo_N_011-2011-PCM.pdf)):

> **LIBRO DE RECLAMACIONES**
> Conforme a lo establecido en el Código de Protección y Defensa del Consumidor, este
> establecimiento cuenta con un Libro de Reclamaciones a tu disposición.
> **⟨enlace: Ingresa aquí⟩**

**Dónde ponerlo:** un bloque propio antes del pie, con el ícono del libro, **más** la línea del
pie en todas las páginas. La multa por no tenerlo accesible va de **1 a 10 UIT** — con la UIT de
2026 en S/ 5,500, entre **S/ 5,500 y S/ 55,000**— y es de las que se verifican desde afuera, sin
necesidad de que nadie denuncie.

> Lo que la landing **no** resuelve: el libro tiene que emitir la constancia con código único y
> guardar los reclamos dos años. Si el tuyo ya lo hace, solo falta enlazarlo bien. El detalle está
> en [`../plan/33-legal-peru.md`](../plan/33-legal-peru.md).

---

## 8. Página de Términos y Condiciones

> ⚠ **Esta sección quedó atrás (ciclo 77).** El texto vigente es la versión **2026-09-25**, y su
> fuente única es `Mandaditos-landingPage/src/pages/Terminos.tsx`: cláusula 3 reescrita (precio
> negociado, en nombre y por cuenta del comercio), 6 con custodia, y 7, 9, 10, 11 y 12 nuevas. Lo de
> abajo es la versión 2026-09-24 que hoy acepta la app, y la fecha decía 2026-09-21 por error.
> Qué cambia y qué falta para que la app lo adopte: [`../plan/77-terminos-2026-09-25.md`](../plan/77-terminos-2026-09-25.md).
>
> Copiar tal cual. Es el mismo texto que la app muestra y que el usuario acepta al registrarse.
> **Última actualización: 2026-09-24** (debe coincidir con `TERMS_VERSION`).
>
> ✅ Los puntos 1 y 7 ya no nombran ninguna sociedad: toman el nombre de la variable
> `EXPO_PUBLIC_LEGAL_NAME`. El texto de abajo es el que se ve con la variable puesta.

### Términos y Condiciones del Servicio

**1. Naturaleza del Servicio**
Mandaditos, servicio de ⟨razón social⟩ (RUC 10754611915), opera una plataforma tecnológica que
conecta a usuarios clientes con repartidores
independientes para el encargo, transporte y entrega de artículos o compras previamente pagadas o
indicadas por el usuario.

**2. Registro y Veracidad de Datos**
Al registrarte, declaras que eres mayor de edad, que la información proporcionada (nombres,
teléfono peruano y correo electrónico) es verídica y que mantendrás la confidencialidad de tus
credenciales.

**3. Tarifa de Reparto y Pagos**
El cliente acepta la tarifa del servicio propuesta o calculada antes de confirmar el pedido. En los
pedidos de comercio (Courier), los pagos de productos se procesan mediante la pasarela integrada
(Culqi, Yape, Plin o tarjeta), mientras que la tarifa de entrega se paga en la puerta o según el
método acordado.

**4. Conducta del Usuario y Cancelaciones**
El usuario se compromete a hacer un uso respetuoso de la plataforma. Cancelaciones reiteradas o
infundadas pueden estar sujetas a períodos de enfriamiento o restricciones temporales en la
creación de nuevos pedidos.

**5. Cancelación con el encargo ya recogido**
Puedes cancelar tu mandado sin costo mientras el repartidor no haya recogido el encargo.

Si cancelas **después de que el repartidor ya lo recogió**, aceptas que: (a) la tarifa de reparto
se considera devengada en su totalidad, porque el servicio ya se prestó; y (b) renuncias
voluntariamente al encargo, que queda a libre disposición del repartidor, sin derecho a reclamar su
devolución ni compensación por él.

La aplicación te advierte de esto en pantalla antes de confirmar la cancelación. Por eso no debes
enviar mediante el servicio documentos personales, objetos de valor irremplazable ni bienes cuya
pérdida no puedas asumir.

**6. Responsabilidad sobre los Envíos**
El repartidor traslada encargos según las instrucciones indicadas por el cliente. Queda prohibido el
transporte de sustancias ilícitas, armas o artículos restringidos por ley.

**7. Eliminación de Cuenta**
Puedes solicitar la eliminación de tu cuenta en cualquier momento desde tu perfil en la aplicación o
mediante el formulario web público del servicio.

### Condiciones para Repartidores

**1. Documentos y habilitación**
Para repartir debes mantener vigentes tu DNI, licencia de conducir y SOAT. Si alguno vence o falta,
tu cuenta pasa a revisión y no podrás ponerte En Línea hasta regularizarlo.

**2. Turnos**
Recibir encargos requiere un turno vigente. Sin turno activo no aparecerás disponible para los
clientes.

**3. Custodia del encargo**
Desde que recoges el encargo hasta que lo entregas o lo traspasas, el encargo está bajo tu
responsabilidad. **Un percance no te libera de ella**: te obliga a reportarlo en la aplicación y a
conservar el encargo hasta que se coordine su traspaso o devolución.

**4. Traspaso a otro repartidor**
El traspaso solo se entiende realizado cuando el otro repartidor confirma en la aplicación el código
de seis dígitos. Hasta ese momento el encargo sigue siendo tu responsabilidad, aunque ya lo hayas
entregado en mano.

**5. Soltar un encargo**
Puedes soltar un encargo indicando el motivo. Hacerlo de forma reiterada activa períodos de espera
crecientes antes de poder tomar otro, y un mismo pedido no puede soltarse más de tres veces: a
partir de ahí se cancela y queda registrado.

**6. Tu cobro**
Hoy recibes el 100 % de la tarifa acordada con el cliente; la plataforma no retiene comisión sobre
el reparto. Si eso cambiara, se te avisará antes de que entre en vigor.

**7. Si el cliente cancela con el encargo recogido**
La tarifa se considera devengada a tu favor y el encargo queda a tu libre disposición. Es la
contrapartida de la cláusula que el cliente acepta al registrarse.

**8. Ubicación mientras estás En Línea**
Mientras estés En Línea compartes tu ubicación, incluso con la aplicación cerrada, para que el
cliente pueda seguir su entrega. Se detiene al ponerte fuera de línea, y el historial se borra
automáticamente a los 30 días.

**9. Qué no se transporta**
Queda prohibido transportar sustancias ilícitas, armas o artículos restringidos por ley, aunque el
cliente lo solicite. Rechazar un encargo por este motivo no te perjudica.

### Condiciones para Comercios

**1. Tu carta y tus precios**
Eres responsable de que la carta, los precios, la disponibilidad y los horarios publicados estén al
día. El cliente paga lo que tu carta muestra en el momento del pedido.

**2. Pedidos pagados**
Un pedido que el cliente ya pagó **no se rechaza**. Si no puedes prepararlo, se resuelve como
incidencia y con reembolso, no ignorándolo.

**3. Marcar LISTO**
Debes marcar el pedido como listo cuando de verdad lo esté: ese es el momento en que se publica a
los repartidores. Si tu rubro no requiere preparación, el pedido sale a la flota apenas se confirma.

**4. Comisión y liquidación**
La plataforma retiene la comisión pactada sobre el subtotal de productos. Hoy el cobro al cliente se
procesa en la cuenta de la plataforma y el saldo se liquida al comercio según lo acordado.

**5. Productos de venta restringida**
En rubros regulados —bebidas alcohólicas, farmacia— eres responsable de cumplir las exigencias que
la ley impone a la venta, incluida la verificación de edad cuando corresponda.

**6. Documentos del comercio**
Debes mantener vigentes los documentos que se te soliciten para operar. Su falta o vencimiento puede
suspender tu visibilidad en la aplicación.

---

## 9. Lo que falta y no puedo escribir yo

| Qué | Estado |
|---|---|
| **Razón social y RUC** | ⚠️ Falta poner `LEGAL_NAME` y `EXPO_PUBLIC_LEGAL_NAME` con tus apellidos y nombres según SUNAT. El RUC (10754611915) ya está en el código |
| Dirección fiscal | No la tengo. Va por variable: `LEGAL_ADDRESS`, `EXPO_PUBLIC_LEGAL_ADDRESS` y `VITE_LEGAL_ADDRESS` (ciclo 77) |
| ~~Correo de soporte~~ | ✅ `soporte.mandaditos@codigma.pe`, ya es el valor por defecto del backend |
| ~~WhatsApp~~ | No hay; el correo queda como único canal |
| Enlace de Play | Todavía no publicada. La portada dice "próximamente" |
| ~~URL del Libro de Reclamaciones~~ | ✅ La landing tiene `/reclamaciones` contra `POST /claims` y el aviso del Anexo III en la portada. Faltan plazo, menores y constancia por correo: `plan/77` § C |
| **Revisión legal de todo este texto** | Está redactado contra lo que el código hace, no por un abogado |
