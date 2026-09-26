#!/usr/bin/env python3
"""
Generador de PDF para el SLA de Mandaditos
"""
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import cm, mm
from reportlab.lib.colors import HexColor
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle,
    PageBreak, ListFlowable, ListItem
)
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_JUSTIFY
from reportlab.lib import colors
import os

# Colores
PRIMARY = HexColor('#F15A24')
SECONDARY = HexColor('#1A1853')
TERTIARY = HexColor('#F7941D')
GRAY = HexColor('#64748B')
LIGHT_GRAY = HexColor('#F8FAFC')
WHITE = HexColor('#FFFFFF')

# Estilos
styles = getSampleStyleSheet()

# Estilo para títulos
title_style = ParagraphStyle(
    'CustomTitle',
    parent=styles['Title'],
    fontSize=24,
    textColor=SECONDARY,
    spaceAfter=6,
    alignment=TA_CENTER,
    fontName='Helvetica-Bold'
)

subtitle_style = ParagraphStyle(
    'CustomSubtitle',
    parent=styles['Title'],
    fontSize=16,
    textColor=PRIMARY,
    spaceAfter=12,
    alignment=TA_CENTER,
    fontName='Helvetica-Bold'
)

# Estilo para encabezados de sección
heading_style = ParagraphStyle(
    'CustomHeading',
    parent=styles['Heading1'],
    fontSize=14,
    textColor=SECONDARY,
    spaceBefore=18,
    spaceAfter=10,
    fontName='Helvetica-Bold',
    borderWidth=1,
    borderColor=PRIMARY,
    borderPadding=5
)

# Estilo para subtítulos
subheading_style = ParagraphStyle(
    'CustomSubheading',
    parent=styles['Heading2'],
    fontSize=12,
    textColor=SECONDARY,
    spaceBefore=12,
    spaceAfter=8,
    fontName='Helvetica-Bold'
)

# Estilo para cuerpo de texto
body_style = ParagraphStyle(
    'CustomBody',
    parent=styles['Normal'],
    fontSize=10,
    textColor=colors.black,
    spaceAfter=8,
    alignment=TA_JUSTIFY,
    fontName='Helvetica',
    leading=14
)

# Estilo para texto legal
legal_style = ParagraphStyle(
    'CustomLegal',
    parent=styles['Normal'],
    fontSize=9,
    textColor=GRAY,
    spaceAfter=6,
    alignment=TA_JUSTIFY,
    fontName='Helvetica',
    leading=12
)

# Estilo para listas
list_style = ParagraphStyle(
    'CustomList',
    parent=styles['Normal'],
    fontSize=10,
    textColor=colors.black,
    spaceAfter=4,
    leftIndent=20,
    bulletIndent=10,
    fontName='Helvetica'
)

# Estilo para tablas
table_style = ParagraphStyle(
    'CustomTable',
    parent=styles['Normal'],
    fontSize=9,
    textColor=colors.black,
    fontName='Helvetica',
    leading=11
)

def create_header_footer(canvas, doc):
    """Crear encabezado y pie de página"""
    canvas.saveState()
    
    # Encabezado
    canvas.setFont('Helvetica-Bold', 10)
    canvas.setFillColor(SECONDARY)
    canvas.drawString(2*cm, A4[1] - 1.5*cm, "Mandaditos SAC")
    
    canvas.setFont('Helvetica', 8)
    canvas.setFillColor(GRAY)
    canvas.drawRightString(A4[0] - 2*cm, A4[1] - 1.5*cm, "SLA v1.0")
    
    # Línea separadora
    canvas.setStrokeColor(PRIMARY)
    canvas.setLineWidth(0.5)
    canvas.line(2*cm, A4[1] - 1.7*cm, A4[0] - 2*cm, A4[1] - 1.7*cm)
    
    # Pie de página
    canvas.setFont('Helvetica', 8)
    canvas.setFillColor(GRAY)
    canvas.drawCentredString(A4[0]/2, 1.5*cm, f"Página {doc.page}")
    
    # Línea superior del pie
    canvas.line(2*cm, 1.7*cm, A4[0] - 2*cm, 1.7*cm)
    
    canvas.restoreState()

def generate_sla_pdf():
    """Generar el PDF del SLA"""
    output_file = "/home/krz23/GitHub/Mandaditos-SAC/legal/SLA-Mandaditos.pdf"
    
    doc = SimpleDocTemplate(
        output_file,
        pagesize=A4,
        rightMargin=2*cm,
        leftMargin=2*cm,
        topMargin=2.5*cm,
        bottomMargin=2.5*cm
    )
    
    story = []
    
    # Portada
    story.append(Spacer(1, 2*cm))
    story.append(Paragraph("ACUERDO DE NIVEL DE SERVICIO", title_style))
    story.append(Spacer(1, 0.5*cm))
    story.append(Paragraph("(SLA - Service Level Agreement)", subtitle_style))
    story.append(Spacer(1, 1*cm))
    story.append(Paragraph("Plataforma de Delivery Mandaditos", ParagraphStyle(
        'PlatformName',
        parent=styles['Normal'],
        fontSize=14,
        textColor=GRAY,
        alignment=TA_CENTER,
        fontName='Helvetica'
    )))
    story.append(Paragraph("Módulo de Mandaditos (Envíos/Encargos)", ParagraphStyle(
        'ModuleName',
        parent=styles['Normal'],
        fontSize=12,
        textColor=GRAY,
        alignment=TA_CENTER,
        fontName='Helvetica'
    )))
    
    story.append(Spacer(1, 3*cm))
    
    # Información del documento
    info_data = [
        ['Proveedor:', 'Mandaditos SAC'],
        ['RUC:', '[COMPLETAR]'],
        ['Domicilio:', 'Paita, Piura, Perú'],
        ['Fecha de Vigencia:', '[COMPLETAR]'],
        ['Versión:', '1.0'],
        ['Base Legal:', 'Art. 1764 del Código Civil Peruano']
    ]
    
    info_table = Table(info_data, colWidths=[4*cm, 8*cm])
    info_table.setStyle(TableStyle([
        ('FONTNAME', (0, 0), (0, -1), 'Helvetica-Bold'),
        ('FONTNAME', (1, 0), (1, -1), 'Helvetica'),
        ('FONTSIZE', (0, 0), (-1, -1), 10),
        ('TEXTCOLOR', (0, 0), (0, -1), SECONDARY),
        ('TEXTCOLOR', (1, 0), (1, -1), colors.black),
        ('ALIGN', (0, 0), (0, -1), 'RIGHT'),
        ('ALIGN', (1, 0), (1, -1), 'LEFT'),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 8),
        ('TOPPADDING', (0, 0), (-1, -1), 8),
    ]))
    story.append(info_table)
    
    story.append(PageBreak())
    
    # Primera. Naturaleza y Objeto
    story.append(Paragraph("PRIMERA. NATURALEZA Y OBJETO", heading_style))
    story.append(Paragraph(
        "El presente Acuerdo de Nivel de Servicio (SLA) complementa el contrato de servicios de locación "
        "celebrado entre las partes, conforme al Artículo 1764 del Código Civil Peruano, y establece los "
        "niveles de calidad, disponibilidad y soporte comprometidos por el Proveedor para la plataforma "
        "tecnológica <b>Mandaditos</b>, dedicada a la intermediación digital para servicios de mensajería "
        "y entrega de encargos en la ciudad de Paita, Piura.",
        body_style
    ))
    
    story.append(Paragraph(
        "El servicio objeto de este SLA comprende:",
        body_style
    ))
    
    services = [
        "Aplicación móvil para clientes y repartidores (iOS/Android)",
        "Backend Express con API REST y WebSocket para tracking en tiempo real",
        "Base de datos Supabase Postgres",
        "Sistema de chat cifrado de extremo a extremo (E2EE)",
        "Panel de administración web"
    ]
    
    for service in services:
        story.append(Paragraph(f"• {service}", list_style))
    
    story.append(Spacer(1, 0.5*cm))
    story.append(Paragraph(
        "<b>Exclusiones:</b> Este SLA <b>no</b> cubre el módulo de Courier (comercios/restaurantes), "
        "integraciones de terceros (Culqi, Firebase, OSRM), ni el comportamiento de repartidores independientes.",
        legal_style
    ))
    
    # Segunda. Disponibilidad
    story.append(Paragraph("SEGUNDA. DISPONIBILIDAD DEL SERVICIO", heading_style))
    story.append(Paragraph(
        "El Proveedor garantiza una disponibilidad mensual mínima del <b>99.5%</b>, medida sobre el "
        "tiempo total del mes calendario.",
        body_style
    ))
    
    story.append(Paragraph(
        "<b>Fórmula de cálculo:</b>",
        body_style
    ))
    story.append(Paragraph(
        "Disponibilidad (%) = [(Tiempo Total - Tiempo de Indisponibilidad) / Tiempo Total] × 100",
        legal_style
    ))
    
    story.append(Paragraph(
        "<b>Ventana de mantenimiento programado:</b> Máximo 4 horas mensuales, programadas entre "
        "02:00 y 06:00 horas (hora local, UTC-5), con notificación mínima de 48 horas de anticipación "
        "por correo electrónico y notificación in-app.",
        body_style
    ))
    
    story.append(Paragraph(
        "<b>Exclusiones del cálculo:</b> No computan como indisponibilidad:",
        body_style
    ))
    
    exclusions = [
        "Mantenimiento programado dentro de la ventana acordada",
        "Eventos de fuerza mayor (Art. 1315 del Código Civil)",
        "Fallos de proveedores externos (Supabase, Expo, Culqi, hosting)",
        "Ataques cibernéticos que requieran respuesta inmediata",
        "Actualizaciones de la aplicación móvil en tiendas de aplicaciones"
    ]
    
    for exclusion in exclusions:
        story.append(Paragraph(f"• {exclusion}", list_style))
    
    # Tercera. Niveles de Soporte
    story.append(Paragraph("TERCERA. NIVELES DE SOPORTE Y CLASIFICACIÓN DE INCIDENCIAS", heading_style))
    story.append(Paragraph(
        "Las incidencias se clasifican según su severidad:",
        body_style
    ))
    
    support_data = [
        ['Prioridad', 'Descripción', 'Primer Contacto', 'Diagnóstico', 'Resolución'],
        ['P1 - Crítica', 'Servicio caído, datos en riesgo', '≤ 30 min (24/7)', '≤ 2 horas', '≤ 8 horas'],
        ['P2 - Alto', 'Funcionalidad principal degradada', '≤ 2 horas (laboral)', '≤ 4 horas', '≤ 24 horas'],
        ['P3 - Medio', 'Funcionalidad secundaria afectada', '≤ 8 horas (laboral)', '≤ 24 horas', '≤ 72 horas'],
        ['P4 - Bajo', 'Cosmético, mejora no urgente', '≤ 24 horas (laboral)', '≤ 48 horas', 'Siguiente release']
    ]
    
    support_table = Table(support_data, colWidths=[2.5*cm, 3.5*cm, 3*cm, 2.5*cm, 2.5*cm])
    support_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), SECONDARY),
        ('TEXTCOLOR', (0, 0), (-1, 0), WHITE),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTNAME', (0, 1), (-1, -1), 'Helvetica'),
        ('FONTSIZE', (0, 0), (-1, -1), 8),
        ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.grey),
        ('BACKGROUND', (0, 1), (-1, 1), HexColor('#FFF5F0')),
        ('BACKGROUND', (0, 2), (-1, 2), WHITE),
        ('BACKGROUND', (0, 3), (-1, 3), HexColor('#FFF5F0')),
        ('BACKGROUND', (0, 4), (-1, 4), WHITE),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
        ('TOPPADDING', (0, 0), (-1, -1), 6),
    ]))
    story.append(support_table)
    
    story.append(Spacer(1, 0.5*cm))
    story.append(Paragraph("<b>Criterios de clasificación:</b>", body_style))
    
    criteria = [
        "<b>P1 - Crítica:</b> API no responde, fuga de datos, autenticación rota, base de datos inaccesible",
        "<b>P2 - Alto:</b> No se pueden crear pedidos, pagos fallan, chat E2EE no funciona, WebSocket caído",
        "<b>P3 - Medio:</b> Notificaciones push no llegan, historial no carga, GPS con errores",
        "<b>P4 - Bajo:</b> Error de UI, texto mal, función experimental rota"
    ]
    
    for criterion in criteria:
        story.append(Paragraph(f"• {criterion}", list_style))
    
    # Cuarta. Horario de Atención
    story.append(Paragraph("CUARTA. HORARIO DE ATENCIÓN Y CANALES DE SOPORTE", heading_style))
    story.append(Paragraph(
        "El soporte se brinda en los siguientes horarios y canales:",
        body_style
    ))
    
    channels_data = [
        ['Canal', 'Disponibilidad', 'Uso'],
        ['Correo electrónico', '24/7', 'Reportes de bug, incidencias no urgentes'],
        ['WhatsApp/Telegram', 'Horario laboral (9:00-18:00)', 'Soporte a repartidores y clientes'],
        ['Dashboard administrativo', '24/7', 'Monitoreo, cancelación de pedidos']
    ]
    
    channels_table = Table(channels_data, colWidths=[4*cm, 4*cm, 6*cm])
    channels_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), SECONDARY),
        ('TEXTCOLOR', (0, 0), (-1, 0), WHITE),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTNAME', (0, 1), (-1, -1), 'Helvetica'),
        ('FONTSIZE', (0, 0), (-1, -1), 9),
        ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.grey),
        ('BACKGROUND', (0, 1), (-1, 1), HexColor('#FFF5F0')),
        ('BACKGROUND', (0, 2), (-1, 2), WHITE),
        ('BACKGROUND', (0, 3), (-1, 3), HexColor('#FFF5F0')),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
        ('TOPPADDING', (0, 0), (-1, -1), 6),
    ]))
    story.append(channels_table)
    
    story.append(PageBreak())
    
    # Quinta. Métricas de Rendimiento
    story.append(Paragraph("QUINTA. MÉTRICAS DE RENDIMIENTO", heading_style))
    
    story.append(Paragraph("5.1 Tiempos de respuesta API:", subheading_style))
    
    api_data = [
        ['Endpoint', 'Objetivo (p95)', 'Límite (p99)'],
        ['POST /auth/login', '≤ 800ms', '≤ 1,500ms'],
        ['POST /auth/register', '≤ 1,000ms', '≤ 2,000ms'],
        ['GET /orders', '≤ 500ms', '≤ 1,000ms'],
        ['POST /orders', '≤ 600ms', '≤ 1,200ms'],
        ['PUT /orders/:id/status', '≤ 400ms', '≤ 800ms'],
        ['POST /orders/:id/bids', '≤ 500ms', '≤ 1,000ms'],
        ['GET /gps/drivers', '≤ 300ms', '≤ 600ms']
    ]
    
    api_table = Table(api_data, colWidths=[5*cm, 4*cm, 4*cm])
    api_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), SECONDARY),
        ('TEXTCOLOR', (0, 0), (-1, 0), WHITE),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTNAME', (0, 1), (-1, -1), 'Helvetica'),
        ('FONTSIZE', (0, 0), (-1, -1), 9),
        ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.grey),
        ('BACKGROUND', (0, 1), (-1, 1), HexColor('#FFF5F0')),
        ('BACKGROUND', (0, 2), (-1, 2), WHITE),
        ('BACKGROUND', (0, 3), (-1, 3), HexColor('#FFF5F0')),
        ('BACKGROUND', (0, 4), (-1, 4), WHITE),
        ('BACKGROUND', (0, 5), (-1, 5), HexColor('#FFF5F0')),
        ('BACKGROUND', (0, 6), (-1, 6), WHITE),
        ('BACKGROUND', (0, 7), (-1, 7), HexColor('#FFF5F0')),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
        ('TOPPADDING', (0, 0), (-1, -1), 6),
    ]))
    story.append(api_table)
    
    story.append(Spacer(1, 0.5*cm))
    story.append(Paragraph("5.2 WebSocket:", subheading_style))
    
    websocket_items = [
        "Latencia de mensajería: ≤ 200ms (local), ≤ 500ms (regional)",
        "Reconexión automática: backoff exponencial 1s a 10s, intentos infinitos",
        "Heartbeat: cada 25 segundos, timeout 10 segundos"
    ]
    
    for item in websocket_items:
        story.append(Paragraph(f"• {item}", list_style))
    
    story.append(Spacer(1, 0.5*cm))
    story.append(Paragraph("5.3 Base de datos:", subheading_style))
    
    db_items = [
        "Conexiones simultáneas: pool de 20 conexiones (Supabase session pooler)",
        "Queries lentas: ≤ 5% de queries superiores a 500ms",
        "Espacio en disco: alerta al 80%, escalación al 90%"
    ]
    
    for item in db_items:
        story.append(Paragraph(f"• {item}", list_style))
    
    # Sexta. Penalidades
    story.append(Paragraph("SEXTA. PENALIDADES POR INCUMPLIMIENTO", heading_style))
    story.append(Paragraph(
        "Conforme al Artículo 1341 del Código Civil Peruano, las penalidades por incumplimiento "
        "de los niveles de servicio comprometidos serán las siguientes:",
        body_style
    ))
    
    penalties_data = [
        ['Nivel de Disponibilidad', 'Crédito Mensual', 'Tope Máximo'],
        ['99.0% - 99.4%', '5% del cargo mensual', '15% del cargo mensual'],
        ['95.0% - 98.9%', '10% del cargo mensual', '25% del cargo mensual'],
        ['90.0% - 94.9%', '20% del cargo mensual', '40% del cargo mensual'],
        ['Menos de 90.0%', '30% del cargo mensual', '50% del cargo mensual']
    ]
    
    penalties_table = Table(penalties_data, colWidths=[4*cm, 4*cm, 4*cm])
    penalties_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), SECONDARY),
        ('TEXTCOLOR', (0, 0), (-1, 0), WHITE),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTNAME', (0, 1), (-1, -1), 'Helvetica'),
        ('FONTSIZE', (0, 0), (-1, -1), 9),
        ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.grey),
        ('BACKGROUND', (0, 1), (-1, 1), HexColor('#FFF5F0')),
        ('BACKGROUND', (0, 2), (-1, 2), WHITE),
        ('BACKGROUND', (0, 3), (-1, 3), HexColor('#FFF5F0')),
        ('BACKGROUND', (0, 4), (-1, 4), WHITE),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
        ('TOPPADDING', (0, 0), (-1, -1), 6),
    ]))
    story.append(penalties_table)
    
    story.append(Spacer(1, 0.5*cm))
    story.append(Paragraph(
        "Estas penalidades constituyen cláusula penal conforme al Artículo 1341 del Código Civil. "
        "El juez podrá reducirla si fuere manifiestamente excesiva (Artículo 1346 del Código Civil).",
        legal_style
    ))
    
    story.append(Paragraph(
        "<b>Mecanismo de reclamación:</b> El Cliente deberá presentar su reclamo por escrito dentro "
        "de los 5 días hábiles siguientes a la finalización del mes en que se produjo el incumplimiento, "
        "adjuntando evidencia del tiempo de indisponibilidad.",
        body_style
    ))
    
    story.append(PageBreak())
    
    # Séptima. Exclusiones
    story.append(Paragraph("SÉPTIMA. EXCLUSIONES", heading_style))
    story.append(Paragraph(
        "No se computan como indisponibilidad, conforme al Artículo 1315 del Código Civil Peruano:",
        body_style
    ))
    
    exclusions = [
        "Eventos de fuerza mayor o caso fortuito (desastres naturales, cortes de energía generalizados)",
        "Ataques cibernéticos de gran escala (DDoS) que requieran respuesta inmediata",
        "Fallos de proveedores externos (Supabase, Firebase, Culqi, hosting, CDN)",
        "Cambios regulatorios que requieran modificación del servicio",
        "Mantenimiento programado dentro de la ventana acordada",
        "Uso indebido por parte del Cliente o usuarios finales",
        "Comportamiento de repartidores independientes (son terceros ajenos al Proveedor)"
    ]
    
    for exclusion in exclusions:
        story.append(Paragraph(f"• {exclusion}", list_style))
    
    # Octava. Seguridad
    story.append(Paragraph("OCTAVA. SEGURIDAD Y PROTECCIÓN DE DATOS", heading_style))
    
    story.append(Paragraph("8.1 Autenticación y Autorización:", subheading_style))
    
    auth_items = [
        "JWT con HS256, issuer y audience explícitos",
        "Tokens de refresh rotativos (30 días de vida)",
        "Rate limiting: login 10/15 min por IP, registro 5/hora, escrituras 120/min"
    ]
    
    for item in auth_items:
        story.append(Paragraph(f"• {item}", list_style))
    
    story.append(Spacer(1, 0.3*cm))
    story.append(Paragraph("8.2 Datos Personales:", subheading_style))
    
    data_items = [
        "Registro en RNPD conforme a Ley 29733 y D.S. 016-2024-JUS",
        "Política de privacidad publicada en la app y tiendas de aplicaciones",
        "Derechos ARCO: acceso, rectificación, cancelación y oposición",
        "GPS histórico: purga a los 30 días",
        "Chat E2EE: mensajes se purgan a las 24 horas del cierre del mandado"
    ]
    
    for item in data_items:
        story.append(Paragraph(f"• {item}", list_style))
    
    story.append(Spacer(1, 0.3*cm))
    story.append(Paragraph("8.3 Cifrado:", subheading_style))
    
    encryption_items = [
        "Tránsito: TLS 1.2+ (HTTPS/WSS)",
        "Chat E2EE: X25519 + HKDF-SHA256 + XChaCha20-Poly1305",
        "Contraseñas: bcrypt con salt"
    ]
    
    for item in encryption_items:
        story.append(Paragraph(f"• {item}", list_style))
    
    # Novena. Backups
    story.append(Paragraph("NOVENA. BACKUPS Y RECUPERACIÓN", heading_style))
    
    backups_data = [
        ['Tipo', 'Frecuencia', 'Retención', 'Almacenamiento'],
        ['Backup automático Supabase', 'Diario', '7 días', 'Supabase (incluido)'],
        ['Backup manual', 'Antes de migraciones', 'Indefinido', 'Externo (S3/local)'],
        ['Snapshot de esquema', 'Cada migración', 'Indefinido', 'Repositorio Git']
    ]
    
    backups_table = Table(backups_data, colWidths=[4*cm, 3*cm, 3*cm, 4*cm])
    backups_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), SECONDARY),
        ('TEXTCOLOR', (0, 0), (-1, 0), WHITE),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTNAME', (0, 1), (-1, -1), 'Helvetica'),
        ('FONTSIZE', (0, 0), (-1, -1), 9),
        ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.grey),
        ('BACKGROUND', (0, 1), (-1, 1), HexColor('#FFF5F0')),
        ('BACKGROUND', (0, 2), (-1, 2), WHITE),
        ('BACKGROUND', (0, 3), (-1, 3), HexColor('#FFF5F0')),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
        ('TOPPADDING', (0, 0), (-1, -1), 6),
    ]))
    story.append(backups_table)
    
    story.append(Spacer(1, 0.5*cm))
    story.append(Paragraph("<b>RPO y RTO:</b>", body_style))
    
    rpo_items = [
        "Fallo de BD: RPO ≤ 24h, RTO ≤ 4 horas",
        "Fallo de servidor backend: RPO 0 (sin estado local), RTO ≤ 1 hora",
        "Fallo de Supabase: RPO ≤ 24h, RTO ≤ 4 horas"
    ]
    
    for item in rpo_items:
        story.append(Paragraph(f"• {item}", list_style))
    
    story.append(PageBreak())
    
    # Décima. Reportes
    story.append(Paragraph("DÉCIMA. REPORTES Y SEGUIMIENTO", heading_style))
    story.append(Paragraph(
        "El Proveedor entregará al Cliente un reporte mensual de cumplimiento que incluirá:",
        body_style
    ))
    
    reports = [
        "Porcentaje de disponibilidad real vs. comprometido",
        "Número de incidentes por prioridad y tiempos de resolución",
        "Métricas de rendimiento (latencia API, errores HTTP)",
        "Recomendaciones de mejora"
    ]
    
    for report in reports:
        story.append(Paragraph(f"• {report}", list_style))
    
    story.append(Paragraph(
        "Los reportes se entregarán por correo electrónico dentro de los primeros 5 días hábiles de cada mes.",
        body_style
    ))
    
    # Décima Primera. Revisión
    story.append(Paragraph("DÉCIMA PRIMERA. REVISIÓN Y ACTUALIZACIÓN", heading_style))
    story.append(Paragraph(
        "Las métricas y condiciones de este SLA se revisarán cada <b>6 meses</b> y podrán ajustarse "
        "por acuerdo escrito entre las partes. Cualquier modificación será notificada con un mínimo "
        "de 14 días de anticipación.",
        body_style
    ))
    
    # Décima Segunda. Vigencia
    story.append(Paragraph("DÉCIMA SEGUNDA. VIGENCIA", heading_style))
    story.append(Paragraph(
        "El presente Acuerdo entrará en vigencia a partir de la fecha de su firma y tendrá una "
        "duración de <b>12 meses</b>, renovable automáticamente por períodos iguales salvo "
        "notificación en contrario con 30 días de anticipación.",
        body_style
    ))
    
    # Décima Tercera. Ley Aplicable
    story.append(Paragraph("DÉCIMA TERCERA. LEY APLICABLE Y JURISDICCIÓN", heading_style))
    story.append(Paragraph(
        "El presente Acuerdo se rige por la legislación peruana. Para todo lo no previsto, se "
        "aplicarán las disposiciones del Código Civil Peruano. Cualquier controversia será sometida "
        "a la jurisdicción de los jueces competentes de <b>Paita, Piura, Perú</b>.",
        body_style
    ))
    
    # Firmas
    story.append(Spacer(1, 3*cm))
    story.append(Paragraph("FIRMADO EN PAITA, PIURA, EL [FECHA]", ParagraphStyle(
        'SignatureTitle',
        parent=styles['Normal'],
        fontSize=12,
        textColor=SECONDARY,
        alignment=TA_CENTER,
        fontName='Helvetica-Bold'
    )))
    
    story.append(Spacer(1, 3*cm))
    
    # Tabla de firmas
    signature_data = [
        ['EL PROVEEDOR', 'EL CLIENTE'],
        ['Mandaditos SAC', 'Nombre: [COMPLETAR]'],
        ['RUC: [COMPLETAR]', 'DNI/RUC: [COMPLETAR]'],
        ['Nombre: [COMPLETAR]', 'Domicilio: [COMPLETAR]'],
        ['DNI: [COMPLETAR]', ''],
        ['', ''],
        ['___________________________', '___________________________']
    ]
    
    signature_table = Table(signature_data, colWidths=[7*cm, 7*cm])
    signature_table.setStyle(TableStyle([
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTNAME', (0, 1), (-1, -1), 'Helvetica'),
        ('FONTSIZE', (0, 0), (-1, -1), 10),
        ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
        ('TOPPADDING', (0, 0), (-1, -1), 6),
    ]))
    story.append(signature_table)
    
    # Anexos
    story.append(PageBreak())
    
    story.append(Paragraph("ANEXO A - STACK TÉCNICO", heading_style))
    
    stack_data = [
        ['Capa', 'Tecnología', 'Versión'],
        ['Frontend móvil', 'React Native + Expo', 'SDK 56'],
        ['Backend', 'Express + TypeScript', '5.x'],
        ['Base de datos', 'Supabase Postgres', '--'],
        ['Real-time', 'Socket.IO', '--'],
        ['Chat E2EE', '@noble (X25519, XChaCha20)', '--'],
        ['Mapas', 'MapLibre GL + OpenFreeMap', '--'],
        ['Autenticación', 'JWT (HS256) + bcrypt', '--'],
        ['Push notifications', 'Firebase Cloud Messaging', '--']
    ]
    
    stack_table = Table(stack_data, colWidths=[4*cm, 6*cm, 3*cm])
    stack_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), SECONDARY),
        ('TEXTCOLOR', (0, 0), (-1, 0), WHITE),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTNAME', (0, 1), (-1, -1), 'Helvetica'),
        ('FONTSIZE', (0, 0), (-1, -1), 9),
        ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.grey),
        ('BACKGROUND', (0, 1), (-1, 1), HexColor('#FFF5F0')),
        ('BACKGROUND', (0, 2), (-1, 2), WHITE),
        ('BACKGROUND', (0, 3), (-1, 3), HexColor('#FFF5F0')),
        ('BACKGROUND', (0, 4), (-1, 4), WHITE),
        ('BACKGROUND', (0, 5), (-1, 5), HexColor('#FFF5F0')),
        ('BACKGROUND', (0, 6), (-1, 6), WHITE),
        ('BACKGROUND', (0, 7), (-1, 7), HexColor('#FFF5F0')),
        ('BACKGROUND', (0, 8), (-1, 8), WHITE),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
        ('TOPPADDING', (0, 0), (-1, -1), 6),
    ]))
    story.append(stack_table)
    
    story.append(PageBreak())
    
    story.append(Paragraph("ANEXO B - ENDPOINTS INCLUIDOS", heading_style))
    
    story.append(Paragraph("<b>Autenticación:</b>", subheading_style))
    story.append(Paragraph(
        "POST /auth/login, POST /auth/register, GET /auth/me, PUT /auth/me, "
        "POST /auth/forgot-password, POST /auth/reset-password, POST /auth/refresh",
        body_style
    ))
    
    story.append(Paragraph("<b>Pedidos:</b>", subheading_style))
    story.append(Paragraph(
        "GET /orders, GET /orders/available, GET /orders/:id, POST /orders, "
        "PUT /orders/:id/delivery-status, PUT /orders/:id/status, PUT /orders/:id/fee, "
        "GET /orders/:id/nearby-drivers, GET /orders/:id/fee-suggestion, "
        "POST /orders/:id/bids, DELETE /orders/:id/bids/mine, GET /bids/mine, "
        "GET /orders/:id/bids, POST /orders/:id/bids/:bidId/accept, "
        "POST /orders/:id/release, GET /orders/custody, POST /orders/:id/review, "
        "POST /orders/:id/contact",
        body_style
    ))
    
    story.append(Paragraph("<b>GPS:</b>", subheading_style))
    story.append(Paragraph(
        "POST /gps/online, GET /gps/me, GET /gps/drivers, GET /gps/track/:driverId",
        body_style
    ))
    
    story.append(Paragraph("<b>WebSocket:</b>", subheading_style))
    story.append(Paragraph(
        "driver:gps, client:subscribe, driver:status, driver:location, order:status, "
        "order:fee, order:new, order:taken, bid:new, bid:gone, bid:accepted, bid:rejected, "
        "chat:send, chat:message, chat:read, chat:presence",
        body_style
    ))
    
    story.append(PageBreak())
    
    story.append(Paragraph("ANEXO C - SLA DE SUPABASE (REFERENCIA)", heading_style))
    
    story.append(Paragraph(
        "Supabase plan Pro ofrece:",
        body_style
    ))
    
    supabase_items = [
        "99.9% de uptime garantizado",
        "Backup automático diario con 7 días de retención",
        "Point-in-time recovery (PITR) en plan Team/Enterprise",
        "Soporte por correo electrónico con respuesta en 24h (Pro) o 1h (Enterprise)"
    ]
    
    for item in supabase_items:
        story.append(Paragraph(f"• {item}", list_style))
    
    story.append(Paragraph(
        "Para Mandaditos, el plan <b>Pro</b> es suficiente. Si el volumen crece, se recomienda "
        "migrar a Team para PITR.",
        body_style
    ))
    
    # Pie de página final
    story.append(Spacer(1, 2*cm))
    story.append(Paragraph("Documento generado el [FECHA]", ParagraphStyle(
        'FooterText',
        parent=styles['Normal'],
        fontSize=8,
        textColor=GRAY,
        alignment=TA_CENTER,
        fontName='Helvetica'
    )))
    story.append(Paragraph("Mandaditos SAC - Paita, Piura, Perú", ParagraphStyle(
        'FooterCompany',
        parent=styles['Normal'],
        fontSize=8,
        textColor=GRAY,
        alignment=TA_CENTER,
        fontName='Helvetica'
    )))
    
    # Construir el PDF
    doc.build(story, onFirstPage=create_header_footer, onLaterPages=create_header_footer)
    
    print(f"PDF generado exitosamente: {output_file}")
    return output_file

if __name__ == "__main__":
    generate_sla_pdf()
