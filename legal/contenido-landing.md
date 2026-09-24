# Contenido para la landing de Mandaditos

Texto listo para copiar. Lo que va entre `⟨corchetes⟩` es dato que yo no tengo y tenés que poner vos.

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

**Botones:** `Descargar la app` (⟨enlace a Play Console⟩) · `Quiero repartir` · `Soy un comercio`

**Debajo, en chico:** Operado por Mandaditos SAC · Paita, Piura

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

**Qué necesitás:** DNI, licencia de conducir y SOAT vigentes, y una moto.

**Botón:** `Quiero repartir` → ⟨formulario o WhatsApp de contacto⟩

> El alta de repartidores es interna: no se crean desde la app.

---

## 5. Para comercios

**Titular:** Vendé sin montar tu propio delivery

- Tus productos en la app, con tu carta, tus precios y tus horarios.
- Los repartidores llegan solos: no contratás ni coordinás a nadie.
- Panel propio para ver los pedidos y avisar cuándo están listos.
- Comisión sobre el subtotal de productos, acordada con vos.

**Botón:** `Registrar mi comercio` → ⟨formulario o WhatsApp de contacto⟩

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

---

## 7. Pie de página

```
Mandaditos SAC · RUC ⟨RUC⟩ · Paita, Piura
Soporte: ⟨correo de soporte⟩ · ⟨WhatsApp⟩

Términos y Condiciones · Política de Privacidad · Borrar mi cuenta · Libro de Reclamaciones
```

- **Términos y Condiciones** → la página de la sección 8, en tu landing.
- **Política de Privacidad** → `⟨dominio-backend⟩/privacidad`
- **Borrar mi cuenta** → `⟨dominio-backend⟩/borrar-cuenta`
- **Libro de Reclamaciones** → ⟨pendiente⟩. Es obligatorio y se verifica desde afuera: a menos de
  dos clics desde el inicio, disponible 24/7. Ver `plan/33-legal-peru.md`.

---

## 8. Página de Términos y Condiciones

> Copiar tal cual. Es el mismo texto que la app muestra y que el usuario acepta al registrarse.
> **Última actualización: 2026-09-21** (debe coincidir con `TERMS_VERSION`).

### Términos y Condiciones del Servicio

**1. Naturaleza del Servicio**
Mandaditos SAC opera una plataforma tecnológica que conecta a usuarios clientes con repartidores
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
mediante el formulario web público de Mandaditos SAC.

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

| Qué | Por qué |
|---|---|
| RUC, razón social exacta, dirección fiscal | No los tengo |
| Correo de soporte y WhatsApp | Hoy el backend cae a `soporte@mandaditos.pe` si no se define `SUPPORT_EMAIL` |
| Enlace de Play Console | Todavía no está publicada |
| **Libro de Reclamaciones** | Obligatorio, con multa de 1 a 10 UIT, y se verifica desde afuera |
| **Revisión legal de todo este texto** | Está redactado contra lo que el código hace, no por un abogado |
