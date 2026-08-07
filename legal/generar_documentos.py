#!/usr/bin/env python3
"""
Genera los documentos legales del piloto en formato .docx.

    python3 legal/generar_documentos.py

Produce:
    legal/Terminos_y_Condiciones_Repartidor.docx
    legal/Ficha_Registro_Repartidor.docx

Los espacios a completar van como líneas de guiones bajos, para llenar a mano o
en Word antes de imprimir.
"""

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Cm, Pt, RGBColor
from docx.oxml.ns import qn
from docx.oxml import OxmlElement
from pathlib import Path

SALIDA = Path(__file__).parent
MARCA = "TU ENCARGO YA!"


# ---------------------------------------------------------------- utilidades

def preparar(doc):
    """Márgenes de documento legal y tipografía sobria."""
    for seccion in doc.sections:
        seccion.top_margin = Cm(2.5)
        seccion.bottom_margin = Cm(2.5)
        seccion.left_margin = Cm(3.0)
        seccion.right_margin = Cm(2.5)

    normal = doc.styles["Normal"]
    normal.font.name = "Arial"
    normal.font.size = Pt(11)
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), "Arial")
    normal.paragraph_format.space_after = Pt(8)
    normal.paragraph_format.line_spacing = 1.15


def numerar_paginas(doc):
    """Pie de página con 'Página X de Y'."""
    pie = doc.sections[0].footer.paragraphs[0]
    pie.alignment = WD_ALIGN_PARAGRAPH.CENTER
    pie.text = ""

    def campo(instruccion):
        inicio = OxmlElement("w:fldChar")
        inicio.set(qn("w:fldCharType"), "begin")
        instr = OxmlElement("w:instrText")
        instr.set(qn("xml:space"), "preserve")
        instr.text = instruccion
        fin = OxmlElement("w:fldChar")
        fin.set(qn("w:fldCharType"), "end")
        return inicio, instr, fin

    corrida = pie.add_run()
    corrida.font.size = Pt(9)
    corrida.text = "Página "
    for elemento in campo("PAGE"):
        corrida._r.append(elemento)
    corrida2 = pie.add_run(" de ")
    corrida2.font.size = Pt(9)
    for elemento in campo("NUMPAGES"):
        corrida2._r.append(elemento)


def titulo(doc, texto, tamano=13):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run(texto)
    r.bold = True
    r.font.size = Pt(tamano)
    p.paragraph_format.space_after = Pt(4)
    return p


def clausula(doc, encabezado):
    p = doc.add_paragraph()
    r = p.add_run(encabezado)
    r.bold = True
    r.font.size = Pt(11)
    p.paragraph_format.space_before = Pt(12)
    p.paragraph_format.space_after = Pt(6)
    return p


def parrafo(doc, texto, sangria=0.0, justificar=True):
    p = doc.add_paragraph(texto)
    if justificar:
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    if sangria:
        p.paragraph_format.left_indent = Cm(sangria)
    return p


def linea(doc, etiqueta, largo=45, ancho_etiqueta=None):
    """Campo para llenar a mano: 'Etiqueta: ______________'."""
    texto = f"{etiqueta}: " + "_" * largo
    p = doc.add_paragraph(texto)
    p.paragraph_format.space_after = Pt(10)
    return p


def opciones(doc, etiqueta, valores, sangria=0.0):
    marcas = "   ".join(f"(   ) {v}" for v in valores)
    p = doc.add_paragraph(f"{etiqueta}:   {marcas}")
    p.paragraph_format.space_after = Pt(10)
    if sangria:
        p.paragraph_format.left_indent = Cm(sangria)
    return p


def bloque_firmas(doc, izquierda, derecha):
    doc.add_paragraph()
    tabla = doc.add_table(rows=1, cols=2)
    tabla.autofit = True
    for celda, lineas in zip(tabla.rows[0].cells, (izquierda, derecha)):
        celda.paragraphs[0].text = ""
        for i, texto in enumerate(lineas):
            p = celda.paragraphs[0] if i == 0 else celda.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            r = p.add_run(texto)
            r.font.size = Pt(10)
            if i == 1:
                r.bold = True
            p.paragraph_format.space_after = Pt(2)
    return tabla


# ------------------------------------------------- documento 1: términos

def terminos():
    doc = Document()
    preparar(doc)
    numerar_paginas(doc)

    titulo(doc, "TÉRMINOS Y CONDICIONES DE PARTICIPACIÓN")
    titulo(doc, "COMO REPARTIDOR INDEPENDIENTE")
    p = titulo(doc, f"PLAN PILOTO {MARCA}", tamano=11)
    p.paragraph_format.space_after = Pt(16)

    parrafo(
        doc,
        "Conste por el presente documento privado, el acuerdo de participación en plan piloto "
        "que celebran de una parte ____________________________________________, identificado "
        "con ______________ N.° ________________, con domicilio en "
        "____________________________________________, distrito de ______________________, "
        "provincia de Paita, departamento de Piura, representado por "
        "____________________________________________, identificado con DNI N.° ______________, "
        "a quien en adelante se denominará EL OPERADOR; y de la otra parte "
        "____________________________________________, identificado con DNI N.° ______________, "
        "con domicilio en ____________________________________________, distrito de "
        "______________________, a quien en adelante se denominará EL REPARTIDOR; en los términos "
        "y condiciones siguientes:",
    )

    clausula(doc, "PRIMERA.— ANTECEDENTES Y NATURALEZA DEL PLAN PILOTO")
    parrafo(
        doc,
        f"1.1. EL OPERADOR ha desarrollado una aplicación móvil denominada comercialmente "
        f"{MARCA} (en adelante, LA PLATAFORMA), cuya única función es poner en contacto a personas "
        "que necesitan trasladar un encargo, en adelante LOS CLIENTES, con personas naturales "
        "independientes que ofrecen ese servicio de traslado.",
    )
    parrafo(
        doc,
        "1.2. Las partes declaran que el presente acuerdo se celebra en el marco de una prueba de "
        "puesta en marcha de carácter experimental, cuyo propósito es validar el funcionamiento "
        "técnico de LA PLATAFORMA y la viabilidad operativa del servicio en la provincia de Paita.",
    )
    parrafo(
        doc,
        "1.3. EL REPARTIDOR declara conocer y aceptar que LA PLATAFORMA se encuentra en fase de "
        "prueba y puede presentar fallas o interrupciones; que EL OPERADOR no garantiza un volumen "
        "mínimo de encargos, ni ingresos mínimos, ni la continuidad del servicio una vez concluido "
        "el plazo del piloto; y que la conclusión del piloto no genera derecho a indemnización, "
        "compensación, renovación automática ni expectativa de continuidad de ningún tipo.",
    )

    clausula(doc, "SEGUNDA.— OBJETO")
    parrafo(
        doc,
        "2.1. Por el presente acuerdo, EL OPERADOR autoriza a EL REPARTIDOR a acceder y utilizar "
        "LA PLATAFORMA durante el plazo del piloto, con la finalidad de que este último, actuando "
        "por cuenta y riesgo propios, ofrezca sus servicios de traslado de encargos a LOS CLIENTES "
        "que publiquen solicitudes.",
    )
    parrafo(
        doc,
        "2.2. El servicio que presta EL REPARTIDOR consiste exclusivamente en recoger un encargo en "
        "un punto y trasladarlo a otro. EL REPARTIDOR no adquiere, no compra, no paga ni adelanta "
        "dinero por los bienes trasladados, ni actúa como comisionista de compra.",
    )
    parrafo(
        doc,
        "2.3. EL OPERADOR no es parte del servicio de traslado. Su rol se limita a la "
        "intermediación tecnológica entre LOS CLIENTES y EL REPARTIDOR.",
    )

    clausula(doc, "TERCERA.— NATURALEZA JURÍDICA DE LA RELACIÓN")
    parrafo(
        doc,
        "3.1. Las partes declaran de manera expresa que el presente acuerdo es de naturaleza civil "
        "y se rige por el Código Civil. No existe entre las partes relación laboral, vínculo de "
        "subordinación ni contrato de trabajo de ninguna naturaleza.",
    )
    parrafo(
        doc,
        "3.2. Como manifestación de la autonomía de EL REPARTIDOR, las partes dejan constancia de "
        "que EL REPARTIDOR fija libremente el precio de cada servicio que ofrece, mediante el "
        "mecanismo de oferta de LA PLATAFORMA, sin que EL OPERADOR intervenga, sugiera ni imponga "
        "tarifa alguna; decide libremente qué solicitudes acepta y cuáles rechaza, sin necesidad de "
        "justificación y sin consecuencia adversa alguna por rechazar; no está sujeto a jornada, "
        "horario, turno ni cuota, decidiendo cuándo conectarse y cuándo desconectarse; no se "
        "encuentra obligado a exclusividad, pudiendo prestar servicios simultáneamente para otras "
        "plataformas, empresas o clientes propios; aporta sus propias herramientas de trabajo, "
        "incluyendo vehículo, combustible, mantenimiento, teléfono móvil, plan de datos y equipo de "
        "protección personal; y no recibe órdenes, instrucciones ni supervisión de EL OPERADOR "
        "sobre la forma de ejecutar el traslado, salvo las condiciones de seguridad exigidas por la "
        "normativa vigente.",
    )
    parrafo(
        doc,
        "3.3. EL REPARTIDOR asume por cuenta propia sus obligaciones tributarias y, de "
        "corresponder, su afiliación a un sistema de seguridad social y previsional.",
    )

    clausula(doc, "CUARTA.— REQUISITOS Y OBLIGACIONES DE EL REPARTIDOR")
    parrafo(
        doc,
        "4.1. EL REPARTIDOR declara bajo juramento contar, durante toda la vigencia del acuerdo, "
        "con la documentación exigida por el Decreto Supremo N.° 006-2025-MTC y demás normas "
        "aplicables al servicio de transporte de envíos de entrega rápida, a saber: Documento "
        "Nacional de Identidad o Carné de Extranjería vigente; licencia de conducir vigente de la "
        "categoría correspondiente al vehículo que utiliza; Seguro Obligatorio de Accidentes de "
        "Tránsito vigente; Certificado de Inspección Técnica Vehicular vigente, cuando corresponda; "
        "e inscripción vigente en el Registro Nacional de Proveedores y Conductores del Transporte "
        "de Envíos de Entrega Rápida, administrado por la Municipalidad Provincial de Paita dentro "
        "del Sistema Nacional de Registros de Transporte y Tránsito.",
    )
    parrafo(
        doc,
        "4.2. EL REPARTIDOR se obliga a comunicar a EL OPERADOR, dentro de las veinticuatro (24) "
        "horas, el vencimiento, suspensión, pérdida o cancelación de cualquiera de los documentos "
        "señalados en el numeral anterior, y a abstenerse de conectarse a LA PLATAFORMA mientras "
        "alguno de ellos no se encuentre vigente.",
    )
    parrafo(
        doc,
        "4.3. Durante la prestación del servicio, EL REPARTIDOR se obliga a usar casco de seguridad "
        "homologado y chaleco reflectivo con su número de registro visible; mantener el vehículo en "
        "condiciones operativas, incluyendo frenos, luces delanteras y traseras, claxon y elementos "
        "reflectivos; portar el compartimento de carga fijado al chasis y rotulado con la placa; no "
        "transportar pasajeros durante la prestación del servicio; y respetar el Reglamento "
        "Nacional de Tránsito y las normas municipales aplicables.",
    )
    parrafo(
        doc,
        "4.4. En la ejecución del encargo, EL REPARTIDOR se obliga a recogerlo en el punto indicado "
        "y entregarlo íntegro en el punto de destino; no abrir, manipular, usar, consumir ni "
        "sustituir su contenido; actualizar de forma veraz los estados del encargo en "
        "LA PLATAFORMA; tratar a LOS CLIENTES y destinatarios con respeto, absteniéndose de toda "
        "conducta de hostigamiento, discriminación o violencia; y no contactar a LOS CLIENTES ni a "
        "los destinatarios para fines ajenos al encargo.",
    )
    parrafo(
        doc,
        "4.5. EL REPARTIDOR se obliga a rechazar y no trasladar dinero en efectivo, armas, drogas, "
        "estupefacientes, sustancias tóxicas o inflamables, animales vivos, bienes de procedencia "
        "ilícita, medicamentos sujetos a receta retenida y cualquier bien cuyo traslado esté "
        "prohibido por ley. Ante duda razonable sobre el contenido, debe rechazar el encargo.",
    )

    clausula(doc, "QUINTA.— OBLIGACIONES DE EL OPERADOR")
    parrafo(
        doc,
        "5.1. EL OPERADOR se obliga a mantener LA PLATAFORMA operativa durante el piloto, dentro de "
        "sus posibilidades técnicas y conforme a la naturaleza experimental declarada en la "
        "cláusula primera; poner a disposición de EL REPARTIDOR las solicitudes de encargo "
        "disponibles, sin discriminación arbitraria; no modificar unilateralmente el precio "
        "ofertado y aceptado por un encargo ya asignado; tratar los datos personales de "
        "EL REPARTIDOR conforme a la cláusula octava; y mantener un canal de comunicación para "
        "consultas e incidencias en ______________________________________.",
    )
    parrafo(
        doc,
        "5.2. EL OPERADOR no se obliga a generar un número determinado de encargos, ni responde por "
        "la decisión de LOS CLIENTES de elegir a uno u otro repartidor.",
    )

    clausula(doc, "SEXTA.— PRECIO, COBRO Y COMISIÓN")
    parrafo(
        doc,
        "6.1. El precio de cada servicio es el monto ofertado por EL REPARTIDOR y aceptado por "
        "EL CLIENTE a través de LA PLATAFORMA, y constituye la contraprestación íntegra del "
        "servicio.",
    )
    parrafo(
        doc,
        "6.2. Durante el piloto, EL REPARTIDOR cobra directamente de EL CLIENTE, en efectivo o "
        "mediante billetera digital, al momento de la entrega. EL OPERADOR no recauda, no retiene, "
        "no administra ni custodia en ningún momento el dinero de LOS CLIENTES ni de "
        "EL REPARTIDOR.",
    )
    parrafo(
        doc,
        "6.3. Durante el plazo del presente piloto, EL OPERADOR no cobrará comisión alguna a "
        "EL REPARTIDOR.",
    )
    parrafo(
        doc,
        "6.4. Cualquier modificación futura del esquema de comisiones no será aplicable a este "
        "piloto y requerirá acuerdo nuevo y expreso entre las partes.",
    )
    parrafo(
        doc,
        "6.5. EL REPARTIDOR es el único responsable de emitir los comprobantes de pago que "
        "correspondan conforme a la normativa tributaria y de declarar sus ingresos ante la "
        "Superintendencia Nacional de Aduanas y de Administración Tributaria.",
    )

    clausula(doc, "SÉTIMA.— RESPONSABILIDAD")
    parrafo(
        doc,
        "7.1. EL REPARTIDOR es el único responsable frente a EL CLIENTE, el destinatario y terceros "
        "por la pérdida, deterioro, sustracción o demora del encargo mientras se encuentre bajo su "
        "custodia, desde el recojo hasta la entrega; por los daños personales o materiales que "
        "ocasione con su vehículo o con motivo del servicio; y por las infracciones de tránsito y "
        "sanciones administrativas que se le impongan.",
    )
    parrafo(
        doc,
        "7.2. EL OPERADOR responde únicamente por el funcionamiento de LA PLATAFORMA como "
        "herramienta de intermediación, dentro de los límites propios de una prueba experimental. "
        "No responde por la conducta de LOS CLIENTES ni de EL REPARTIDOR, ni por el contenido, "
        "licitud o valor de los encargos.",
    )
    parrafo(
        doc,
        "7.3. EL REPARTIDOR declara conocer que el Seguro Obligatorio de Accidentes de Tránsito no "
        "cubre la mercadería trasladada, y que puede contratar por su cuenta un seguro de "
        "mercadería si lo estima conveniente.",
    )

    clausula(doc, "OCTAVA.— PROTECCIÓN DE DATOS PERSONALES")
    parrafo(
        doc,
        "8.1. Conforme a la Ley N.° 29733, Ley de Protección de Datos Personales, y su Reglamento "
        "aprobado por Decreto Supremo N.° 016-2024-JUS, EL REPARTIDOR otorga su consentimiento "
        "libre, previo, expreso, inequívoco e informado para que EL OPERADOR trate sus nombres y "
        "apellidos, documento de identidad y fecha de nacimiento, con la finalidad de identificarlo "
        "y verificar el cumplimiento de los requisitos legales; su teléfono y correo electrónico, "
        "para las comunicaciones operativas del servicio; su domicilio, para fines de registro y "
        "contacto; los datos de su licencia de conducir, placa, Seguro Obligatorio de Accidentes de "
        "Tránsito e inscripción municipal, para verificar el cumplimiento del Decreto Supremo "
        "N.° 006-2025-MTC; su ubicación geográfica en tiempo real e histórica, para mostrarle los "
        "encargos cercanos, permitir el seguimiento del encargo por EL CLIENTE y acreditar la "
        "ejecución del servicio; y su historial de encargos, ofertas y calificaciones, para el "
        "funcionamiento de LA PLATAFORMA y la evaluación del piloto.",
    )
    parrafo(
        doc,
        "8.2. EL REPARTIDOR declara comprender que su ubicación se registra mientras se encuentra "
        "conectado y disponible en LA PLATAFORMA, y durante la ejecución de un encargo, y que puede "
        "interrumpir dicho registro en cualquier momento desconectándose de LA PLATAFORMA.",
    )
    parrafo(
        doc,
        "8.3. Los datos se almacenan en el banco de datos denominado "
        "______________________________________, inscrito ante la Autoridad Nacional de Protección "
        "de Datos Personales con código ______________________, cuyo titular es EL OPERADOR.",
    )
    parrafo(
        doc,
        "8.4. Los datos se conservarán durante la vigencia del piloto y por el plazo adicional "
        "necesario para atender obligaciones legales, contables y eventuales reclamos, luego de lo "
        "cual serán suprimidos.",
    )
    parrafo(
        doc,
        "8.5. EL OPERADOR podrá encargar el tratamiento a proveedores de servicios de "
        "infraestructura tecnológica en la nube, quienes actúan como encargados de tratamiento y "
        "pueden encontrarse fuera del territorio nacional. EL REPARTIDOR declara estar informado de "
        "este flujo transfronterizo y lo consiente.",
    )
    parrafo(
        doc,
        "8.6. EL REPARTIDOR puede ejercer sus derechos de acceso, rectificación, cancelación y "
        "oposición, de forma gratuita, escribiendo a ______________________________________.",
    )
    parrafo(
        doc,
        "8.7. EL REPARTIDOR se obliga a guardar reserva absoluta sobre los datos de LOS CLIENTES y "
        "destinatarios a los que acceda con ocasión de un encargo, y a no conservarlos, copiarlos, "
        "difundirlos ni usarlos para ningún fin distinto de la ejecución de ese encargo.",
    )

    clausula(doc, "NOVENA.— PLAZO")
    parrafo(
        doc,
        "9.1. El presente acuerdo tiene una vigencia de un (1) mes calendario, iniciando el "
        "______ de ____________________ de 20____ y concluyendo el ______ de "
        "____________________ de 20____.",
    )
    parrafo(
        doc,
        "9.2. Al vencimiento del plazo, el acuerdo se extingue de pleno derecho, sin necesidad de "
        "aviso previo ni acto adicional alguno, y sin renovación automática.",
    )
    parrafo(
        doc,
        "9.3. Cualquiera de las partes puede resolver el acuerdo antes del vencimiento, en "
        "cualquier momento y sin expresión de causa, comunicándolo a la otra por cualquier medio "
        "escrito, incluido correo electrónico o mensajería instantánea, sin que ello genere "
        "penalidad ni indemnización.",
    )

    clausula(doc, "DÉCIMA.— SUSPENSIÓN DEL ACCESO")
    parrafo(
        doc,
        "10.1. EL OPERADOR podrá suspender de inmediato el acceso de EL REPARTIDOR a LA PLATAFORMA "
        "en caso de vencimiento o pérdida de vigencia de cualquiera de los documentos señalados en "
        "el numeral 4.1; indicio razonable de sustracción, apropiación o manipulación de un "
        "encargo; conducta de hostigamiento, discriminación o violencia contra clientes, "
        "destinatarios u otros repartidores; uso indebido de datos personales de terceros; o "
        "suplantación de identidad o cesión de la cuenta a un tercero.",
    )
    parrafo(
        doc,
        "10.2. La suspensión será comunicada a EL REPARTIDOR indicando el motivo, y este podrá "
        "presentar sus descargos por el canal señalado en el numeral 5.1.",
    )

    clausula(doc, "UNDÉCIMA.— PROPIEDAD INTELECTUAL Y CONFIDENCIALIDAD")
    parrafo(
        doc,
        "11.1. LA PLATAFORMA, su código fuente, marcas, signos distintivos y contenidos son de "
        "titularidad exclusiva de EL OPERADOR. El presente acuerdo no transfiere derecho de "
        "propiedad intelectual alguno.",
    )
    parrafo(
        doc,
        "11.2. EL REPARTIDOR se obliga a no divulgar información no pública de LA PLATAFORMA a la "
        "que acceda durante el piloto, obligación que subsiste por un (1) año después de concluido "
        "el acuerdo.",
    )
    parrafo(
        doc,
        "11.3. La obligación de confidencialidad no restringe el derecho de EL REPARTIDOR a opinar "
        "públicamente sobre el servicio ni a formular reclamos ante las autoridades competentes.",
    )

    clausula(doc, "DUODÉCIMA.— RETROALIMENTACIÓN DEL PILOTO")
    parrafo(
        doc,
        "12.1. Siendo el objeto de este acuerdo una prueba de puesta en marcha, EL REPARTIDOR "
        "podrá, sin estar obligado, reportar fallas, sugerencias y observaciones sobre "
        "LA PLATAFORMA. EL OPERADOR podrá usarlas libremente para mejorarla, sin que ello genere "
        "contraprestación ni derecho de coautoría.",
    )

    clausula(doc, "DECIMOTERCERA.— DOMICILIO Y COMUNICACIONES")
    parrafo(
        doc,
        "13.1. Las partes señalan como domicilios los indicados en la parte introductoria. Toda "
        "comunicación se entenderá válidamente efectuada en dichas direcciones, así como en los "
        "correos electrónicos y números telefónicos declarados en la Ficha de Registro del "
        "Repartidor, que forma parte integrante de este acuerdo. Cualquier variación de domicilio "
        "deberá comunicarse por escrito con cinco (5) días de anticipación.",
    )

    clausula(doc, "DECIMOCUARTA.— SOLUCIÓN DE CONTROVERSIAS")
    parrafo(
        doc,
        "14.1. Las partes procurarán resolver de buena fe cualquier discrepancia derivada del "
        "presente acuerdo mediante trato directo, en un plazo de quince (15) días calendario. De no "
        "llegar a acuerdo, se someten a la competencia de los jueces y tribunales del Distrito "
        "Judicial de Piura, renunciando al fuero de sus domicilios. Lo pactado no limita el derecho "
        "de EL REPARTIDOR de acudir a las autoridades administrativas competentes.",
    )

    clausula(doc, "DECIMOQUINTA.— DECLARACIÓN FINAL")
    parrafo(
        doc,
        "15.1. EL REPARTIDOR declara que ha leído íntegramente el presente documento, que ha tenido "
        "oportunidad de formular preguntas, que comprende su contenido y alcances, en especial la "
        "cláusula tercera sobre la naturaleza no laboral de la relación y la cláusula primera sobre "
        "el carácter experimental y temporal del piloto, y que lo suscribe de manera libre y "
        "voluntaria.",
    )
    parrafo(
        doc,
        "15.2. El presente documento, junto con la Ficha de Registro del Repartidor y las "
        "declaraciones juradas que la acompañan, constituye el acuerdo íntegro entre las partes. La "
        "nulidad de alguna cláusula no afecta la validez de las demás.",
    )

    doc.add_paragraph()
    parrafo(
        doc,
        "Suscrito en la ciudad de ____________________, a los ______ días del mes de "
        "____________________ de 20____, en dos (2) ejemplares de idéntico tenor, quedando uno en "
        "poder de cada parte.",
    )

    doc.add_paragraph()
    doc.add_paragraph()
    bloque_firmas(
        doc,
        ["_______________________________", "EL OPERADOR", "Nombre: _______________________",
         "DNI / RUC: ____________________"],
        ["_______________________________", "EL REPARTIDOR", "Nombre: _______________________",
         "DNI N.°: ______________________", "", "Huella digital:"],
    )

    ruta = SALIDA / "Terminos_y_Condiciones_Repartidor.docx"
    doc.save(ruta)
    return ruta


# --------------------------------------------------- documento 2: ficha

def ficha():
    doc = Document()
    preparar(doc)
    numerar_paginas(doc)

    titulo(doc, "FICHA DE REGISTRO DEL REPARTIDOR")
    p = titulo(doc, f"PLAN PILOTO {MARCA} — PAITA, PIURA", tamano=11)
    p.paragraph_format.space_after = Pt(14)

    parrafo(
        doc,
        "Esta ficha forma parte integrante de los Términos y Condiciones de Participación como "
        "Repartidor Independiente. Los datos consignados se tratan conforme a la Ley N.° 29733 y su "
        "Reglamento aprobado por Decreto Supremo N.° 016-2024-JUS.",
    )

    p = doc.add_paragraph("N.° de ficha: ____________          Fecha de registro: ______ / ______ / 20______")
    p.paragraph_format.space_after = Pt(14)

    clausula(doc, "1. DATOS PERSONALES")
    linea(doc, "Apellido paterno")
    linea(doc, "Apellido materno")
    linea(doc, "Nombres")
    opciones(doc, "Tipo de documento", ["DNI", "Carné de Extranjería"])
    linea(doc, "Número de documento", 30)
    linea(doc, "Fecha de nacimiento", 25)
    linea(doc, "Nacionalidad", 30)

    clausula(doc, "2. CONTACTO")
    linea(doc, "Teléfono móvil", 30)
    opciones(doc, "Ese número tiene", ["Yape", "Plin", "Ambos", "Ninguno"])
    linea(doc, "Correo electrónico")
    linea(doc, "Domicilio (calle y número)")
    linea(doc, "Referencia")
    linea(doc, "Distrito", 30)

    clausula(doc, "3. CONTACTO DE EMERGENCIA")
    parrafo(
        doc,
        "Se utiliza únicamente para avisar a un familiar en caso de accidente durante un encargo.",
    )
    linea(doc, "Nombre completo")
    linea(doc, "Parentesco", 30)
    linea(doc, "Teléfono", 30)

    clausula(doc, "4. LICENCIA DE CONDUCIR")
    linea(doc, "Número de licencia", 30)
    opciones(doc, "Categoría", ["B-I", "B-IIa", "B-IIb", "B-IIc", "Otra"])
    linea(doc, "Fecha de vencimiento", 25)
    parrafo(doc, "Marcar (   ) si el repartidor utiliza bicicleta y omitir esta sección.")

    clausula(doc, "5. VEHÍCULO")
    opciones(doc, "Tipo", ["Motocicleta", "Mototaxi", "Bicicleta", "Otro"])
    linea(doc, "Marca y modelo")
    linea(doc, "Placa de rodaje", 30)
    opciones(doc, "¿El vehículo es propio?", ["Sí", "No"])
    parrafo(
        doc,
        "Si el vehículo no es propio, debe adjuntarse copia del contrato de alquiler que indique "
        "expresamente que es para el servicio de reparto.",
    )
    linea(doc, "Nombre del propietario (si no es propio)")
    linea(doc, "Compañía aseguradora del SOAT")
    linea(doc, "Número de póliza del SOAT", 30)
    linea(doc, "SOAT vigente hasta", 25)
    linea(doc, "Certificado de inspección técnica N.° (si corresponde)", 25)
    linea(doc, "Inspección técnica vigente hasta", 25)

    clausula(doc, "6. REGISTRO MUNICIPAL (DECRETO SUPREMO N.° 006-2025-MTC)")
    parrafo(
        doc,
        "Registro Nacional de Proveedores y Conductores del Transporte de Envíos de Entrega Rápida, "
        "administrado por la Municipalidad Provincial de Paita.",
    )
    opciones(doc, "¿Se encuentra inscrito?", ["Sí", "En trámite", "No"])
    linea(doc, "Número de registro o constancia", 30)
    linea(doc, "Fecha de inscripción", 25)

    clausula(doc, "7. EQUIPO DE SEGURIDAD")
    parrafo(doc, "Marcar lo que el repartidor tiene y utiliza:")
    for item in [
        "Casco de seguridad homologado",
        "Chaleco reflectivo con número de registro visible",
        "Compartimento de carga fijado al chasis y rotulado con la placa",
        "Luces delanteras y traseras operativas",
        "Frenos en buen estado",
        "Claxon operativo",
        "Elementos reflectivos en el vehículo",
    ]:
        p = doc.add_paragraph(f"(   )   {item}")
        p.paragraph_format.left_indent = Cm(0.6)
        p.paragraph_format.space_after = Pt(4)

    clausula(doc, "8. SITUACIÓN TRIBUTARIA")
    opciones(doc, "¿Tiene RUC?", ["Sí", "No"])
    linea(doc, "Número de RUC", 30)
    parrafo(
        doc,
        "El repartidor es responsable de sus propias obligaciones tributarias, conforme al numeral "
        "6.5 de los Términos y Condiciones.",
    )

    doc.add_page_break()

    clausula(doc, "9. DECLARACIÓN JURADA")
    parrafo(
        doc,
        "Yo, ____________________________________________, identificado con documento N.° "
        "________________, declaro bajo juramento lo siguiente:",
    )
    declaraciones = [
        "Que toda la información consignada en esta ficha es verdadera, exacta y completa, y que "
        "las copias que adjunto corresponden a documentos auténticos y vigentes.",
        "Que cuento con licencia de conducir vigente y con el Seguro Obligatorio de Accidentes de "
        "Tránsito vigente del vehículo declarado, y me obligo a mantenerlos vigentes durante todo "
        "el piloto.",
        "Que me obligo a comunicar dentro de las veinticuatro (24) horas el vencimiento, suspensión "
        "o pérdida de cualquiera de dichos documentos, y a no conectarme a la plataforma mientras "
        "alguno no se encuentre vigente.",
        "Que no tengo impedimento legal para conducir ni para prestar el servicio declarado.",
        "Que presto el servicio de traslado de encargos de manera independiente, por cuenta y "
        "riesgo propios, sin subordinación, sin horario impuesto y sin exclusividad, fijando yo "
        "mismo el precio de cada servicio que ofrezco.",
        "Que comprendo que este es un plan piloto de un (1) mes, de carácter experimental, que no "
        "se me garantiza volumen de encargos ni ingresos, y que al concluir el plazo el acuerdo se "
        "extingue sin derecho a indemnización, renovación ni continuidad.",
        "Que conozco los encargos prohibidos, entre ellos dinero en efectivo, armas, drogas, "
        "sustancias peligrosas, animales vivos y bienes de procedencia ilícita, y me obligo a "
        "rechazarlos.",
        "Que me obligo a guardar reserva absoluta sobre los datos personales de los clientes y "
        "destinatarios a los que acceda, y a no usarlos para ningún fin ajeno al encargo.",
    ]
    for i, texto in enumerate(declaraciones, 1):
        p = doc.add_paragraph(f"{i}. {texto}")
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        p.paragraph_format.left_indent = Cm(0.6)
    parrafo(
        doc,
        "Declaro conocer que la falsedad de esta declaración me somete a las responsabilidades "
        "previstas en el artículo 411 del Código Penal y en el artículo 34 del Texto Único Ordenado "
        "de la Ley N.° 27444, además de la baja inmediata de la plataforma.",
    )

    clausula(doc, "10. CONSENTIMIENTO PARA EL TRATAMIENTO DE DATOS PERSONALES")
    parrafo(
        doc,
        "Habiendo sido informado de las finalidades detalladas en la cláusula octava de los "
        "Términos y Condiciones, y conforme a la Ley N.° 29733 y su Reglamento:",
    )
    opciones(
        doc,
        "Autorizo el tratamiento de mis datos personales para operar el servicio durante el piloto",
        ["Sí", "No"],
        sangria=0.6,
    )
    opciones(
        doc,
        "Autorizo el registro de mi ubicación geográfica mientras esté conectado y durante los "
        "encargos",
        ["Sí", "No"],
        sangria=0.6,
    )
    parrafo(
        doc,
        "Las dos autorizaciones anteriores son necesarias para participar en el piloto. Declaro "
        "entender que puedo interrumpir el registro de mi ubicación en cualquier momento "
        "desconectándome de la aplicación.",
    )
    opciones(
        doc,
        "Autorizo que se me contacte para futuras etapas del proyecto (opcional)",
        ["Sí", "No"],
        sangria=0.6,
    )
    parrafo(
        doc,
        "Negar esta última autorización no afecta mi participación. Puedo ejercer mis derechos de "
        "acceso, rectificación, cancelación y oposición, de forma gratuita, escribiendo a "
        "______________________________________.",
    )

    clausula(doc, "11. DOCUMENTOS ADJUNTOS")
    parrafo(doc, "Marcar los documentos que se reciben junto con esta ficha:")
    for item in [
        "Copia simple del DNI o Carné de Extranjería, ambas caras",
        "Copia simple de la licencia de conducir vigente, ambas caras",
        "Copia del Seguro Obligatorio de Accidentes de Tránsito vigente",
        "Copia de la tarjeta de propiedad del vehículo",
        "Copia del contrato de alquiler del vehículo, si no es propio",
        "Copia del certificado de inspección técnica vehicular, si corresponde",
        "Copia de la constancia de inscripción en el registro municipal",
        "Fotografía reciente del repartidor",
        "Fotografía del vehículo donde se aprecie la placa y el compartimento de carga",
    ]:
        p = doc.add_paragraph(f"(   )   {item}")
        p.paragraph_format.left_indent = Cm(0.6)
        p.paragraph_format.space_after = Pt(4)

    doc.add_paragraph()
    doc.add_paragraph()
    bloque_firmas(
        doc,
        ["_______________________________", "EL REPARTIDOR", "Nombre: _______________________",
         "DNI N.°: ______________________", "", "Huella digital (índice derecho):"],
        ["_______________________________", f"RECIBIDO POR {MARCA}",
         "Nombre: _______________________", "DNI N.°: ______________________", "",
         "Fecha: ______ / ______ / 20______"],
    )

    doc.add_page_break()
    clausula(doc, "USO INTERNO — NO LLENAR POR EL REPARTIDOR")
    linea(doc, "Documentos verificados por")
    linea(doc, "Fecha de verificación", 25)
    linea(doc, "Correo con el que se creó la cuenta en la aplicación")
    linea(doc, "Alerta: vencimiento del SOAT", 25)
    linea(doc, "Alerta: vencimiento de la licencia", 25)
    linea(doc, "Observaciones")
    linea(doc, "")

    ruta = SALIDA / "Ficha_Registro_Repartidor.docx"
    doc.save(ruta)
    return ruta


if __name__ == "__main__":
    for ruta in (terminos(), ficha()):
        print(f"generado: {ruta.name}")
