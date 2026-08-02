# Ciclo 23 — Detalles de la solicitud: quién recibe, qué es y cómo se entrega

**Depende de:** Ciclo 16 (alta sobre el mapa), Ciclo 19 (modelo de recojo, pasos del borrador), Ciclo 15 (contacto y PII)

> **ESTADO: IMPLEMENTADO** (fases 1–4). D1–D4 aplicadas tal como se decidieron.
>
> Migraciones 20 y 21 aplicadas en la base real. El trigger se verificó con un pedido de prueba
> dentro de una transacción con `ROLLBACK`: `modalidad_entrega` y `categoria_key` llegan al hecho.

## Motivo

Hoy un mandado se pide con dos puntos en el mapa, una descripción libre y un precio. El repartidor
acepta sabiendo *dónde* y *cuánto*, pero no **qué lleva**, **a quién se lo entrega** ni **hasta
dónde tiene que subir**. Eso se resuelve por chat o por teléfono cuando ya aceptó, o sea después de
haber decidido a ciegas.

inDrive lo resuelve con una hoja de "Detalles de la solicitud". Lo que de esa hoja falta acá:

| En la captura | Hoy en Mandaditos |
|---|---|
| Al inmueble / A la puerta | No existe |
| Teléfono del remitente | Solo el del cliente, y solo tras aceptar (`GET /orders/:id/contact`) |
| Teléfono del destinatario | No existe — se asume que el cliente recibe |
| Qué es la entrega (chips) | Todo mezclado en `item_description` |
| Comentarios para el repartidor | Todo mezclado en `item_description` |
| desde S/3 | Ya existe (`MIN_FEE`), pero no se muestra |
| Añadir paradas | **Fuera de alcance** — `orders` guarda dos puntos y así se queda |

Nada de esto cambia el precio ni la máquina de estados. Es información que viaja con el pedido.

---

## 1. Base de datos — `20_detalles_solicitud.sql`

```sql
ALTER TABLE orders
    ADD COLUMN delivery_mode   VARCHAR(20) NOT NULL DEFAULT 'A_LA_PUERTA'
        CHECK (delivery_mode IN ('AL_INMUEBLE', 'A_LA_PUERTA')),
    ADD COLUMN item_category   VARCHAR(20)
        CHECK (item_category IN ('ALIMENTOS','ROPA','DOCUMENTOS','ELECTRONICOS','FARMACIA','OTROS')),
    ADD COLUMN sender_phone    VARCHAR(20),
    ADD COLUMN recipient_phone VARCHAR(20),
    ADD COLUMN driver_notes    TEXT;
```

- `delivery_mode` con `DEFAULT`: los pedidos que ya existen no quedan en `NULL` y el repartidor lee
  el caso más común. Los mandados viejos no se "corrigen" — se asume lo que ya se hacía.
- `item_category` **nullable a propósito**: los pedidos anteriores no tienen categoría y no se les
  inventa una. `OTROS` es una elección del cliente, no un relleno.
- Los teléfonos son `VARCHAR(20)` como `users.phone`, guardados normalizados a 9 dígitos.

Aplicar con el MCP de Supabase después de confirmar que no hay `delivery_mode` previo (no lo hay:
las columnas son nuevas).

---

## 2. Backend

### `config/errandDetails.ts` *(nuevo)*

Fuente única de las listas y del normalizador de teléfono:

```ts
export const ERRAND_CATEGORIES = ['ALIMENTOS','ROPA','DOCUMENTOS','ELECTRONICOS','FARMACIA','OTROS'] as const
export const DELIVERY_MODES = ['AL_INMUEBLE','A_LA_PUERTA'] as const

/** 9 dígitos peruanos. Devuelve null si no lo es: el llamador decide si rechaza. */
export function normalizePeruPhone(raw: string): string | null
```

Acepta `+51 918 189 713`, `918189713`, `51918189713` y guarda `918189713`. El móvil ya tiene
`toE164Peru` para marcar; la base guarda el número desnudo y cada consumidor lo formatea.

### `POST /orders` — Zod

```ts
deliveryMode:   z.enum(DELIVERY_MODES).default('A_LA_PUERTA'),
itemCategory:   z.enum(ERRAND_CATEGORIES).optional(),
senderPhone:    z.string().optional(),
recipientPhone: z.string().optional(),
driverNotes:    z.string().max(300).optional(),
```

Los teléfonos pasan por `normalizePeruPhone`; si viene algo que no es un número peruano, **400 con
mensaje**, no se guarda basura. Vacío es válido: son opcionales.

`driverNotes` con tope de 300: es una nota para leer de un vistazo en moto, no un campo libre para
pegar un texto.

### `mapOrder(row, viewer?)` — regla de PII

Esto es lo delicado del ciclo. `recipient_phone` es **el teléfono de una persona que ni siquiera
usa la app** y que no aceptó nada. Se trata con el mismo criterio que `clientName`:

| Campo | Sin `viewer` (`/orders/available`, `order:new`) | Repartidor asignado | Cliente dueño |
|---|---|---|---|
| `deliveryMode` | sí | sí | sí |
| `itemCategory` | sí | sí | sí |
| `driverNotes` | sí | sí | sí |
| `senderPhone` | **no** | sí | sí |
| `recipientPhone` | **no** | sí | sí |

Modalidad, categoría y notas van en la lista de disponibles **a propósito**: son justo lo que el
repartidor necesita para decidir si acepta. Los teléfonos no aportan nada a esa decisión.

### Contrato de socket (regla R4)

`AvailableOrderEvent` gana `deliveryMode`, `itemCategory` y `driverNotes` — **sin teléfonos**. Se
edita en el mismo commit en los dos archivos: `backend/src/ws/events.ts` y `mobile/src/ws/types.ts`.

---

## 3. Móvil — cliente

### Paso nuevo en el borrador

`ErrandStep` pasa a `'pickup' | 'delivery' | 'details' | 'extras' | 'searching'`. `extras` es hijo
de `details`: se entra desde la fila resumen y se vuelve con el botón de atrás de la hoja.

Reutiliza el mecanismo que ya existe (la hoja cambia de contenido según `step`) en vez de meter un
`Modal` sobre el bottom sheet, que en Android pelea con los gestos de la hoja.

Campos nuevos en `errandDraftStore`: `deliveryMode`, `itemCategory`, `senderPhone`, `recipientPhone`,
`driverNotes`, con sus setters, y todos en `partialize`.

**`STORAGE_VERSION` se queda en 1.** Subirla descarta el borrador guardado, y un borrador puede ser
un `searching` con un mandado vivo en el servidor: el cliente perdería la pantalla de espera de un
pedido que sigue existiendo. El `merge` actual (`{...current, ...saved}`) ya da los valores por
defecto a los campos que el JSON viejo no trae.

### `ErrandDetailsSheet` — fila resumen

```
┌────────────────────────┐
│ Detalles de la entrega ›│
│ A la puerta · Documentos│
└────────────────────────┘
```

Debajo de "¿Qué hay que recoger?", antes del precio. El subtítulo resume lo elegido para que no haya
que entrar a comprobar. Y en la tarjeta de precio, el "desde S/ 3.00" que hoy no se muestra.

### `ErrandExtrasSheet` *(nuevo componente)*

En orden, siguiendo la captura:

1. Segmentado **Al inmueble / A la puerta**.
2. **Lugar de recogida** — dirección ya elegida (solo lectura, se cambia desde el mapa) + teléfono
   del remitente, precargado con `user.phone` del `authStore`.
3. **Lugar de entrega** — dirección + teléfono del destinatario.
4. **Qué es la entrega** — chips de categoría, uno solo seleccionable.
5. **Comentarios para el repartidor** — `driverNotes`.

Sin botón "Guardar": el borrador es un store, lo escrito ya está guardado. El botón de la hoja es
"Listo" y solo vuelve a `details`. Los teléfonos se validan al volver, no mientras se escribe.

Usa `InputComponent` (el `BottomSheetTextInput`) y `onInputFocus`, igual que la hoja de detalles: sin
eso el teclado tapa los campos.

---

## 4. Móvil — repartidor

Lo que gana, que es el punto del ciclo:

- **`OrderCard`** (lista de disponibles): chip de categoría e indicador de modalidad. Decide antes de
  aceptar, no después.
- **`ActiveDeliveryScreen`**: bloque con modalidad, notas y **botón de llamar al destinatario**,
  separado del `ContactCard` actual (que llama al cliente). Dos personas distintas: quien pidió el
  mandado y quien lo recibe.
- El teléfono del destinatario se oculta en estados terminales, con el mismo criterio que
  `ContactCard` (`ACTIVE_STATUSES`): terminado el mandado, el número deja de mostrarse.

En el cliente, `TrackingScreen` muestra lo que puso — hoy solo ve `itemDescription`.

---

## 5. Data Warehouse — `21_dw_categorias.sql`

La categoría es exactamente el atributo que el modelo estrella quiere cruzar ("¿qué se manda más y
cuánto se paga por eso?").

```sql
CREATE TABLE dim_categorias_encargo (
    categoria_key SERIAL PRIMARY KEY,
    codigo        VARCHAR(20) UNIQUE NOT NULL,
    nombre        VARCHAR(50) NOT NULL
);

ALTER TABLE fact_pedidos
    ADD COLUMN categoria_key     INTEGER REFERENCES dim_categorias_encargo(categoria_key),
    ADD COLUMN modalidad_entrega VARCHAR(20);
```

`categoria_key` nullable: los hechos ya cargados no tienen categoría, y una fila "SIN_CATEGORIA"
mentiría diciendo que alguien la eligió.

Hay que reemplazar `fn_sincronizar_pedido()` partiendo de **la versión vigente**, que está en
`13_dw_modelo_recojo.sql:76` y no en `03_triggers.sql` — copiar la equivocada revierte el ciclo 19 en
silencio.

Vista nueva `v_categorias_populares`: pedidos, tarifa promedio y tasa de cancelación por categoría.

---

## 6. Decisiones tomadas

- **D1 — Hoja secundaria, no pantalla ni formulario largo.** El alta rápida sigue siendo rápida: quien
  no quiere detallar nada no toca la fila y pide igual.
- **D2 — Una categoría por mandado.** Multi-selección obligaría a una tabla puente y rompería la
  granularidad de `fact_pedidos` (un pedido contaría en N categorías). El detalle fino ya va en
  "¿Qué hay que recoger?".
- **D3 — La modalidad solo informa.** No toca `pricing.ts`. El precio lo sigue poniendo el cliente
  libremente, como desde el ciclo 19.
- **D4 — Sin paradas intermedias.** Dos puntos, como hoy.

---

## 7. Fases

| # | Qué | Cierra con |
|---|---|---|
| 1 | Migración 20, `config/errandDetails.ts`, Zod en `POST /orders`, `mapOrder` con la regla de PII, contrato de socket (R4) | typecheck backend + migración aplicada |
| 2 | `errandDraftStore`, paso `extras`, `ErrandExtrasSheet`, fila resumen y "desde S/ 3.00" | typecheck mobile |
| 3 | `OrderCard`, `ActiveDeliveryScreen`, `TrackingScreen` | typecheck mobile |
| 4 | Migración 21, `fn_sincronizar_pedido()`, `v_categorias_populares` | migración aplicada y verificada |

Fases 1–3 son el ciclo útil; la 4 es el DW y puede ir en commit aparte.

## 8. Correcciones posteriores (probando en el dispositivo)

Tres fallos que solo aparecieron con la app en la mano:

**`Invariant Violation: 'index' was provided but out of the provided snap points range`.**
`handleDetailsFocus` subía la hoja con `snapToIndex(1)` fijo. Funcionaba porque todos los pasos
tenían dos snap points, hasta que `extras` recibió uno solo (`['88%']`): ahí el único índice válido
es 0, y enfocar cualquier campo reventaba. El índice ahora sale del largo de la lista. `searching`
tenía la misma bomba puesta, sin campos de texto que la dispararan.

**El teclado tapaba la hoja entera.** La hoja cambia de contenido sin desmontar nada, así que venir
escribiendo la descripción y tocar "Detalles de la entrega" dejaba el teclado abierto sobre la hoja
nueva. `Keyboard.dismiss()` al entrar y al volver.

**Un tirón al abrir los extras.** Recibían un array de snap points distinto, y `@gorhom/bottom-sheet`
reconfigura sus posiciones justo cuando además se monta el formulario entero. Ahora `details` y
`extras` comparten la lista **y la referencia**, así que el cambio es solo animar del índice 0 al 1.
De paso, la hoja de extras se puede arrastrar hacia abajo.

## 9. Riesgo a vigilar

El único camino por el que el teléfono de un tercero podría filtrarse es `mapOrder` sin `viewer`, que
alimenta `GET /orders/available` **y** el `order:new` de la room `drivers`. Al cerrar la fase 1,
comprobar los dos: un repartidor que todavía no aceptó no debe poder leer ningún número.
