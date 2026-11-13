#!/usr/bin/env python3
"""
MANDADITOS SAC - Informe APF3 completo, en PDF.

Une docs/apf3/informe-apf3.md (resumen y secciones 14 a 19) con los anexos que ya
tienen su propia evidencia: backups y CI, prueba de 400 usuarios, registro de cambios
y la implantacion en Jira. Mismo formato y portada que el informe del APF2.

Requisitos: pip install markdown weasyprint pypdf matplotlib pillow
    python3 perf/generar_informe_apf3.py        (desde backend/)

Salida: docs/apf3/informe-apf3.pdf
"""
import os
import re
from datetime import date

from weasyprint import HTML

from generar_informe_completo import CSS, RAIZ, html_de

APF3 = os.path.join(RAIZ, "docs", "apf3")
IMG = os.path.join(APF3, "img")
SALIDA = os.path.join(APF3, "informe-apf3.pdf")

INTEGRANTES = [
    "Yovera Vilchez, Bryan Joel (U22247409)",
    "Rivera Saenz, Cristopher Spier (U22229737)",
    "Gutierrez Arrunategui, Gabriel Alexander (U22323214)",
    "Viera Lachira, Cesar David (U22241448)",
    "Paiva Pingo, Eduardo Martín (U22244129)",
]

# (archivo, letra, título): el primer "# " de cada archivo se reemplaza por "Anexo X. título".
ANEXOS = [
    ("informe-backups-y-ci.md", "A", "Backups, rollback e integración continua"),
    ("capacidad-400-usuarios.md", "B", "Prueba de 400 usuarios simultáneos"),
    ("registro-de-cambios.md", "C", "Registro de cambios (RFC) de producción"),
    ("jira-implantacion.md", "D", "Gestión de solicitudes, cambios e incidentes en Jira"),
]

CSS_EXTRA = """
@page { @bottom-left { content: "Mandaditos · Avance del Proyecto Final 3 (APF3)"; font: 8pt 'Noto Sans'; color: #777; } }
th code { background: transparent; color: #fff; }
.portada .curso { font-size: 10.5pt; color: #444; margin-top: 6px; }
.portada .equipo { margin-top: 2.2cm; font-size: 9.5pt; color: #333; line-height: 1.7; }
pre { font-size: 7.4pt; }
table { font-size: 8.2pt; }
img { max-width: 100%; border: 0.5px solid #ccc; margin: 4px 0; }
.anexo h1 { page-break-before: always; }
.nota { border: 1px solid #b07a1e; background: #fbf3e6; padding: 6px 10px; border-radius: 4px; font-size: 8.8pt; }
"""


def md_a_html(ruta, anexo=None):
    with open(ruta, encoding="utf-8") as f:
        md = f.read()
    if anexo:
        letra, titulo = anexo
        md = re.sub(r"^# .*$", f"# Anexo {letra}. {titulo}", md, count=1, flags=re.M)
    # Las imágenes del .md son relativas a docs/apf3 (así se ven en GitHub). limpiar_md()
    # borra los enlaces relativos, así que se pasan a HTML con ruta absoluta antes.
    md = re.sub(
        r"!\[([^\]]*)\]\(img/([^)]+)\)",
        lambda m: (f'\n<div class="figura"><img class="fig" src="file://{IMG}/{m.group(2)}">'
                   f'<p class="pie">{m.group(1)}</p></div>\n'),
        md,
    )
    html = html_de(md)
    # Los blockquotes que empiezan con negrita son avisos: se resaltan.
    html = html.replace("<blockquote>", '<blockquote class="nota">')
    return html


def main():
    hoy = date.today().strftime("%d/%m/%Y")
    portada = f"""
    <div class="portada" style="padding-top:3.2cm">
      <div class="proy">Universidad Tecnológica del Perú</div>
      <div class="curso">Curso Integrador II: Sistemas · Docente: Tavara Ramos, Anthony Paul</div>
      <div class="tit" style="margin-top:1.6cm">Mandaditos<br>Avance del Proyecto Final 3</div>
      <div class="sub">Unidad 3: Gestión del Servicio · Solicitudes, cambio, capacidad y despliegue final</div>
      <div class="equipo"><b>Integrantes</b><br>{'<br>'.join(INTEGRANTES)}</div>
      <div class="datos" style="margin-top:1.4cm">Fecha: {hoy}<br>Producción: https://api.mandaditos.codigma.pe</div>
    </div>"""

    indice = """
    <h1>Contenido</h1>
    <ol class="toc">
      <li><b>Resumen ejecutivo</b></li>
      <li><b>14. Levantamiento de observaciones del APF2</b>: método, matriz observación → acción → estado, comparativo y riesgos residuales.</li>
      <li><b>15. Retrospectiva del Sprint 6</b>: métricas, qué salió bien, dificultades, aprendizajes y mejoras.</li>
      <li><b>16. Gestión de solicitudes de servicio</b>: catálogo, tipos, flujo, herramienta, SLA y medición.</li>
      <li><b>17. Gestión del cambio</b>: tipos, riesgo, RFC, pipeline de integración continua y métricas.</li>
      <li><b>18. Gestión de capacidad</b>: línea base medida, proyección, plan, alertas y monitoreo.</li>
      <li><b>19. Despliegue de la versión final</b>: estrategia, runbook, rollback, ficha técnica y checklist.</li>
      <li>Conclusiones y referencias.</li>
      <li>Anexo A: backups, rollback e integración continua.</li>
      <li>Anexo B: prueba de 400 usuarios simultáneos.</li>
      <li>Anexo C: registro de cambios (RFC) de producción.</li>
      <li>Anexo D: gestión de solicitudes, cambios e incidentes en Jira.</li>
    </ol>
    <p>Cada cifra del informe se puede comprobar contra el repositorio, GitHub, Railway o la base de
    datos; lo que no se pudo medir se declara como tal.</p>
    """

    cuerpo = md_a_html(os.path.join(APF3, "informe-apf3.md"))
    anexos = "".join(
        f'<div class="anexo">{md_a_html(os.path.join(APF3, f), (l, t))}</div>' for f, l, t in ANEXOS
    )

    html = (f"<html><head><meta charset='utf-8'><style>{CSS}{CSS_EXTRA}</style></head><body>"
            f"{portada}{indice}{cuerpo}{anexos}</body></html>")
    doc = HTML(string=html, base_url=RAIZ).render()
    doc.metadata.title = "Mandaditos · Avance del Proyecto Final 3"
    doc.write_pdf(SALIDA)
    print(SALIDA, len(doc.pages), "páginas")


if __name__ == "__main__":
    main()
