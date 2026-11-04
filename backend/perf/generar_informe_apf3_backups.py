#!/usr/bin/env python3
"""
MANDADITOS SAC - Informe APF3: backups, rollback e integración continua, en PDF.

Toma docs/apf3/informe-backups-y-ci.md y le pone la portada y el formato del
informe del APF2 (mismo CSS).

Requisitos: pip install markdown weasyprint pypdf matplotlib pillow
    python3 perf/generar_informe_apf3_backups.py        (desde backend/)

Salida: docs/apf3/informe-backups-y-ci.pdf
"""
import os
import re
from datetime import date

from weasyprint import HTML

from generar_informe_completo import CSS, RAIZ, html_de

ENTRADA = os.path.join(RAIZ, "docs", "apf3", "informe-backups-y-ci.md")
SALIDA = os.path.join(RAIZ, "docs", "apf3", "informe-backups-y-ci.pdf")

INTEGRANTES = [
    "Yovera Vilchez, Bryan Joel (U22247409)",
    "Rivera Saenz, Cristopher Spier (U22229737)",
    "Gutierrez Arrunategui, Gabriel Alexander (U22323214)",
    "Viera Lachira, Cesar David (U22241448)",
    "Paiva Pingo, Eduardo Martín (U22244129)",
]

CSS_EXTRA = """
@page { @bottom-left { content: "Mandaditos · APF3 · Backups, rollback e integración continua"; font: 8pt 'Noto Sans'; color: #777; } }
th code { background: transparent; color: #fff; }
.portada .curso { font-size: 10.5pt; color: #444; margin-top: 6px; }
.portada .equipo { margin-top: 2.2cm; font-size: 9.5pt; color: #333; line-height: 1.7; }
pre { font-size: 7.4pt; }
img { max-width: 100%; border: 0.5px solid #ccc; margin: 4px 0; }
p > img { display: block; }
table { font-size: 8.4pt; }
"""


def main():
    hoy = date.today().strftime("%d/%m/%Y")
    portada = f"""
    <div class="portada" style="padding-top:3.2cm">
      <div class="proy">Universidad Tecnológica del Perú</div>
      <div class="curso">Curso Integrador II: Sistemas · Docente: Tavara Ramos, Anthony Paul</div>
      <div class="tit" style="margin-top:1.6cm">Mandaditos<br>Backups, rollback e integración continua</div>
      <div class="sub">Avance del Proyecto Final 3 · Unidad 3: Gestión del Servicio</div>
      <div class="equipo"><b>Integrantes</b><br>{'<br>'.join(INTEGRANTES)}</div>
      <div class="datos" style="margin-top:1.4cm">Fecha: {hoy}<br>Producción: https://api.mandaditos.codigma.pe</div>
    </div>"""
    with open(ENTRADA, encoding="utf-8") as f:
        md = f.read()
    # Las imágenes del .md son relativas a docs/apf3 (así se ven en GitHub). limpiar_md() borra los
    # enlaces relativos, así que se pasan a HTML con ruta absoluta antes de que lo toque.
    carpeta = os.path.join(RAIZ, "docs", "apf3", "img")
    md = re.sub(
        r"!\[([^\]]*)\]\(img/([^)]+)\)",
        lambda m: (f'\n<div class="figura"><img class="fig" src="file://{carpeta}/{m.group(2)}">'
                   f'<p class="pie">{m.group(1)}</p></div>\n'),
        md,
    )
    cuerpo = html_de(md)
    html = (f"<html><head><meta charset='utf-8'><style>{CSS}{CSS_EXTRA}</style></head>"
            f"<body>{portada}{cuerpo}</body></html>")
    doc = HTML(string=html, base_url=RAIZ).render()
    doc.metadata.title = "Mandaditos · APF3 · Backups, rollback e integración continua"
    doc.write_pdf(SALIDA)
    print(SALIDA, len(doc.pages), "páginas")


if __name__ == "__main__":
    main()
