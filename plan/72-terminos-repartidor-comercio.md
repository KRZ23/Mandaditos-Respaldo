# Ciclo 72 — Repartidores y comercios también aceptan

## Contexto

El ciclo 71 dejó la aceptación registrada, pero solo cubría a quien pasa por el registro: la
pantalla crea **únicamente cuentas de cliente**. Las de repartidor y comercio las da de alta el
panel, así que entraban a trabajar sin haber aceptado nada — y sus obligaciones, que son las más
fuertes del sistema, no estaban escritas en ningún sitio que ellos hubieran visto.

Es el punto que quedó abierto en [`71-aceptacion-y-retencion.md`](71-aceptacion-y-retencion.md),
y el mismo hueco que `AGENTS.md` arrastraba como "addenda a los T&C del repartidor".

## Alcance

| Componente | Qué se hace |
|---|---|
| Backend | `POST /auth/accept-terms` y `termsVersion` en los cuatro payloads de usuario |
| Mobile — modal | Tercera pestaña con la addenda del rol, y modo obligatorio sin salida |
| Mobile — compuerta | `CompuertaTerminos`: quien no aceptó esta versión no usa la app |

## 1. Aceptar sin volver a registrarse

`POST /auth/accept-terms` graba `terms_accepted_at` y `terms_version` de quien tiene la sesión.
Guarda **la versión que mandó la app**, igual que el registro: lo que aceptó es lo que su versión
le mostró.

Sirve para dos casos que son el mismo problema: el repartidor que nunca pasó por el registro, y
cualquiera el día que `TERMS_VERSION` suba. Sin esto, cambiar los términos obligaría a repreguntar
a mano o a dar por aceptado lo que nadie leyó.

## 2. La addenda del repartidor

Escrita contra lo que el código hace, no contra lo que sería cómodo decir:

| Cláusula | De dónde sale |
|---|---|
| Documentos vigentes o cuenta en revisión | `driver_documents` + `account_status = PENDING_REVIEW` |
| Sin turno no se reciben encargos | `driver_shift_subscriptions`, corte en `POST /gps/online` |
| **Custodia**: un percance no libera, obliga a reportar y conservar | `deliveries.custody_state` |
| **El traspaso solo cuenta con el código de 6 dígitos confirmado** | `verifyHandoffCode` |
| Soltar repetido: esperas crecientes; un pedido no se suelta más de 3 veces | `DRIVER_ABANDON_COOLDOWN_STEPS_MINUTES`, `MAX_ORDER_RELEASES` |
| Recibe el 100 % de la tarifa | `PLATFORM_COMMISSION_RATE = 0` |
| Si el cliente cancela con el encargo recogido, la tarifa se devenga a su favor | `CLIENTE_DESISTIO_CON_ENCARGO` |
| Ubicación en segundo plano mientras está En Línea, borrada a los 30 días | `backgroundLocation.ts`, `fn_purgar_gps_history(30)` |

La de custodia y la del traspaso son las que importan: son obligaciones que el piloto ya cumple
en la app y que **el documento que firmó no menciona**, porque es anterior al ciclo 38.

## 3. La addenda del comercio

| Cláusula | De dónde sale |
|---|---|
| Responsable de carta, precios, disponibilidad y horarios | `menu_version`, `merchant_hours` |
| **Un pedido pagado no se rechaza** | Ciclo 44: el comercio no puede rechazar; se resuelve como incidencia con reembolso |
| Marcar LISTO es lo que publica el pedido a la flota | `marcarListo`; con `immediate_dispatch` sale al confirmarse |
| Comisión sobre el subtotal de productos | `merchants.commission_rate` |
| El cobro pasa por la cuenta de la plataforma y se liquida al comercio | El split de Culqi todavía no existe — decirlo es más honesto que insinuar cobro directo |
| Rubros regulados: verificación de edad cuando corresponda | `requires_age_check` |

## 4. La compuerta

`CompuertaTerminos` vive en el `RootNavigator`, encima de todo. Si el usuario no aceptó
`TERMS_VERSION`, el modal aparece **sin botón de cerrar**: se acepta, o se cierra sesión.

Dos decisiones:

- **El modal no se cierra solo al pulsar aceptar.** En modo obligatorio no llama a `onClose`:
  desaparece cuando el servidor confirmó la aceptación y el store se actualizó. Cerrarlo antes
  dejaría entrar a alguien cuya aceptación no llegó a registrarse — que es exactamente el agujero
  del ciclo 71, reaparecido un paso más adelante.
- **El administrador queda fuera.** Su cuenta es un rol operativo que crea la empresa, no alguien
  que contrata el servicio desde la app. Misma razón por la que no tiene foto de perfil.

Al repartidor y al comercio el modal les abre directamente **su** pestaña: las cláusulas generales
también les aplican, pero lo que no vieron nunca es lo suyo.

## Verificación

Contra el backend real:

| Caso | Resultado |
|---|---|
| Login de repartidor | `termsVersion: null` — nunca aceptó |
| `POST /auth/accept-terms` sin cuerpo | 400 "Falta la versión de los términos" |
| Con la versión | 200, y devuelve `termsVersion` y `termsAcceptedAt` |
| Sin sesión | 401 |

**Sin verificar en pantalla:** la compuerta. Los dos emuladores se cerraron antes de poder
probarla. Compila y el flujo es de tres piezas —el store dice quién sos, el modal bloquea, el
endpoint confirma—, pero nadie la vio aparecer todavía. Al arrancar la app con un repartidor
debería salir sola, abierta en la pestaña "Repartidores".

## Lo que sigue abierto

1. **Revisión legal** de las dos addendas, igual que los términos del cliente y la política: están
   escritas contra el código, no revisadas por un abogado.
2. **El piloto ya firmó** un documento en papel que no incluye custodia ni traspaso. Aceptar en la
   app no anula lo firmado: hay que decidir si se le pide firmar la addenda aparte.
3. **Las cuentas viejas** quedan con `terms_version` en `NULL` hasta que entren. Eso es lo que
   permite encontrarlas, pero también significa que quien no abra la app no habrá aceptado.
