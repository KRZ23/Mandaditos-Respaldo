# Ciclo 87 — Correos con diseño

> **Estado: implementado en la rama `claude/correos-con-diseno`, sin desplegar.**
> Solo backend: no necesita build de la app ni migraciones. Falta la prueba en
> Gmail y Outlook de verdad (ver "Cómo se comprueba").

## Por qué

Los cinco correos que manda el backend son texto plano (`enviarCorreo` arma el
cuerpo con `text`). Funcionan, pero se ven como un aviso automático cualquiera:
la marca no aparece, el código de verificación se pierde en medio de un párrafo
y el enlace de recuperación es una línea larga sin forma de botón.

El pedido del dueño: que se vean de Mandaditos, **sin adornos**. Nada de emojis,
degradados, ilustraciones ni "diseño de IA". La paleta de la app y nada más.

## Paleta

La de `mobile/src/theme/colors.ts`, que es la vigente (la tabla de `AGENTS.md`
tiene valores viejos):

| Uso | Token | Valor |
|---|---|---|
| Fondo del correo | `background` | `#FFF5F0` |
| Tarjeta | `surface` | `#FFFFFF` |
| Texto | `textPrimary` | `#1A1853` |
| Texto secundario, pie | `textSecondary` | `#64748B` |
| Botón, marca, acento | `primary` | `#F15A24` |
| Bordes, separadores | `border` | `#F0E6F6` |
| Caja del código | `chipBg` | `#FEF0E8` |

Tipografía: Nunito Sans, la de la app, cargada con `<link>` de Google Fonts
(funciona en Apple Mail y iOS) con `-apple-system, Segoe UI, Roboto, Arial` de
respaldo (Gmail no carga fuentes externas).

## Diseño

Una sola plantilla, `services/correoPlantilla.ts`, y cada correo solo le pasa su
contenido:

```
┌──────────────────────────────── fondo #FFF5F0 ┐
│          [logo]                 ← 80 px, centrado │
│  ┌──────────────── tarjeta blanca, radio 16 ┐  │
│  │ Título                                   │  │
│  │ Párrafo                                  │  │
│  │ ┌──────────┐                             │  │
│  │ │  482913  │  ← código, si lo hay         │  │
│  │ └──────────┘                             │  │
│  │ [ Botón coral ]  ← acción, si la hay     │  │
│  │ Párrafo de cierre, en gris               │  │
│  └──────────────────────────────────────────┘  │
│   Pie: por qué te llega · soporte · razón social│
└────────────────────────────────────────────────┘
```

- **Tablas y estilos en línea.** Es lo único que Gmail, Outlook y los clientes de
  Android respetan. Ancho máximo de 560 px y centrado; en el teléfono ocupa todo
  el ancho.
- **El logo arriba, centrado** (pedido del dueño, 2026-10-29): `logo-lockup.png`
  reducido a 151×192 (`backend/assets/logo-correo.png`) y mostrado a 80 px de
  alto. Gmail no muestra imágenes incrustadas, así que se pide por URL a
  `GET /marca/logo-correo.png` (`routes/marca.ts`): un archivo fijo por su
  nombre, no un `express.static`. Con las imágenes bloqueadas se lee su `alt`
  ("Mandaditos"), y sin `APP_URL` el encabezado vuelve al nombre en texto.
- **Preencabezado oculto** (`preheader`): la línea que el cliente de correo
  muestra junto al asunto. Hoy muestra el primer renglón del cuerpo.
- **El código** (verificación, reclamo) va en una caja propia, grande y con
  espacio entre dígitos, seleccionable para copiarlo.
- **El botón** es un enlace con fondo coral y radio 12, hecho con tabla para que
  Outlook lo pinte.
- **`color-scheme: light`.** En modo oscuro Gmail invierte colores por su cuenta;
  con fondos claros declarados el resultado se mantiene legible.
- **Pie** con por qué le llega el correo, el correo de soporte y la
  identificación legal (`EMPRESA` de `legalLayout.ts`), igual que las páginas
  públicas.

## Texto y HTML, los dos

`enviarCorreo(to, subject, text, contexto, html?)`: el `html` es opcional y el
texto se sigue mandando siempre. Resend arma un correo `multipart/alternative`:
quien no muestra HTML ve el texto de hoy. Los textos actuales no se reescriben;
se ordenan para la plantilla.

Todo lo que entra al HTML pasa por `escapar()`: el nombre de una persona, el
resumen del reclamo y los datos del proveedor vienen de lo que alguien escribió.

## Los correos

| Correo | Título | Caja | Botón |
|---|---|---|---|
| Código de verificación | Confirma tu correo | El código de 6 dígitos | — |
| Recuperar contraseña | Cambia tu contraseña | El código largo, en letra chica, como respaldo | "Abrir en la app" (`mandaditos://reset?token=…`) |
| Ya tienes una cuenta | Ya tienes una cuenta | — | — |
| Constancia del Libro de Reclamaciones | Registramos tu reclamo / queja | El código del reclamo | — |
| Invitación de repartidor (plan 85) | Te invitamos a repartir con Mandaditos | — | "Crear mi contraseña" (`/activar-cuenta`) |

La constancia del reclamo muestra el resumen como una tabla de dos columnas
(campo y valor): es un documento que la persona puede necesitar mostrar.

**Ojo con el botón de recuperación.** Gmail quita de los enlaces HTML los
esquemas que no son `http(s)`, así que el botón `mandaditos://` puede no hacer
nada en Gmail. Por eso el correo de recuperación conserva el código como
respaldo y, cuando el plan 85 esté en `main`, el botón pasa a apuntar a la página
`/activar-cuenta`, que sirve igual para recuperar y ofrece abrir la app desde
ahí. Es un cambio de una línea, que va en el commit que integre las dos ramas.

## Cómo se comprueba

- `npx tsx scripts/vista-correos.ts <carpeta>` escribe cada correo como `.html`
  para abrirlo en el navegador (cuatro en esta rama; la invitación se suma al
  juntarse con el plan 85). No manda nada: intercepta el envío a Resend. Se
  revisaron capturas a 375 px y a 800 px de ancho.
- `tsc --noEmit`.
- Antes de darlo por bueno en producción: mandar uno de cada uno a una cuenta de
  Gmail y a una de Outlook (con `RESEND_API_KEY`), porque ningún navegador
  reproduce exactamente lo que hace un cliente de correo.

## Lo que no toca

`views/legalLayout.ts` y las páginas públicas siguen como están. La plantilla
toma los mismos colores pero es otro medio (un correo no puede usar `<style>`
con seguridad).

`correoInvitacion.ts`, del plan 85, vive en su propio archivo para que esta rama
y la de alta no se pisen. Al juntarse, la invitación pasa a la plantilla.
