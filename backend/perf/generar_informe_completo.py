#!/usr/bin/env python3
"""
MANDADITOS SAC - Informe completo: despliegue, seguridad y pruebas de rendimiento.

Arma un solo PDF a partir de docs/01-03 (Markdown), las gráficas de k6 y la
evidencia de backend/perf/resultados/. Al final anexa el informe de la
corrección del login (docs/informe-correccion-login.pdf), que se genera antes.

Requisitos: pip install markdown weasyprint pypdf matplotlib reportlab

    python3 perf/generar_informe_login.py        # anexo y gráficas antes/después
    python3 perf/generar_informe_completo.py     # este informe

Salida: docs/informe-despliegue-seguridad-rendimiento.pdf
"""
import os
import re
import sys
from datetime import date

import markdown
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from pypdf import PdfReader, PdfWriter
from weasyprint import HTML

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.abspath(os.path.join(AQUI, "..", ".."))
DOCS = os.path.join(RAIZ, "docs")
RES = os.path.join(AQUI, "resultados")
GRAF = os.path.join(RES, "_graficas")
ANEXO = os.path.join(DOCS, "informe-correccion-login.pdf")
SALIDA = os.path.join(DOCS, "informe-despliegue-seguridad-rendimiento.pdf")

CSS = """
@page { size: A4; margin: 2cm 1.8cm 2cm 1.8cm;
        @bottom-left { content: "Mandaditos · Despliegue, seguridad y rendimiento"; font: 8pt 'Noto Sans'; color: #777; }
        @bottom-right { content: "Página " counter(page); font: 8pt 'Noto Sans'; color: #777; } }
@page portada { @bottom-left { content: none } @bottom-right { content: none } }
body { font-family: 'Noto Sans', 'DejaVu Sans', sans-serif; font-size: 9.6pt; line-height: 1.45; color: #222; }
h1 { color: #1f4e79; font-size: 17pt; border-bottom: 2px solid #1f4e79; padding-bottom: 4px; margin-top: 0;
     page-break-before: always; }
h2 { color: #1f4e79; font-size: 12.5pt; margin-top: 16px; }
h3 { color: #1f4e79; font-size: 10.5pt; margin-top: 12px; }
table { border-collapse: collapse; width: 100%; margin: 8px 0 10px; font-size: 8pt; page-break-inside: auto; }
tr { page-break-inside: avoid; }
th { background: #1f4e79; color: #fff; text-align: left; padding: 4px 5px; font-weight: 700; }
td { border: 0.5px solid #c8c8c8; padding: 3px 5px; vertical-align: top; }
tr:nth-child(even) td { background: #f4f6f8; }
code { font-family: 'Noto Sans Mono', 'DejaVu Sans Mono', monospace; font-size: 8pt; background: #f1f1f1;
       padding: 0 2px; border-radius: 2px; }
pre { background: #f4f4f4; border-left: 3px solid #1f4e79; padding: 7px 9px; font-size: 7.6pt;
      white-space: pre-wrap; page-break-inside: avoid; }
pre code { background: none; padding: 0; }
blockquote { margin: 8px 0; padding: 6px 10px; background: #f4f8fc; border-left: 3px solid #1f4e79; color: #333; }
blockquote p { margin: 2px 0; }
img.fig { width: 100%; margin: 6px 0 2px; }
.figura { page-break-inside: avoid; break-inside: avoid; }
p.pie { font-size: 8pt; color: #555; font-style: italic; margin-top: 0; }
.portada { page: portada; text-align: center; padding-top: 5cm; }
.portada .proy { font-size: 13pt; color: #555; letter-spacing: 2px; text-transform: uppercase; }
.portada .tit { font-size: 25pt; font-weight: 700; color: #1f4e79; margin: 14px 0 10px; line-height: 1.2; }
.portada .sub { font-size: 11.5pt; color: #444; }
.portada .datos { margin-top: 4cm; font-size: 9.5pt; color: #444; line-height: 1.8; }
.kpis { display: flex; flex-wrap: wrap; gap: 8px; margin: 10px 0; }
.kpi { flex: 1 1 30%; border: 1px solid #c8d6e5; border-radius: 6px; padding: 8px 10px; background: #f8fbfe; }
.kpi .v { font-size: 15pt; font-weight: 700; color: #1f4e79; }
.kpi .e { font-size: 8pt; color: #555; }
.capas { margin: 8px 0 12px; }
.capa { border: 1px solid #1f4e79; border-radius: 6px; padding: 5px 10px; margin: 0 0 4px; background: #f4f8fc; font-size: 8.6pt; }
.capa b { color: #1f4e79; }
.toc li { margin: 3px 0; }
"""

CAPAS = [
    ("1 · Transporte", "TLS 1.3, HSTS, HTTP→HTTPS, la app no permite tráfico sin cifrar"),
    ("2 · Borde y red", "borde de Railway · la base solo escucha en la red privada · sin proxy TCP público"),
    ("3 · Aplicación HTTP", "helmet · CORS · tope de 64 KB por petición · límites de peticiones"),
    ("4 · Identidad", "JWT HS256 fijo · bcrypt costo 12 · refresh token rotado · revocación por versión"),
    ("5 · Autorización", "roles · propiedad del recurso · estado de la cuenta"),
    ("6 · Validación", "zod en cada entrada · SQL parametrizado · archivos sin URL pública"),
    ("7 · Base de datos", "RLS deny-all · REVOKE · vistas security_invoker · hashes · CHECK/FK · retención"),
    ("8 · Dispositivo", "chat cifrado de extremo a extremo · llave privada en el Keystore"),
]


def leer(nombre):
    with open(os.path.join(DOCS, nombre), encoding="utf-8") as f:
        return f.read()


def limpiar_md(md):
    # Diagramas mermaid: el de arquitectura pasa a SVG, el de capas a HTML.
    def mermaid(m):
        cuerpo = m.group(1)
        if "flowchart LR" in cuerpo:
            return f'\n<img class="fig" src="file://{AQUI}/informe/arquitectura.svg">\n'
        filas = "".join(f'<div class="capa"><b>{t}</b> — {d}</div>' for t, d in CAPAS)
        return f'\n<div class="capas">{filas}</div>\n'

    md = re.sub(r"```mermaid\n(.*?)```", mermaid, md, flags=re.S)
    # Enlaces a otros documentos del repo: en papel solo sirve el texto.
    md = re.sub(r"\[([^\]]+)\]\((?!https?://)[^)]+\)", r"\1", md)
    # Emojis que la fuente no trae.
    md = md.replace("✅", "Sí").replace("❌", "No").replace("⚠️", "Parcial:")
    return md


def html_de(md):
    return markdown.markdown(limpiar_md(md), extensions=["tables", "fenced_code", "sane_lists"])


def fig(nombre, pie=None):
    ruta = os.path.join(GRAF, f"{nombre}.png")
    if not os.path.exists(ruta):
        return ""
    s = f'<img class="fig" src="file://{ruta}">'
    if pie:
        s += f'<p class="pie">{pie}</p>'
    # Imagen y pie juntos: que el pie no quede solo al comienzo de otra página.
    return f'<div class="figura">{s}</div>' 


def graficas_produccion():
    """Latencia y tráfico reales de producción (Railway, 7 días)."""
    with open(os.path.join(RES, "produccion_railway_7d.md"), encoding="utf-8") as f:
        texto = f.read()
    filas = []
    for l in texto.splitlines():
        m = re.match(r"\| (2026-\d\d-\d\d) \|(.*)\|$", l)
        if m:
            nums = [int(x.strip().replace(" ", "")) for x in m.group(2).split("|")]
            filas.append((m.group(1)[5:], *nums))
    dias = [f[0] for f in filas]
    fig_, (a1, a2) = plt.subplots(1, 2, figsize=(7.4, 2.9), dpi=160)
    for clave, i, c in (("p50", 1, "#2e75b6"), ("p95", 3, "#c0504d"), ("p99", 4, "#7f7f7f")):
        a1.plot(dias, [f[i] for f in filas], marker="o", ms=3, lw=1.5, color=c, label=clave)
    a1.set_yscale("log")
    a1.set_title("Latencia en el borde de Railway (ms, log)", fontsize=9, fontweight="bold")
    a2.bar(dias, [f[6] for f in filas], color="#2e75b6", label="2xx")
    a2.bar(dias, [f[7] for f in filas], bottom=[f[6] for f in filas], color="#9dc3e6", label="3xx")
    a2.bar(dias, [f[8] for f in filas], bottom=[f[6] + f[7] for f in filas], color="#f4b183", label="4xx")
    a2.set_title("Peticiones por día (0 respuestas 5xx)", fontsize=9, fontweight="bold")
    for a in (a1, a2):
        a.tick_params(labelsize=7, axis="both")
        a.tick_params(axis="x", rotation=40)
        a.grid(alpha=0.3)
        a.spines[["top", "right"]].set_visible(False)
        a.legend(fontsize=7, frameon=False)
    fig_.tight_layout()
    os.makedirs(GRAF, exist_ok=True)
    fig_.savefig(os.path.join(GRAF, "produccion_7d.png"))
    plt.close(fig_)


def main():
    if not os.path.exists(ANEXO):
        sys.exit("Falta docs/informe-correccion-login.pdf: correr antes perf/generar_informe_login.py")
    graficas_produccion()
    hoy = date.today().strftime("%d/%m/%Y")

    d1 = html_de(leer("01-despliegue.md"))
    d2 = html_de(leer("02-seguridad.md"))
    d3 = html_de(leer("03-pruebas-rendimiento.md"))

    # Gráficas de producción, después del estado medido.
    d1 = d1.replace("<h2>1.6 Pendientes", fig(
        "produccion_7d",
        "Fuente: métricas HTTP de Railway, servicio backend, 2026-09-30 a 2026-10-07. Detalle en "
        "backend/perf/resultados/produccion_railway_7d.md.") + "<h2>1.6 Pendientes", 1)

    # Gráficas de las corridas, al cerrar los resultados.
    graficas = (
        "<h3>Gráficas de las corridas (antes y después de la corrección)</h3>"
        + fig("estres_rps", "Estrés: usuarios activos (gris) y peticiones por segundo. Crece en línea con los usuarios hasta ~415 req/s con 250.")
        + fig("estres_vs", "Estrés: latencia y throughput según la cantidad de usuarios simultáneos.")
        + fig("estres_lat", "Estrés: p50 y p95 en el tiempo. Antes, ~200 ms mientras entraban usuarios (sus logins); después, 2-3 ms.")
        + fig("carga_rps", "Carga de 50 usuarios: usuarios activos y peticiones por segundo.")
        + fig("carga_lat", "Carga de 50 usuarios: tiempo de respuesta en el tiempo.")
        + fig("picos_rps", "Pico con login masivo: antes ~10 req/s con 300 usuarios; después ~500 req/s.")
        + fig("picos_lat", "Pico con login masivo: tiempo de respuesta (escala logarítmica).")
        + fig("picos_err", "Pico con login masivo: peticiones fallidas en el tiempo.")
        + fig("picosb_rps", "Pico con sesión abierta (control): usuarios activos y peticiones por segundo.")
        + fig("p95_api", "p95 de lecturas y cotización por escenario, antes y después.")
    )
    d3 = d3.replace("<h2>3.4 Lectura", graficas + "<h2>3.4 Lectura", 1)

    portada = f"""
    <div class="portada">
      <div class="proy">Mandaditos</div>
      <div class="tit">Informe de despliegue,<br>seguridad y pruebas de rendimiento</div>
      <div class="sub">Backend Express + Socket.IO y Postgres 17 en Railway · App Android en Google Play</div>
      <div class="datos">
        Fecha: {hoy}<br>
        Producción: https://api.mandaditos.codigma.pe<br>
        Herramientas de prueba: k6 v0.54 · psql · API de métricas de Railway
      </div>
    </div>"""

    resumen = """
    <h1>Resumen</h1>
    <p>Todo lo que aparece en este informe se midió o se leyó del sistema real. Los scripts para repetirlo
    están en <code>backend/perf/</code> y la evidencia cruda en <code>backend/perf/resultados/</code>.</p>
    <div class="kpis">
      <div class="kpi"><div class="v">0 errores 5xx</div><div class="e">en 4 911 peticiones reales de producción, últimos 7 días</div></div>
      <div class="kpi"><div class="v">31 / 31</div><div class="e">comprobaciones de seguridad automáticas contra la API</div></div>
      <div class="kpi"><div class="v">0 tablas sin RLS</div><div class="e">después del schema 74 (antes 2), 0 funciones internas ejecutables por PUBLIC (antes 12)</div></div>
      <div class="kpi"><div class="v">2,3 ms</div><div class="e">p95 con 50 usuarios simultáneos, 0 errores en 18 860 peticiones</div></div>
      <div class="kpi"><div class="v">239 req/s</div><div class="e">promedio hasta 250 usuarios (~415 req/s con todos dentro), p95 2,6 ms, 0 errores</div></div>
      <div class="kpi"><div class="v">13,2 % → 0 %</div><div class="e">errores con 300 usuarios iniciando sesión a la vez, tras cambiar bcryptjs por bcrypt nativo</div></div>
    </div>
    <h2>Contenido</h2>
    <ol class="toc">
      <li><b>Despliegue en producción</b>: arquitectura en Railway, entrega continua, variables, migración desde Supabase, estado medido y pendientes.</li>
      <li><b>Capas de seguridad</b>: transporte, red, HTTP, identidad, autorización, validación, base de datos y dispositivo, con la evidencia de cada control y los hallazgos.</li>
      <li><b>Pruebas de rendimiento</b>: método, escenarios k6 (humo, carga, estrés, picos, producción), resultados, gráficas y lectura.</li>
      <li><b>Anexo A</b>: evidencia cruda.</li>
      <li><b>Anexo B</b>: informe de la corrección del login (antes y después, con gráficas).</li>
    </ol>
    """

    anexo_a = html_de(leer("README.md").split("## Evidencia cruda", 1)[1])
    anexo_a = "<h1>Anexo A · Evidencia cruda</h1>" + anexo_a + """
    <p>Scripts: <code>backend/perf/correr_todo.sh</code> (batería completa, local),
    <code>backend/perf/escenarios/*.js</code> (escenarios k6), <code>backend/perf/verificar_bd.sql</code>
    (controles en Postgres), <code>backend/src/schema/74_rls_y_privilegios_post_railway.sql</code> (corrección de
    RLS y privilegios).</p>
    <h1>Anexo B · Corrección del login bajo ráfaga</h1>
    <p>En las páginas siguientes: el informe completo de la corrección, con la corrida antigua
    (<code>bcryptjs</code>) frente a la corregida (<code>bcrypt</code> nativo).</p>
    """

    html = f"<html><head><meta charset='utf-8'><style>{CSS}</style></head><body>{portada}{resumen}{d1}{d2}{d3}{anexo_a}</body></html>"
    tmp = os.path.join(GRAF, "_informe_principal.pdf")
    HTML(string=html, base_url=RAIZ).write_pdf(tmp)

    w = PdfWriter()
    for ruta in (tmp, ANEXO):
        for p in PdfReader(ruta).pages:
            w.add_page(p)
    w.add_metadata({"/Title": "Mandaditos: despliegue, seguridad y pruebas de rendimiento", "/Author": "Mandaditos"})
    with open(SALIDA, "wb") as f:
        w.write(f)
    os.remove(tmp)
    print(SALIDA, len(w.pages), "páginas")


if __name__ == "__main__":
    main()
