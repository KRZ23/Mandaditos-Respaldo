# Casos de prueba funcionales

Ejecutados el 2026-10-07 02:14 con `backend/perf/escenarios/07_funcional.js` contra el backend de pruebas (mismo build que producción, base aislada `mandaditos_k6`). Cada caso corre en orden y deja el estado que necesita el siguiente: es el recorrido real de un mandado de punta a punta.

**Resultado: 44 de 44 casos aprobados.**

| ID | Módulo | Caso | Resultado esperado | Resultado obtenido | Tiempo | Estado |
|---|---|---|---|---|---:|---|
| CP-01 | Autenticación | Registro de un cliente nuevo | 201 y token | 201 · rol CLIENT | 276 ms | Aprobado |
| CP-02 | Autenticación | Registro con un correo ya usado | 400 genérico, sin revelar que existe | 400 · No se pudo crear la cuenta. | 250 ms | Aprobado |
| CP-03 | Autenticación | Registro con contraseña de menos de 8 caracteres | 400 | 400 | 2 ms | Aprobado |
| CP-04 | Autenticación | Inicio de sesión correcto | 200, token y refresh token | 200 · rol CLIENT | 270 ms | Aprobado |
| CP-05 | Autenticación | Inicio de sesión con contraseña errada | 401 | 401 | 602 ms | Aprobado |
| CP-06 | Autenticación | Consultar el perfil propio | 200 con el correo de la sesión | 200 | 3 ms | Aprobado |
| CP-07 | Autenticación | Renovar la sesión con el refresh token | 200 y tokens nuevos | 200 | 6 ms | Aprobado |
| CP-08 | Autenticación | Reusar un refresh token ya rotado | 401 | 401 | 1 ms | Aprobado |
| CP-09 | Mandados | Cotizar la tarifa sugerida del recorrido | 200 con banda de tarifa | 200 · 1.2 km · sugerido S/3.5 | 17 ms | Aprobado |
| CP-10 | Mandados | Crear un mandado con tarifa menor al mínimo (S/2) | 400 | 400 | 2 ms | Aprobado |
| CP-11 | Mandados | Crear un mandado (Create) | 201 en PENDING_ASSIGNMENT | 201 · estado PENDING_ASSIGNMENT | 14 ms | Aprobado |
| CP-12 | Mandados | Crear un segundo mandado con uno activo | Rechazado (409/429) | 429 · too_many_active | 2 ms | Aprobado |
| CP-13 | Mandados | Leer el mandado propio (Read) | 200 con los datos | 200 | 3 ms | Aprobado |
| CP-14 | Mandados | Listar los mandados propios | 200 e incluye el creado | 200 | 3 ms | Aprobado |
| CP-15 | Mandados | Subir la tarifa del mandado (Update) | 200 y tarifa nueva | 200 · tarifa 7 | 6 ms | Aprobado |
| CP-16 | Repartidor | Ponerse en línea sin turno contratado | 403 shift_required | 403 · shift_required | 3 ms | Aprobado |
| CP-17 | Repartidor | Ponerse en línea con turno activo | 200 | 200 | 4 ms | Aprobado |
| CP-18 | Repartidor | Ver la bolsa de mandados disponibles | 200 e incluye el mandado | 200 | 2 ms | Aprobado |
| CP-19 | Repartidor | Un cliente intenta ver la bolsa de repartidores | 403 | 403 | 1 ms | Aprobado |
| CP-20 | Ofertas | El repartidor oferta por el mandado | 201 | 201 | 7 ms | Aprobado |
| CP-21 | Ofertas | El cliente ve las ofertas de su mandado | 200 con 1 oferta | 200 · 1 oferta(s) | 13 ms | Aprobado |
| CP-22 | Ofertas | El cliente acepta la oferta | 200 y mandado ASSIGNED | 200 | 12 ms | Aprobado |
| CP-23 | Entrega | Otro repartidor intenta mover el mandado | 403 | 403 | 1 ms | Aprobado |
| CP-24 | Entrega | Saltar de ASSIGNED a DELIVERED | 409 (transición inválida) | 409 | 1 ms | Aprobado |
| CP-25 | Entrega | Llegar al punto de recojo | 200 y mandado PICKED_UP | 200 | 7 ms | Aprobado |
| CP-26 | Entrega | Salir hacia la entrega | 200 y mandado IN_TRANSIT | 200 | 7 ms | Aprobado |
| CP-27 | Entrega | El cliente genera el código de entrega | 201 con código de 6 dígitos | 201 | 4 ms | Aprobado |
| CP-28 | Entrega | Marcar entregado sin presentar el código | 409 delivery_code_required | 409 | 1 ms | Aprobado |
| CP-29 | Entrega | Presentar un código incorrecto | 409 invalid_code | 409 | 1 ms | Aprobado |
| CP-30 | Entrega | Presentar el código correcto | 200 | 200 | 3 ms | Aprobado |
| CP-31 | Entrega | Marcar el mandado como entregado | 200 y mandado DELIVERED | 200 | 25 ms | Aprobado |
| CP-32 | Entrega | Calificar antes de confirmar la recepción | 409 | 409 | 1 ms | Aprobado |
| CP-33 | Entrega | El cliente confirma que recibió el encargo | 200 y COMPLETED_CONFIRMED | 200 | 9 ms | Aprobado |
| CP-34 | Entrega | El cliente califica al repartidor | 201 | 201 | 3 ms | Aprobado |
| CP-35 | Mandados | Cancelar un mandado sin asignar (Delete) | 200 y ya no queda activo | 200 · después: 404 (borrado) | 12 ms | Aprobado |
| CP-36 | Administración | El administrador lista usuarios | 200 | 200 | 4 ms | Aprobado |
| CP-37 | Administración | Suspender una cuenta corta su sesión al instante | 200; token → 401; login → 403 | 200 · token: 401 · login: 403 account_suspended | 8 ms | Aprobado |
| CP-38 | Courier | El comercio crea una categoría de su carta (Create) | 201 | 201 | 7 ms | Aprobado |
| CP-39 | Courier | El comercio renombra la categoría (Update) | 200 | 200 | 5 ms | Aprobado |
| CP-40 | Courier | El comercio elimina la categoría (Delete) | 200/204 | 200 | 4 ms | Aprobado |
| CP-41 | Courier | Un cliente intenta editar la carta del comercio | 403/404 | 404 | 1 ms | Aprobado |
| CP-43 | Mandados | Un repartidor intenta crear un mandado | 403 | 403 | 1 ms | Aprobado |
| CP-44 | Mandados | Un comercio intenta crear un mandado | 403 | 403 | 1 ms | Aprobado |
| CP-42 | Courier | El cliente ve los comercios cercanos (Read) | 200 e incluye el comercio | 200 | 3 ms | Aprobado |

## Por módulo

| Módulo | Casos | Aprobados |
|---|---:|---:|
| Autenticación | 8 | 8 |
| Mandados | 10 | 10 |
| Repartidor | 4 | 4 |
| Ofertas | 3 | 3 |
| Entrega | 12 | 12 |
| Administración | 2 | 2 |
| Courier | 5 | 5 |
