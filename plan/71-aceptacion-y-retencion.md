# Ciclo 71 — La aceptación queda registrada, y la retención dice la verdad

## Contexto

El ciclo anterior sumó el modal de términos y la casilla del registro. Al revisarlo contra el
código aparecieron cuatro cosas: una legal, una de contenido, una de datos y un error propio.

## 1. La casilla no probaba nada

`acceptedTerms` era un `useState` que se validaba en la pantalla y **no viajaba al servidor**. Sin
columna, sin versión y sin fecha:

- ante un reclamo —"yo nunca acepté que se quedaran con mi encargo"— no había nada que mostrar;
- el día que cambien los términos, no habría forma de saber quién aceptó cuáles;
- y registrarse llamando a `POST /auth/register` directo **saltaba la casilla entera**.

Ahora `termsVersion` es **obligatoria** en el registro, y se guarda en `users.terms_accepted_at`
y `users.terms_version` (`69_aceptacion_terminos.sql`). Se guarda **la que mandó la app**, no la
del servidor: si alguien tiene una versión vieja instalada, lo que aceptó es lo que esa versión
le mostró.

> Obligatoria y no opcional a propósito. La convención del repo es no romper apps viejas, pero
> acá no hay ninguna publicada todavía, y un consentimiento que se puede omitir no es un
> consentimiento. Es justo el momento de exigirlo.

## 2. Faltaba la cláusula que bloqueaba

`AGENTS.md` marcaba desde el ciclo 38: sin la cláusula de renuncia firmada, *"el repartidor puede
quedarse con el encargo si cancelas tarde"* es una decisión de la app, no un derecho. El modal
hablaba de "períodos de enfriamiento" y nada más.

Lo que el código hace, en `PUT /orders/:id/status`:

```ts
const conEncargoEnMano = status === 'CANCELLED' && tieneEncargoEnMano(order.status)
const cancelReason = conEncargoEnMano ? 'CLIENTE_DESISTIO_CON_ENCARGO' : 'CLIENTE_DESISTIO'
```

Y el comentario que ya estaba: *"con el encargo ya recogido, cancelar le cuesta el encargo al
cliente y la tarifa se da por devengada"*.

El nuevo punto 5 de los términos dice exactamente eso, en el orden en que le importa al usuario:
gratis mientras no lo recojan; después, la tarifa se devenga y el encargo queda a libre
disposición del repartidor. Y cierra con la consecuencia práctica —no mandes documentos ni cosas
irremplazables—, que es la advertencia que vuelve la cláusula defendible en vez de una trampa.

> **Redactado contra lo que el código hace, no revisado por un abogado.** Lo mismo que la
> política de privacidad del ciclo 67.

## 3. El rastro de GPS: un error mío del ciclo 67

El ciclo 67 agregó `gpsRetentionSweep.ts` —un barrido en Node, cada 24 h, a 90 días— afirmando
que el rastro "no caducaba nunca".

**Era falso.** `fn_purgar_gps_history(30)` existe desde el **ciclo 37**, programado en `pg_cron` a
las 03:30 UTC, y `30_purga_gps_history.sql` hasta argumenta por qué esa purga va en la base y no
en un `setInterval`: corre aunque el backend esté caído y no se duplica con dos instancias.

El daño no fue borrar de más —el cron ya borraba a los 30, así que el barrido nunca encontraba
nada— sino **prometer de más**: la política de privacidad y el modal decían 90 días cuando se
guardaban 30.

Se eliminó el barrido. El plazo pasa a vivir en `config/legal.ts`, con el número que la base
ejecuta de verdad, y de ahí lo leen la página y el modal.

## 4. Fechas y enlaces

- El modal decía *"Última actualización: Enero 2025"* en un documento escrito ayer. Ahora usa
  `TERMS_VERSION`, la misma constante que se guarda al aceptar: el texto que se lee y el registro
  que queda no pueden decir cosas distintas.
- Los `.md` tenían enlaces `file:///home/krz23/...`, que no funcionan para nadie más ni en
  GitHub. Pasaron a rutas relativas.

## Verificación

| Caso | Resultado |
|---|---|
| `POST /auth/register` sin `termsVersion` | 400 "Hay que aceptar los términos para crear una cuenta" |
| Con `termsVersion` | 201, y la fila guarda versión y fecha |
| `GET /privacidad` | "30 días" y "7 días"; "Actualizada el 2026-09-21" |
| Enlaces relativos en los cuatro `.md` tocados | Ninguno roto |

## Lo que sigue abierto

1. **Repartidores y comercios no ven el modal.** El registro solo crea `CLIENT`; sus cuentas las
   crea el panel. Necesitan su propia aceptación —y la addenda de custodia y traspaso, que sigue
   sin redactarse—. Hoy sus filas quedan con `terms_version` en `NULL`, que es lo que permite
   encontrarlas.
2. **Revisión legal** de los términos y de la política, las dos redactadas contra el código.
3. **Reaceptación al cambiar de versión**: la columna ya permite detectar quién quedó atrás; falta
   decidir si se le vuelve a pedir al entrar y con qué alcance.
