# Ciclo 74 — La razón social no era una S.A.C.

## Qué estaba mal

Los documentos legales —los Términos dentro de la app, `/privacidad` y `/borrar-cuenta`— firmaban
como **"Mandaditos SAC"**. Esa sociedad no existe.

El RUC del titular es **10754611915**. Es válido: verificador calculado con el algoritmo de SUNAT
(pesos `5,4,3,2,7,6,5,4,3,2`; suma 138; resto 6; dígito 5). Y empieza en `10`, que en la estructura
del RUC peruano significa **persona natural con negocio**, con el DNI embebido:
`10` + `75461191` + `5`. Una S.A.C. tendría RUC que empieza en `20`.

Operar así es perfectamente legal: una persona natural con negocio presta el servicio, factura,
cobra y atiende reclamos igual. Lo que no se puede es **declararse como sociedad anónima cerrada**,
porque eso identifica mal al proveedor. Es lo primero que se mira en un reclamo ante Indecopi, y el
reglamento del Libro de Reclamaciones (D.S. 011-2011-PCM, Anexo III vía D.S. 006-2014-PCM) exige el
nombre del proveedor, no la marca.

## Qué se hizo

Se separaron dos cosas que estaban mezcladas en un solo string:

| Concepto | Valor | Qué es |
|---|---|---|
| **Nombre comercial** | `Mandaditos` | La marca. No depende de la forma jurídica |
| **Razón social** | Apellidos y nombres del titular | Identificación legal. Sí depende |
| **RUC** | `10754611915` | |

En un RUC tipo 10 SUNAT no registra ninguna denominación: lo que muestra son los apellidos y
nombres de la persona, y **eso es** la razón social. No hay nada que averiguar más allá de copiar la
cabecera de la consulta RUC, que sale como `10754611915 - APELLIDOS NOMBRES`.

### Parametrización

Antes el nombre estaba escrito a mano en cuatro sitios. Ahora sale de una constante por lado:

| Archivo | Qué expone |
|---|---|
| `backend/src/config/legal.ts` | `NOMBRE_COMERCIAL`, `RUC` (env `LEGAL_RUC`), `RAZON_SOCIAL` (env `LEGAL_NAME`), `identificacionLegal()` |
| `mobile/src/config/legal.ts` | lo mismo, con `EXPO_PUBLIC_LEGAL_NAME` |

Consumidores:

- `backend/src/views/legalLayout.ts` — `EMPRESA = escapar(identificacionLegal())`, que heredan
  `privacidad.ts` y `borrarCuenta.ts`. El escape va ahí una vez porque las plantillas interpolan
  directo y los nombres con `&` existen.
- `mobile/src/components/TermsModal.tsx` — punto 1 (Naturaleza del Servicio). El punto 7
  (Eliminación de Cuenta) ya no nombra a nadie: dice "el formulario web público del servicio".

**La razón social va vacía en las plantillas de `.env` a propósito.** Es un dato personal del
titular y no corresponde que quede escrito en el repositorio. Con la variable vacía,
`identificacionLegal()` degrada a `Mandaditos · RUC 10754611915`: alcanza para probar, no para
publicar. Está anotado en `plan/46-antes-de-publicar.md` § A4, con una verificación que falla si las
dos variables no dicen lo mismo — si la web y la app declaran proveedores distintos, es peor que no
haberlo cambiado.

### Re-aceptación

`TERMS_VERSION` subió a **2026-09-24** en los dos `config/legal.ts`, así que `CompuertaTerminos`
—que compara `user.termsVersion === TERMS_VERSION`— va a pedir aceptar de nuevo a todos los usuarios
existentes. Es lo correcto: cambió quién es la contraparte del contrato, no la redacción.

## El día que exista la S.A.C.

1. `LEGAL_RUC` al RUC que empiece en `20`.
2. `LEGAL_NAME` y `EXPO_PUBLIC_LEGAL_NAME` a la denominación social.
3. Subir `TERMS_VERSION` en los dos `config/legal.ts`.
4. Actualizar el Libro de Reclamaciones y la cuenta de desarrollador de Play, que Google compara
   contra lo que declaran las páginas legales.

El nombre comercial no cambia.

## Verificación

```bash
cd backend && npx tsc --noEmit && cd ../mobile && npx tsc --noEmit

# Degradación sin la variable, y escape con ella
cd ../backend
LEGAL_NAME="PEREZ & HIJOS, JUAN" npx tsx -e "import('./src/views/legalLayout').then(m=>console.log(m.EMPRESA))"
# Mandaditos, servicio de PEREZ &amp; HIJOS, JUAN · RUC 10754611915

grep -rn "Mandaditos SAC" --include="*.ts" --include="*.tsx" backend/src mobile/src
# solo los comentarios que explican este cambio
```

## Pendiente

- Poner `LEGAL_NAME` y `EXPO_PUBLIC_LEGAL_NAME` con los apellidos y nombres de SUNAT.
- URL del Libro de Reclamaciones virtual en la landing, con el aviso del Anexo III en portada.
- Revisión legal de Términos, privacidad y las dos addendas. Están escritos contra el código, no
  por un abogado.
