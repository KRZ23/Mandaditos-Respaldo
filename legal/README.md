# Documentos legales del piloto — Tu Encargo Ya!

Borradores para revisión de un abogado colegiado en Perú. **No son asesoría legal.**

| Archivo | Qué es |
|---|---|
| `Terminos_y_Condiciones_Repartidor.docx` | Contrato que firma cada repartidor. 15 cláusulas |
| `Ficha_Registro_Repartidor.docx` | Ficha de datos, declaración jurada y consentimiento de datos |
| `generar_documentos.py` | Genera los dos `.docx`. Editar acá y regenerar, no editar el Word suelto |

> ⚠ **Los T&C del repartidor se quedaron cortos con el ciclo 38.** El documento actual es anterior a
> la custodia y el traspaso, así que no cubre: que el encargo sigue siendo su responsabilidad tras un
> percance, que un traspaso sin código confirmado no traslada esa responsabilidad, y que puede
> disponer del contenido si el cliente cancela tarde. Hace falta una **addenda o una versión nueva**
> antes de que esas funciones se usen en operación real.
>
> **Y faltan los T&C del cliente por completo** — no hay documento. Detalle de lo que deben cubrir en
> `plan/33-legal-peru.md` §3.

```
pip install python-docx
python3 legal/generar_documentos.py
```

## Antes de imprimir

Completar en Word todo lo que aparece como línea de guiones bajos. Lo que **no puede quedar en
blanco**:

- Nombre, documento y domicilio del operador, y de su representante si es empresa.
- Fechas de inicio y fin del mes de piloto (cláusula novena).
- Correo o teléfono de contacto (cláusulas 5.1 y 8.6, y sección 10 de la ficha).
- Nombre y código del banco de datos inscrito ante la ANPD (cláusula 8.3).

Ese último obliga a hacer primero el registro en el RNPD. Es gratis y automático — ver
`plan/33-legal-peru.md`.

## Quién firma como operador

Si la empresa **todavía no está constituida**, firma la persona natural con su DNI. Es válido, pero
hay que saber lo que implica: **la responsabilidad es personal e ilimitada**, sin separación entre
el patrimonio del negocio y el propio. Constituir la SAC antes del piloto evita eso y de paso
resuelve lo del RUC 20 para las pasarelas de pago.

## El trámite notarial

Para un contrato de servicios **no hace falta escritura pública**. Lo que corresponde es
**legalización de firmas** ante notario, regulada por el Decreto Legislativo 1049, Ley del
Notariado.

**Qué hace y qué no hace:** el notario certifica que las firmas son de quienes dicen ser y en qué
fecha se pusieron. Eso da **fecha cierta** y hace muy difícil que alguien después niegue haber
firmado. Lo que el notario **no** hace es revisar ni aprobar el contenido — que el contrato esté
bien redactado sigue siendo responsabilidad de las partes y de su abogado.

Pasos:

1. Imprimir **dos ejemplares** de cada documento, a doble cara y sin grapar.
2. Ir los dos a la notaría, cada uno con su DNI original.
3. Firmar **delante del notario**. No firmar antes: si las firmas ya están puestas, muchas notarías
   piden un procedimiento distinto o lo rechazan.
4. El notario certifica y sella. Cada parte se lleva un original.
5. Guardar la ficha y las copias de los documentos del repartidor junto al contrato.

Costo referencial: entre **S/ 15 y S/ 40 por firma legalizada**, según la notaría. Con dos firmantes
y dos ejemplares, calcular alrededor de S/ 60 a S/ 160 por repartidor. Conviene preguntar por
**tarifa por volumen** si van a ser varios el mismo día.

Alternativa más barata y menos sólida: **firma simple con huella digital** en dos ejemplares, sin
notario. Sirve entre las partes, pero cualquiera puede negar la firma y no hay fecha cierta. Para un
piloto de un mes con pocos repartidores, la legalización vale lo que cuesta.

## Orden recomendado

1. Registrar el banco de datos en el RNPD (gratis) y anotar el código.
2. Completar los dos documentos con ese código y las fechas del piloto.
3. Que un abogado los revise. Es un piloto corto, pero la cláusula tercera —la naturaleza no
   laboral— merece una lectura profesional.
4. Verificar los documentos de cada repartidor **antes** de la firma: licencia, SOAT y registro
   municipal vigentes.
5. Firmar y legalizar.
6. Crear la cuenta en la aplicación **solo después** de tener la ficha firmada y los documentos
   archivados.

## Por qué el contrato insiste tanto en la independencia

La cláusula tercera repite de varias formas que el repartidor fija su precio, elige qué acepta y no
tiene horario. No es relleno: en Perú hay dos proyectos de ley para que los repartidores de
aplicativos pasen a régimen laboral, y mientras tanto el riesgo es que un juez encuentre
subordinación donde las partes decían que no la había.

El diseño de la aplicación ayuda, y por eso está escrito así: **el repartidor es quien propone el
precio** de cada encargo (el mecanismo de ofertas), y **puede rechazar sin consecuencia**. Ese
comportamiento es el respaldo fáctico de la cláusula. Si algún día se agregan penalizaciones por
rechazar encargos, bloqueos por baja aceptación o un ranking que en la práctica obligue a estar
conectado, esta cláusula empieza a sonar a papel mojado — conviene consultarlo con un laboralista
antes de construir algo así.

## Pendiente para la aplicación

Estos documentos declaran cosas que hoy el código no verifica:

- La aplicación **no comprueba** licencia, SOAT ni registro municipal antes de dejar que alguien se
  ponga en línea. Mientras eso no exista, la verificación es manual con esta ficha.
- **No hay alerta de vencimiento** del SOAT ni de la licencia. Por eso la ficha tiene esos dos
  campos en la sección de uso interno: hay que revisarlos a mano durante el piloto.
- El nombre comercial cambió a **Tu Encargo Ya!**, pero el código, el repositorio y la base de datos
  siguen diciendo Mandaditos. El rebranding es trabajo aparte.

## Sobre el nombre

Antes de gastar en el registro de marca, hacer la **búsqueda de antecedentes en INDECOPI**. "Tu
Encargo Ya!" es bastante más distintivo que la opción anterior, pero la búsqueda cuesta poco
comparado con perder la tasa de S/ 535 en una solicitud denegada.
