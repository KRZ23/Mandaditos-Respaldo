# Qué necesita Mandaditos para operar legalmente en Perú

> **Esto no es asesoría legal.** Es un mapa de lo que aplica, con fuentes, para llegar a un abogado
> sabiendo qué preguntar. Fechas y montos verificados en agosto de 2026; las normas cambian.
>
> Dos trámites hay que hacerlos **en Paita** (municipalidad provincial), no en Lima.

## Dónde está parado el proyecto hoy

| Situación actual | Qué implica |
|---|---|
| RUC de persona natural (10…) | Es lo que hizo que **TAYPI no pasara el KYB** (ciclo 17). Con RUC 20 de empresa eso se destraba |
| La app ya guarda nombres, teléfonos, direcciones y GPS | Es un **banco de datos personales**. Registrarlo es obligatorio y **gratis** |
| Cobro externo: efectivo, Yape o Plin directo al repartidor | Mantiene a la empresa **fuera** de la regulación financiera. Es una ventaja, no un defecto |
| Comisión acordada fuera de la app (`PLATFORM_COMMISSION_RATE = 0`) | Nada que declarar por ahora, pero en cuanto se cobre hay que facturarla |
| Repartidores en moto | Caen en el **DS 006-2025-MTC**, y la app debería verificarlo antes de dejarlos trabajar |
| Suscripciones de turnos (`driver_shift_subscriptions`) | Tarifa de plataforma por acceso a horario. No es salario: el repartidor es independiente contractor. Compra actualmente externa (`SHIFT_PURCHASE_ENABLED = false`) |

---

## Fase 0 — Antes de tener usuarios reales

### 1. Constituir la empresa (SAC o EIRL)

Es el paso que desbloquea todo lo demás: sin RUC de persona jurídica no hay pasarela de pagos, ni
facturación, ni contratos serios.

| Paso | Dónde | Costo aprox. |
|---|---|---|
| Reserva de nombre | SID-SUNARP (en línea) | S/ 24.60, vale 30 días |
| Minuta de constitución | Abogado | S/ 150 – 300 |
| Escritura pública | Notaría | S/ 200 – 500 |
| Inscripción | SUNARP | S/ 90 – 150 |
| RUC | SUNAT | Gratis |

**Total: S/ 600 – 1,200. Entre 5 y 10 días hábiles** (por SID-SUNARP puede salir en 24–72 h).

- **SAC**: mínimo 2 accionistas, máximo 20. Sin capital mínimo por ley.
- **EIRL**: una sola persona. Más simple, pero no admite socios ni inversión después.
- Si el plan es meter socios o levantar capital algún día, **SAC** desde el principio: cambiar
  después cuesta más que empezar bien.
- El objeto social debe cubrir **intermediación digital y servicios de mensajería/entrega**, no solo
  "actividades de transporte". Que lo redacte el abogado mirando esto.

### 2. Registrar el banco de datos personales — RNPD

**Obligatorio, gratis, en línea y con aprobación automática.** Es el trámite con mejor relación
esfuerzo/riesgo de toda la lista, y probablemente el más ignorado.

- Base legal: **Ley 29733** y su **nuevo Reglamento, D.S. 016-2024-JUS**, vigente desde el
  **31 de marzo de 2025**.
- Autoridad: **ANPD**, dentro del Ministerio de Justicia (MINJUS).
- Se hace por la plataforma **SIPDP**.
- La norma dice **antes de empezar a recolectar datos**. Mandaditos ya está recolectando (usuarios
  de prueba con correos y teléfonos reales), así que esto va cuanto antes.

Lo que hay que declarar es, básicamente, lo que ya está en `AGENTS.md`: qué datos se guardan
(`users`, `orders`, teléfonos del destinatario, GPS en `driver_gps_track` y `driver_gps_history`),
para qué, cuánto tiempo y quién los ve.

> Ojo con dos cosas que ya existen en el código: el **GPS histórico** de los repartidores es dato
> sensible de ubicación, y los **teléfonos de terceros** (`recipient_phone`, `recipient_name` del
> ciclo 26) son datos de alguien que **no es usuario de la app** y nunca aceptó nada. La regla de
> PII del ciclo 23 ayuda, pero el consentimiento de ese tercero es una pregunta abierta para el
> abogado.

### 3. Términos y condiciones + política de privacidad

Dentro de la app, aceptables antes de registrarse. Sin esto, el consentimiento para tratar los datos
no existe formalmente. Deben decir, como mínimo: qué datos se recogen, para qué, con quién se
comparten, cuánto se conservan, y cómo ejercer los derechos ARCO.

> **El ciclo 38 subió esto de "conviene" a "bloquea".** Se implementó que, si el cliente cancela con
> el encargo ya recogido, el repartidor **puede quedarse con él** y la tarifa se da por devengada.
> Eso funciona en el código, pero **sin cláusula firmada es una decisión de la app, no un derecho**:
> el cliente puede reclamar que nunca cedió nada. Lo que falta, en concreto:
>
> **T&C del repartidor — addenda.** El documento que firmó el piloto
> (`legal/Terminos_y_Condiciones_Repartidor.docx`) es anterior al ciclo y no cubre tres obligaciones
> nuevas: la **custodia** —desde que recoge hasta que entrega o traspasa, el encargo es su
> responsabilidad, y un percance no lo libera sino que lo obliga a reportarlo y conservarlo—, el
> **traspaso**, que solo se entiende hecho con el código confirmado en la app, y la autorización a
> **disponer del contenido** tras una cancelación tardía.
>
> **T&C del cliente — no existen todavía.** Solo hay documento para el repartidor. Como mínimo:
> renuncia al encargo por cancelación tardía redactada como cesión voluntaria y **aceptada en el
> momento de cancelar, con registro** —no basta con que esté en un PDF que nadie abre—; tarifa
> devengada desde el recojo; y **qué no se puede mandar**, porque una cláusula que permite quedarse
> con el contenido obliga a cerrar antes qué puede haber dentro.
>
> **Pendiente de decidir: `DOCUMENTOS`.** Un DNI, un contrato o una historia clínica no compensan a
> nadie y su pérdida perjudica a terceros que no firmaron nada. La propuesta es que esa categoría se
> devuelva al origen y la tarifa se cobre igual, pero hay que cerrarlo **antes** de redactar.

### 4. Libro de reclamaciones virtual

**Obligatorio y con multa alta.** Es el que más rápido se sanciona porque se verifica desde afuera.

- **Ley 32495 (noviembre de 2025)** modificó el Código de Protección y Defensa del Consumidor para
  incluir **explícitamente a las plataformas digitales**. Antes ya aplicaba por la
  **Casación 20463-2022-Lima** y la Resolución 0272-2024/SPC-INDECOPI.
- Requisitos: accesible a **menos de 2 clics** desde el inicio, disponible **24/7**, con
  **constancia de código único** al reclamante, conservación **2 años**, y el aviso del Anexo III
  visible.
- **Multa: de 1 a 10 UIT.** Con la UIT 2026 en **S/ 5,500**, eso va de **S/ 5,500 a S/ 55,000**.
- Reglamento: **D.S. 011-2011-PCM**.

**Esto hoy no existe en la app.** Es trabajo de desarrollo, no solo un trámite.

---

## Fase 1 — Para operar de forma ordenada

### 5. Licencia de funcionamiento municipal

En la **Municipalidad Provincial de Paita**, para el domicilio fiscal. Una oficina administrativa
suele ser trámite simple (ITSE básica), pero el costo y los requisitos los fija cada municipio: hay
que preguntar ahí directamente.

### 6. Régimen tributario y facturación electrónica

Al sacar el RUC se elige régimen. Para empezar, **RER** o **Régimen MYPE Tributario** suelen ser los
razonables; lo decide el contador según proyección de ingresos.

Y hace falta emitir **comprobantes electrónicos** por la comisión que cobre la plataforma. Mientras
la comisión sea 0 no hay nada que facturar, pero el día que se active hay que tener el sistema listo.

### 7. Registrar la marca en INDECOPI

No es obligatorio para operar, pero sí para que nadie más se quede con el nombre.

- **S/ 534.99 por clase** (S/ 401.20 con certificado MYPE vigente).
- **4 a 6 meses** sin oposición.
- Se hace en línea. Hay que elegir bien la clase de Niza — para esto suele ser la **clase 39**
  (transporte y entrega) y quizá la **42** (software).

---

## Fase 2 — Lo específico del delivery: DS 006-2025-MTC

**Vigente desde el 17 de mayo de 2025.** Esta es la norma que hoy sí aplica directamente a la
operación.

Crea el **Registro Nacional de Proveedores y Conductores del Transporte de Envíos de Entrega
Rápida**, dentro del **SINARETT**, y **lo administran las municipalidades provinciales** — o sea, la
de Paita.

**Cada repartidor debe estar registrado y cumplir:**

- DNI o carné de extranjería, licencia de conducir vigente, placa del vehículo.
- **SOAT vigente** y certificado de inspección técnica cuando corresponda.
- Casco y **chaleco reflectivo con su número de registro visible**.
- **Cajuela fijada al chasis** y rotulada con la placa.
- Frenos, luces delanteras y traseras, claxon y elementos reflectivos operativos.
- Capacitación en seguridad vial. **Prohibido llevar pasajeros.**

**Y la empresa tiene su parte:** las empresas con licencia que quieran registrar a sus repartidores
deben presentar la **lista de personal** con DNI, licencia y placa asignada — y si la moto es
alquilada, copia del contrato indicando que es para reparto. El plazo original fue de **15 días**
desde la entrada en vigencia.

**Sanciones: hasta 0.8 UIT (~S/ 4,280) e internamiento del vehículo.**

### Lo que esto implica para el código

Hoy cualquiera se registra como `DRIVER` y se pone en línea sin acreditar nada. Para alinearse haría
falta:

- Campos de licencia, placa, SOAT con **fecha de vencimiento**, y número de registro SINARETT.
- **Bloquear el interruptor de disponibilidad** si falta algún documento o el SOAT está vencido —
  es el mismo patrón del ciclo 27, que ya impide ofertar sin GPS fresco.
- Poder exportar la lista de repartidores para entregársela al MTC o a la municipalidad.

---

## Fase 3 — Lo que está en el aire (vigilar, no actuar todavía)

### El proyecto que crearía el registro de empresas de intermediación

El **PL 1381/2021-CR** propone tres registros nacionales: proveedores del servicio, **empresas de
intermediación por aplicativo** (o sea, Mandaditos) y establecimientos comerciales. Tuvo dictamen
favorable de la Comisión de Transportes, pero **no está promulgado**. Si sale, aparece una
inscripción nueva y la obligación de compartir información con el MTC.

### El riesgo laboral, que es el grande

Hay proyectos (**PL 7567/2020-CR**, aprobado en primera votación, y **PL 018-2021-CR**) que buscan
que los repartidores de apps pasen a régimen laboral privado —D.L. 728— con vacaciones, CTS,
pensiones y seguro. Chile ya lo hizo con la **Ley 21.553** de 2023.

Hoy en Perú es un **vacío legal**: no hay norma que los proteja ni que confirme que son
independientes. **El riesgo es de reclasificación**: si un juez decide que hay subordinación, la
empresa responde por beneficios no pagados hacia atrás.

Lo que reduce ese riesgo, y que Mandaditos ya hace bien por diseño:

- **El repartidor pone su propio precio** (ciclo 27). Esto es un argumento fuerte de independencia:
  quien fija su tarifa no es un subordinado.
- **Decide qué mandados toma**, sin penalización por rechazar.
- **Los turnos son obligatorios para trabajar** (ciclo 60). Para ponerse en línea, el repartidor
  necesita un turno activo — sin turno, no hay acceso a la plataforma. El costo es S/ 20 (MORNING
  o NIGHT, 6 h) o S/ 30 (BOTH, 12 h). Es una **suscripción por tiempo limitado**: el repartidor
  paga por acceder a la plataforma en un horario determinado, igual que un pase de estacionamiento o
  una membresía de gimnasio. No es salario, no es jornada laboral, no hay subordinación. La empresa
  cobra por dar acceso a la infraestructura (app, matching, pagos), no por dirigir el trabajo del
  repartidor. La compra es acto voluntario de negocio: si no le conviene el precio, no compra y no
  trabaja. Nadie lo obliga a entrar, pero para entrar hay que pagar.

Lo que **sube** el riesgo y conviene mirar con un laboralista: cualquier sistema futuro de
penalizaciones, bloqueos por rechazar mandados, o un ranking que en la práctica obligue a estar
conectado.

---

## Sobre los pagos

Que el cobro sea **externo y directo al repartidor** es lo que mantiene a Mandaditos fuera de la
regulación financiera. En cuanto la plataforma **reciba el dinero y luego lo reparta**, pasa a
manejar fondos de terceros y entra en terreno de agregador de pagos / dinero electrónico, con la
**SBS** de por medio. Eso es un salto grande.

**Suscripciones de turnos (ciclo 60).** El modelo de negocio de la plataforma: el repartidor paga
una suscripción por tiempo limitado para acceder a la plataforma. Sin turno activo, no puede ponerse
en línea ni recibir mandados. La tarifa es S/ 20 (turno parcial, 6 h) o S/ 30 (turno completo, 12
h). Esta es la principal fuente de ingresos de la app junto con las comisiones por entrega. La
compra actualmente es externa (`SHIFT_PURCHASE_ENABLED = false`); se habilita con Culqi verificado
en producción. El admin puede asignar turnos sin cobro para pruebas o excepciones. **La tarifa del
turno es tarifa de plataforma, no salario**: no hay relación laboral, no hay subordinación, no hay
jornada fija. El repartidor es independiente contractor que elige si comprar o no el acceso.

**Cobros en Courier (ciclo 44-45).** En el módulo de comercios, Culqi cobra el total de la comida
del cliente (`merchant_orders.total_amount`). La tarifa de reparto se paga en efectivo al
repartidor en la puerta. El split con el comercio (`merchant_charges`) es el siguiente paso:
la plataforma retiene su comisión y transfiere el resto al comercio. Para eso necesita estar
dentro de un esquema regulado (BaaS o pasarela con split), y por eso hoy el dinero pasa por la
cuenta de la plataforma sin splits automáticos.

Novedad de **junio de 2026**: se habilitó el esquema **BaaS** en Perú para que apps de delivery y
marketplaces puedan cobrar y pagar desde su propia billetera digital apoyándose en una entidad
regulada. Es el camino natural cuando toque, y encaja con lo que el ciclo 21 dejó en standby
(liquidación al repartidor).

---

## Resumen: por dónde empezar

| # | Qué | Costo | Urgencia |
|---|---|---|---|
| 1 | Registrar el banco de datos en el RNPD | **Gratis** | **Ya** — se está recolectando sin registro |
| 2 | Constituir la SAC y sacar el RUC 20 | S/ 600 – 1,200 | **Alta** — desbloquea pagos y facturación |
| 3 | Términos, condiciones y política de privacidad en la app | Desarrollo | **Alta** — sostiene el consentimiento |
| 4 | Libro de reclamaciones virtual | Desarrollo | **Alta** — multa de 1 a 10 UIT |
| 5 | Verificar SOAT, licencia y registro SINARETT de cada repartidor | Desarrollo | Media-alta |
| 6 | Licencia de funcionamiento en Paita | Según municipio | Media |
| 7 | Marca en INDECOPI | S/ 401 – 535 | Media |
| 8 | Vigilar los proyectos de ley laborales | — | Continua |
| 9 | Habilitar `SHIFT_PURCHASE_ENABLED=true` con Culqi verificado | Desarrollo | Media — pago de turnos pendiente |
| 10 | Revisar redacción de T&C del repartidor (addenda de turnos y custodia) | Abogado | Media — cubrir suscripción obligatoria, custodia, traspaso |

**Lo primero cuesta cero y es lo que más expuesto tiene el proyecto hoy.**

---

## Fuentes

- [DS 006-2025-MTC — registro obligatorio de repartidores (LP Derecho)](https://lpderecho.pe/regulan-servicio-delivery-crean-registro-obligatorio-repartidores-decreto-supremo-006-2025-mtc/)
- [Gobierno crea el registro obligatorio para repartidores (RPP)](https://rpp.pe/politica/gobierno/gobierno-crea-el-registro-obligatorio-para-repartidores-de-delivery-noticia-1629197)
- [Requisitos del registro y multas (La República)](https://larepublica.pe/sociedad/2025/04/17/nuevo-registro-obligatorio-para-repartidores-de-delivery-estos-son-los-requisitos-para-evitar-multas-de-s4280-450194)
- [Inscribir banco de datos en el RNPD (gob.pe)](https://www.gob.pe/8060-inscribir-banco-de-datos-en-el-registro-nacional-de-proteccion-de-datos-personales)
- [Nuevo Reglamento de Protección de Datos Personales (ANPD)](https://www.gob.pe/institucion/anpd/campa%C3%B1as/128319-nuevo-reglamento-de-proteccion-de-datos-personales)
- [Registro gratuito en el RNPD (El Peruano)](https://www.elperuano.pe/noticia/272457-tienes-datos-personales-de-clientes-o-usuarios-registralos-gratis-y-en-linea-en-el-rnpd-como-exige-la-ley)
- [Libro de Reclamaciones (INDECOPI)](https://consumidor.gob.pe/libro-de-reclamaciones/)
- [Libro de reclamaciones digital y Ley 32495 (Altimea)](https://www.altimea.com/blog/libro-de-reclamaciones-digital-peru/)
- [Constituir una SAC en Perú 2026 (Modelo.pe)](https://modelo.pe/blog/como-constituir-sac-en-peru-2026/)
- [Registrar marca en INDECOPI 2026 (PerúGestiona)](https://perugestiona.pe/emprendimiento/marca-indecopi/)
- [PL 1381/2021-CR — registros de delivery por aplicativo (Congreso)](https://comunicaciones.congreso.gob.pe/noticias/aprueban-regular-el-servicio-de-delivery-en-vehiculos-motorizados-y-empresas-proveedoras-por-aplicativos/)
- [Avanza la regulación laboral de apps de delivery (Bloomberg Línea)](https://www.bloomberglinea.com/latinoamerica/peru/avanza-regulacion-laboral-en-apps-de-delivery-en-peru-que-pasa-en-otros-paises/)
- [Formalizar un negocio de delivery por aplicativo (MEP)](https://www.mep.pe/formalizar-negocio-delivery-aplicativo-peru/)
- [BaaS para apps de delivery en Perú (Infobae, junio 2026)](https://www.infobae.com/peru/2026/06/08/apps-de-delivery-y-marketplace-podran-cobrar-y-pagar-desde-su-propia-billetera-digital-asi-funcionara-el-baas-en-peru/)
