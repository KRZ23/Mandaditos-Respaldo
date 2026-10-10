#!/usr/bin/env python3
"""
MANDADITOS SAC - Informe APF2 (Unidad 2: Back-End y Despliegue), en PDF.

Sigue los seis contenidos de la consigna con los documentos de docs/apf2/, los
diagramas ER generados desde la base, las gráficas de k6 y, como anexos, los
casos funcionales, la evidencia del CRUD y el inventario de endpoints.

Requisitos: pip install markdown weasyprint pypdf matplotlib
    python3 perf/generar_informe_apf2.py        (desde backend/)

Salida: docs/informe-apf2.pdf
"""
import os
from datetime import date

from weasyprint import HTML

from generar_informe_completo import CSS, GRAF, RAIZ, fig, graficas_produccion, html_de

APF2 = os.path.join(RAIZ, "docs", "apf2")
SALIDA = os.path.join(RAIZ, "docs", "informe-apf2.pdf")

INTEGRANTES = [
    "Yovera Vilchez, Bryan Joel (U22247409)",
    "Rivera Saenz, Cristopher Spier (U22229737)",
    "Gutierrez Arrunategui, Gabriel Alexander (U22323214)",
    "Viera Lachira, Cesar David (U22241448)",
    "Paiva Pingo, Eduardo Martín (U22244129)",
]

CSS_EXTRA = """
@page { @bottom-left { content: "Mandaditos · Avance del Proyecto Final 2 (APF2)"; font: 8pt 'Noto Sans'; color: #777; } }
th code { background: transparent; color: #fff; }
.erpag { page-break-before: always; page-break-after: always; text-align: center; }
img.er-alto { max-height: 23.5cm; max-width: 100%; }
.portada .curso { font-size: 10.5pt; color: #444; margin-top: 6px; }
.portada .equipo { margin-top: 2.2cm; font-size: 9.5pt; color: #333; line-height: 1.7; }
.anexo table { font-size: 7.2pt; }
.anexo pre { font-size: 6.8pt; }
img.er { width: 100%; margin: 6px 0 2px; border: 0.5px solid #ddd; }
.figura { page-break-inside: avoid; break-inside: avoid; }
.aviso { border: 1px solid #b07a1e; background: #fbf3e6; padding: 6px 10px; border-radius: 4px; font-size: 8.8pt; }
"""


def md(nombre):
    with open(os.path.join(APF2, nombre), encoding="utf-8") as f:
        return html_de(f.read())


def er(n, pie):
    """Cada ER en su página. Los muy anchos se giran 90° para usar el alto de la hoja."""
    from PIL import Image

    ruta = os.path.join(APF2, "er", f"er_{n}.png")
    im = Image.open(ruta)
    if im.width / im.height > 1.6:
        girada = os.path.join(GRAF, f"er_{n}_girado.png")
        im.rotate(90, expand=True).save(girada)
        ruta, pie = girada, pie + " Girado 90° para que se lea completo."
    return f'<div class="erpag"><img class="er-alto" src="file://{ruta}"><p class="pie">{pie}</p></div>'


def main():
    graficas_produccion()
    hoy = date.today().strftime("%d/%m/%Y")

    portada = f"""
    <div class="portada" style="padding-top:3.2cm">
      <div class="proy">Universidad Tecnológica del Perú</div>
      <div class="curso">Curso Integrador II: Sistemas · Docente: Tavara Ramos, Anthony Paul</div>
      <div class="tit" style="margin-top:1.6cm">Mandaditos<br>Avance del Proyecto Final 2</div>
      <div class="sub">Unidad 2: Back-End y Despliegue · Sistema en producción v1</div>
      <div class="equipo"><b>Integrantes</b><br>{'<br>'.join(INTEGRANTES)}</div>
      <div class="datos" style="margin-top:1.4cm">Fecha: {hoy}<br>Producción: https://api.mandaditos.codigma.pe</div>
    </div>"""

    indice = """
    <h1>Contenido</h1>
    <ol class="toc">
      <li><b>Levantamiento de observaciones del APF1</b>: tabla observación → acción → estado y comparativo antes/después.</li>
      <li><b>Integración con base de datos</b>: modelo ER generado desde la base, scripts SQL, conexión del back-end y CRUD con evidencia.</li>
      <li><b>Controles de seguridad</b>: autenticación y autorización, matriz de roles, controles preventivos, detectivos y correctivos, riesgos.</li>
      <li><b>Retrospectiva del Sprint 4</b>.</li>
      <li><b>Validación del servicio</b>: 44 casos funcionales, 9 pruebas no funcionales y registro de defectos.</li>
      <li><b>Despliegue a producción v1</b>: ficha técnica, estrategia, herramientas, plan de rollback y evidencia.</li>
      <li>Anexo A: casos de prueba funcionales (resultado de la ejecución).</li>
      <li>Anexo B: evidencia del CRUD (petición, respuesta y fila en la base).</li>
      <li>Anexo C: inventario de endpoints y su control de acceso.</li>
    </ol>
    <p>El detalle técnico de despliegue, seguridad y rendimiento, con todas las gráficas de k6, está en el
    documento complementario <code>docs/informe-despliegue-seguridad-rendimiento.pdf</code>.</p>
    """

    c1 = md("1-observaciones-apf1.md").replace("<blockquote>", '<blockquote class="aviso">', 1)
    c2 = md("2-base-de-datos.md")
    c2 = c2.replace("<h2>2.3", (
        er("1_mandados", "Figura 1. ER del dominio Mandados (generado desde el catálogo de Postgres).")
        + er("2_courier", "Figura 2. ER del dominio Courier.")
        + er("3_administracion", "Figura 3. ER de administración, cumplimiento y auditoría.")
        + er("4_data_warehouse", "Figura 4. Data warehouse: modelo estrella de pedidos.")
        + "<h2>2.3"), 1)
    c3 = md("3-seguridad.md")
    c4 = md("4-retrospectiva-sprint4.md").replace("<blockquote>", '<blockquote class="aviso">', 1)
    c5 = md("5-validacion.md")
    c5 = c5.replace("<h2>5.3", (
        fig("p95_api", "Figura 5. p95 por escenario de k6, antes y después de la corrección D-01 (escala logarítmica).")
        + fig("picos_rps", "Figura 6. Pico de 300 usuarios iniciando sesión: peticiones por segundo antes (~10) y después (~500).")
        + fig("estres_vs", "Figura 7. Estrés: latencia y throughput según la cantidad de usuarios simultáneos.")
        + "<h2>5.3"), 1)
    c6 = md("6-despliegue.md")
    c6 = c6.replace("<h2>6.6", fig(
        "produccion_7d", "Figura 8. Producción, últimos 7 días: latencia en el borde y peticiones por día (0 errores 5xx).")
        + "<h2>6.6", 1)

    def anexo(titulo, nombre):
        cuerpo = md(nombre)
        # El h1 del documento se reemplaza por el título del anexo.
        cuerpo = cuerpo.split("</h1>", 1)[1] if "</h1>" in cuerpo else cuerpo
        return f'<div class="anexo"><h1>{titulo}</h1>{cuerpo}</div>'

    anexos = (
        anexo("Anexo A · Casos de prueba funcionales", "casos_funcionales.md")
        + anexo("Anexo B · Evidencia del CRUD", "evidencia_crud.md")
        + anexo("Anexo C · Inventario de endpoints", "inventario_endpoints.md")
    )

    html = (f"<html><head><meta charset='utf-8'><style>{CSS}{CSS_EXTRA}</style></head><body>"
            f"{portada}{indice}{c1}{c2}{c3}{c4}{c5}{c6}{anexos}</body></html>")
    doc = HTML(string=html, base_url=RAIZ).render()
    doc.metadata.title = "Mandaditos · Avance del Proyecto Final 2"
    doc.write_pdf(SALIDA)
    print(SALIDA, len(doc.pages), "páginas")


if __name__ == "__main__":
    main()
