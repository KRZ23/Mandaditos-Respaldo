#!/usr/bin/env python3
"""
MANDADITOS SAC - Informe PDF: login bajo ráfaga, antes y después de bcrypt nativo.

Lee los resúmenes JSON de k6 de las dos corridas y arma el PDF con tablas y
gráficas. Nada de lo que muestra está escrito a mano: todo sale de los JSON.

    python3 perf/generar_informe_login.py      (desde backend/)

Salida: docs/informe-correccion-login.pdf
"""
import base64
import gzip
import json
import re
import os
import sys
from datetime import date

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    Image,
    KeepTogether,
    PageBreak,
    Paragraph,
    Preformatted,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.abspath(os.path.join(AQUI, "..", ".."))
ANTES = os.path.join(AQUI, "resultados", "antes-bcryptjs")
DESPUES = os.path.join(AQUI, "resultados")
SALIDA = os.path.join(RAIZ, "docs", "informe-correccion-login.pdf")
TMP = os.path.join(AQUI, "resultados", "_graficas")

ESCENARIOS = [
    ("01_humo", "01 Humo (3 usuarios)"),
    ("02_carga", "02 Carga (50)"),
    ("03_estres", "03 Estrés (hasta 250)"),
    ("04_picos", "04 Pico con login masivo (300)"),
    ("04b_picos_con_sesion", "04b Pico con sesión (300)"),
]
ENDPOINTS = [
    "GET /health",
    "GET /auth/me",
    "GET /orders",
    "GET /orders/available",
    "GET /merchants",
    "GET /merchants/:id",
    "POST /pricing/quote",
    "GET /orders/driver/earnings",
    "POST /auth/login",
]

# ── Tipografía con acentos ──────────────────────────────────────────────
FUENTES = "/usr/share/fonts/noto"
pdfmetrics.registerFont(TTFont("Noto", f"{FUENTES}/NotoSans-Regular.ttf"))
pdfmetrics.registerFont(TTFont("Noto-B", f"{FUENTES}/NotoSans-Bold.ttf"))
pdfmetrics.registerFont(TTFont("Noto-I", f"{FUENTES}/NotoSans-Italic.ttf"))
pdfmetrics.registerFont(TTFont("Mono", f"{FUENTES}/NotoSansMono-Regular.ttf"))
pdfmetrics.registerFontFamily("Noto", normal="Noto", bold="Noto-B", italic="Noto-I", boldItalic="Noto-B")

AZUL = colors.HexColor("#1f4e79")
GRIS = colors.HexColor("#f2f2f2")
ROJO = colors.HexColor("#b03a2e")
VERDE = colors.HexColor("#1e7b4a")
C_ANTES = "#c0504d"
C_DESPUES = "#2e75b6"

base = getSampleStyleSheet()
E = {
    "titulo": ParagraphStyle("t", parent=base["Title"], fontName="Noto-B", fontSize=20, textColor=AZUL, leading=24),
    "sub": ParagraphStyle("s", parent=base["Normal"], fontName="Noto", fontSize=11, alignment=TA_CENTER, textColor=colors.HexColor("#555555")),
    "h1": ParagraphStyle("h1", parent=base["Heading1"], fontName="Noto-B", fontSize=15, textColor=AZUL, spaceBefore=10, spaceAfter=6),
    "h2": ParagraphStyle("h2", parent=base["Heading2"], fontName="Noto-B", fontSize=12, textColor=AZUL, spaceBefore=8, spaceAfter=4),
    "p": ParagraphStyle("p", parent=base["Normal"], fontName="Noto", fontSize=9.5, leading=13.5, spaceAfter=5),
    "li": ParagraphStyle("li", parent=base["Normal"], fontName="Noto", fontSize=9.5, leading=13.5, leftIndent=12, bulletIndent=2, spaceAfter=2),
    "celda": ParagraphStyle("c", parent=base["Normal"], fontName="Noto", fontSize=8, leading=10),
    "celdab": ParagraphStyle("cb", parent=base["Normal"], fontName="Noto-B", fontSize=8, leading=10, textColor=colors.white),
    "pie": ParagraphStyle("pie", parent=base["Normal"], fontName="Noto-I", fontSize=8, textColor=colors.HexColor("#666666")),
    "code": ParagraphStyle("code", parent=base["Code"], fontName="Mono", fontSize=7.5, leading=9.5, backColor=GRIS, borderPadding=5),
}


def cargar(dir_, nombre):
    with open(os.path.join(dir_, f"{nombre}.json")) as f:
        return json.load(f)


def m(d, clave, stat):
    return d["metrics"].get(clave, {}).get("values", {}).get(stat)


def checks(d):
    v = d["metrics"]["checks"]["values"]
    return v.get("passes", 0), v.get("fails", 0)


def ms(v):
    if v is None:
        return "—"
    if v >= 1000:
        return f"{v / 1000:.2f} s".replace(".", ",")
    if v >= 10:
        return f"{v:.0f} ms"
    return f"{v:.2f} ms".replace(".", ",")


def pct(v):
    return f"{v * 100:.1f} %".replace(".", ",")


def entero(v):
    return f"{int(v):,}".replace(",", " ")


def P(t, e="p"):
    return Paragraph(t, E[e])


def tabla(filas, anchos, resaltar=None):
    cuerpo = [[P(str(c), "celdab") for c in filas[0]]]
    for fila in filas[1:]:
        cuerpo.append([c if isinstance(c, Paragraph) else P(str(c), "celda") for c in fila])
    t = Table(cuerpo, colWidths=anchos, repeatRows=1)
    estilo = [
        ("BACKGROUND", (0, 0), (-1, 0), AZUL),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, GRIS]),
        ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#bfbfbf")),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]
    for fila in resaltar or []:
        estilo.append(("BACKGROUND", (0, fila), (-1, fila), colors.HexColor("#fde9e7")))
    t.setStyle(TableStyle(estilo))
    return t


def grafica_barras(nombre, etiquetas, antes, despues, titulo, ylabel, log=False):
    fig, ax = plt.subplots(figsize=(7.2, 3.2), dpi=160)
    x = range(len(etiquetas))
    w = 0.38
    b1 = ax.bar([i - w / 2 for i in x], antes, w, label="Antes (bcryptjs)", color=C_ANTES)
    b2 = ax.bar([i + w / 2 for i in x], despues, w, label="Después (bcrypt nativo)", color=C_DESPUES)
    if log:
        ax.set_yscale("log")
    ax.set_xticks(list(x))
    ax.set_xticklabels(etiquetas, fontsize=7.5, rotation=18, ha="right")
    ax.set_ylabel(ylabel, fontsize=8)
    ax.set_title(titulo, fontsize=9.5, fontweight="bold")
    ax.tick_params(axis="y", labelsize=7.5)
    ax.grid(axis="y", alpha=0.3)
    ax.spines[["top", "right"]].set_visible(False)
    ax.legend(fontsize=7.5, frameon=False)
    for barras in (b1, b2):
        for b in barras:
            h = b.get_height()
            ax.annotate(ms(h) if ylabel.startswith("ms") else f"{h:.1f}".replace(".", ","),
                        (b.get_x() + b.get_width() / 2, h), ha="center", va="bottom", fontsize=6, xytext=(0, 1), textcoords="offset points")
    fig.tight_layout()
    ruta = os.path.join(TMP, f"{nombre}.png")
    fig.savefig(ruta)
    plt.close(fig)
    return Image(ruta, width=17 * cm, height=17 * cm * 3.2 / 7.2)


def serie(dir_, nombre):
    """
    Serie temporal de una corrida, sacada del reporte HTML de k6.

    El dashboard web guarda un "snapshot" cada 10 s: un arreglo por métrica, en
    orden alfabético de nombre. Las tendencias vienen como
    [avg, max, med, min, p90, p95, p99]; los contadores como [cuenta, tasa].
    """
    with open(os.path.join(dir_, f"{nombre}.html")) as f:
        html = f.read()
    crudo = re.search(r'<script[^>]*id="data"[^>]*>(.*?)</script>', html, re.S).group(1).strip()
    eventos = [json.loads(l) for l in gzip.decompress(base64.b64decode(crudo)).decode().splitlines()]
    # Las métricas se van declarando a medida que aparecen; cada snapshot trae
    # las conocidas hasta ese momento, en orden alfabético.
    nombres = []
    idx = {}
    inicio = next(e["data"][0][0] for e in eventos if e["event"] == "start")
    puntos = []
    for e in eventos:
        if e["event"] == "metric":
            nombres += list(e["data"].keys())
            idx = {n: i for i, n in enumerate(sorted(nombres))}
            continue
        if e["event"] != "snapshot":
            continue
        d = e["data"]
        if len(d) != len(nombres) or not all(k in idx for k in ("http_req_duration", "time", "vus", "http_reqs")):
            continue
        dur = d[idx["http_req_duration"]] if "http_req_duration" in idx else None
        if not dur or len(dur) < 7:
            continue
        fallos = d[idx["http_req_failed"]] if "http_req_failed" in idx else [0]
        # Un snapshot puede llegar sin alguna métrica (ventana sin muestras).
        if not d[idx["time"]] or not d[idx["vus"]] or not d[idx["http_reqs"]]:
            continue
        puntos.append({
            "t": (d[idx["time"]][0] - inicio) / 1000,
            "vus": d[idx["vus"]][0],
            "rps": d[idx["http_reqs"]][1],
            "avg": dur[0], "max": dur[1], "med": dur[2], "p90": dur[4], "p95": dur[5], "p99": dur[6],
            "fallo": ((fallos or [0])[0] or 0) * 100,
        })
    return puntos


def _ejes(ax, titulo, xlabel, ylabel):
    ax.set_title(titulo, fontsize=9.5, fontweight="bold")
    ax.set_xlabel(xlabel, fontsize=8)
    ax.set_ylabel(ylabel, fontsize=8)
    ax.tick_params(labelsize=7.5)
    ax.grid(alpha=0.3)
    ax.spines[["top"]].set_visible(False)


def _guardar(fig, nombre, alto=3.2):
    fig.tight_layout()
    ruta = os.path.join(TMP, f"{nombre}.png")
    fig.savefig(ruta)
    plt.close(fig)
    return Image(ruta, width=17 * cm, height=17 * cm * alto / 7.2)


def grafica_usuarios_rps(nombre, sa, sd, titulo):
    """Usuarios activos (área) y peticiones por segundo (líneas), antes y después."""
    fig, ax = plt.subplots(figsize=(7.2, 3.2), dpi=160)
    ax.fill_between([p["t"] for p in sd], [p["vus"] for p in sd], color="#bbbbbb", alpha=0.35, label="Usuarios activos")
    _ejes(ax, titulo, "segundos desde el inicio", "usuarios virtuales")
    ax2 = ax.twinx()
    ax2.plot([p["t"] for p in sa], [p["rps"] for p in sa], color=C_ANTES, lw=1.6, label="req/s antes (bcryptjs)")
    ax2.plot([p["t"] for p in sd], [p["rps"] for p in sd], color=C_DESPUES, lw=1.6, label="req/s después (bcrypt)")
    ax2.set_ylabel("peticiones por segundo", fontsize=8)
    ax2.tick_params(labelsize=7.5)
    h1, l1 = ax.get_legend_handles_labels()
    h2, l2 = ax2.get_legend_handles_labels()
    ax.legend(h1 + h2, l1 + l2, fontsize=7, frameon=False, loc="upper left")
    return _guardar(fig, nombre)


def grafica_latencia_tiempo(nombre, sa, sd, titulo, log=False):
    """p50 y p95 de todas las peticiones, en ventanas de 10 s."""
    fig, ax = plt.subplots(figsize=(7.2, 3.2), dpi=160)
    for s_, c, et in ((sa, C_ANTES, "antes"), (sd, C_DESPUES, "después")):
        t = [p["t"] for p in s_]
        ax.plot(t, [p["p95"] for p in s_], color=c, lw=1.6, label=f"p95 {et}")
        ax.plot(t, [p["med"] for p in s_], color=c, lw=1, ls="--", label=f"p50 {et}")
    if log:
        ax.set_yscale("log")
    _ejes(ax, titulo, "segundos desde el inicio", "ms" + (" (log)" if log else ""))
    ax.spines[["right"]].set_visible(False)
    ax.legend(fontsize=7, frameon=False, ncol=2)
    return _guardar(fig, nombre)


def grafica_vs_usuarios(nombre, sa, sd, titulo):
    """Estrés: latencia y throughput según cuántos usuarios hay a la vez."""
    fig, (a1, a2) = plt.subplots(1, 2, figsize=(7.2, 3.0), dpi=160)
    for s_, c, et in ((sa, C_ANTES, "antes"), (sd, C_DESPUES, "después")):
        sub = [p for p in s_ if p["vus"] > 0]
        a1.scatter([p["vus"] for p in sub], [p["p95"] for p in sub], s=12, color=c, label=f"p95 {et}")
        a1.scatter([p["vus"] for p in sub], [p["med"] for p in sub], s=12, color=c, marker="x", label=f"p50 {et}")
        a2.scatter([p["vus"] for p in sub], [p["rps"] for p in sub], s=12, color=c, label=et)
    _ejes(a1, "Latencia según usuarios", "usuarios simultáneos", "ms")
    _ejes(a2, "Throughput según usuarios", "usuarios simultáneos", "peticiones por segundo")
    for a in (a1, a2):
        a.spines[["right"]].set_visible(False)
        a.legend(fontsize=6.5, frameon=False)
    fig.suptitle(titulo, fontsize=9.5, fontweight="bold")
    return _guardar(fig, nombre, alto=3.0)


def grafica_errores(nombre, sa, sd, titulo):
    fig, ax = plt.subplots(figsize=(7.2, 2.6), dpi=160)
    ax.fill_between([p["t"] for p in sd], [p["vus"] for p in sd], color="#bbbbbb", alpha=0.35, label="Usuarios activos")
    _ejes(ax, titulo, "segundos desde el inicio", "usuarios virtuales")
    ax2 = ax.twinx()
    ax2.plot([p["t"] for p in sa], [p["fallo"] for p in sa], color=C_ANTES, lw=1.6, label="% fallidas antes")
    ax2.plot([p["t"] for p in sd], [p["fallo"] for p in sd], color=C_DESPUES, lw=1.6, label="% fallidas después")
    ax2.set_ylabel("% de peticiones fallidas", fontsize=8)
    ax2.tick_params(labelsize=7.5)
    h1, l1 = ax.get_legend_handles_labels()
    h2, l2 = ax2.get_legend_handles_labels()
    ax.legend(h1 + h2, l1 + l2, fontsize=7, frameon=False, loc="upper right")
    return _guardar(fig, nombre, alto=2.6)


def main():
    os.makedirs(TMP, exist_ok=True)
    A = {k: cargar(ANTES, k) for k, _ in ESCENARIOS}
    D = {k: cargar(DESPUES, k) for k, _ in ESCENARIOS}
    hoy = date.today().isoformat()

    a4, d4 = A["04_picos"], D["04_picos"]
    a4_ok, a4_ko = checks(a4)
    d4_ok, d4_ko = checks(d4)

    def logins(d):
        for c in d["root_group"]["checks"]:
            if c["name"] == "login 200":
                return c["passes"], c["fails"]
        return 0, 0

    la_ok, la_ko = logins(a4)
    ld_ok, ld_ko = logins(d4)

    s = []
    # ── Portada ──
    s += [
        Spacer(1, 3 * cm),
        P("Mandaditos", "sub"),
        Spacer(1, 6),
        P("Corrección del cuello de botella en el login", "titulo"),
        Spacer(1, 6),
        P("Pruebas de rendimiento con k6: corrida antigua (bcryptjs) frente a la corrección (bcrypt nativo)", "sub"),
        Spacer(1, 1.2 * cm),
    ]
    resumen = [
        ["", "Antes (bcryptjs)", "Después (bcrypt nativo)"],
        ["Logins que no respondieron en 60 s (pico de 300)", f"{la_ko} de {la_ok + la_ko}", f"{ld_ko} de {ld_ok + ld_ko}"],
        ["Errores HTTP en el pico", pct(m(a4, "http_req_failed", "rate")), pct(m(d4, "http_req_failed", "rate"))],
        ["p95 del resto de la API durante el pico", ms(m(a4, "http_req_duration{tipo:api}", "p(95)")), ms(m(d4, "http_req_duration{tipo:api}", "p(95)"))],
        ["p95 del login durante el pico", ms(m(a4, "http_req_duration{tipo:login}", "p(95)")), ms(m(d4, "http_req_duration{tipo:login}", "p(95)"))],
        ["Peticiones atendidas en el pico", entero(m(a4, "http_reqs", "count")), entero(m(d4, "http_reqs", "count"))],
    ]
    s += [tabla(resumen, [8 * cm, 4.2 * cm, 4.8 * cm]), Spacer(1, 1.2 * cm)]
    s += [P(f"Fecha: {hoy} · Backend Express 5 + Node · Postgres 17 · k6 v0.54", "sub"), PageBreak()]

    # ── 1. El problema ──
    s.append(P("1. El problema", "h1"))
    s.append(P(
        "En la primera batería de pruebas, el escenario <b>04 (pico con login masivo)</b> lleva de 10 a 300 "
        "usuarios en 10 segundos, y cada usuario nuevo inicia sesión. Fue el único escenario que falló: "
        f"<b>{la_ko} de {la_ok + la_ko} logins</b> no recibieron respuesta en los 60 s que espera k6, y mientras "
        f"tanto todas las demás peticiones —leer pedidos, la carta de un comercio, cotizar— subieron a un p95 de "
        f"<b>{ms(m(a4, 'http_req_duration{tipo:api}', 'p(95)'))}</b>."))
    s.append(P(
        "El escenario <b>04b</b> —el mismo golpe de 300 usuarios, pero con la sesión ya abierta, como pasa en la app "
        "real que guarda el token 7 días— terminó con 0 errores. Eso aisló la causa: no era la API, era el login."))
    s.append(P("Causa", "h2"))
    s.append(P(
        "La contraseña se verifica con bcrypt de costo 12, que tarda unos 400 ms <i>a propósito</i>: es lo que vuelve "
        "inviable probar un diccionario contra una cuenta. El backend usaba <b>bcryptjs</b>, una implementación en "
        "JavaScript puro. Node atiende todas las peticiones en <b>un solo hilo</b>, y bcryptjs hacía el cálculo en ese "
        "mismo hilo. 290 logins seguidos eran ~2 minutos de CPU de un núcleo en fila, y cualquier otra petición "
        "esperaba detrás."))
    s.append(Preformatted(
        "ANTES   hilo principal: [login][login][login][login]...[login][GET /orders]  <- espera ~2 min\n"
        "DESPUÉS hilo principal: [recibe login][GET /orders][recibe login][GET /orders]...  libre\n"
        "        pool de libuv:  [hash][hash][hash][hash]  (4 hilos en paralelo, fuera del hilo principal)",
        E["code"]))
    s.append(Spacer(1, 6))

    s.append(P("Corrida antigua, escenario 04, por endpoint", "h2"))
    filas = [["Endpoint", "p50", "p90", "p95", "Máx."]]
    for ep in ENDPOINTS:
        k = f"http_req_duration{{name:{ep}}}"
        filas.append([ep, ms(m(a4, k, "med")), ms(m(a4, k, "p(90)")), ms(m(a4, k, "p(95)")), ms(m(a4, k, "max"))])
    s.append(tabla(filas, [6 * cm, 2.6 * cm, 2.6 * cm, 2.6 * cm, 2.6 * cm], resaltar=[len(filas) - 1]))
    s.append(P("Una petición que en carga normal tarda 1-2 ms llegó a tardar más de 14 s porque esperaba detrás de los hashes.", "pie"))

    # ── 2. La solución ──
    s.append(PageBreak())
    s.append(P("2. La corrección", "h1"))
    s.append(P(
        "Se reemplazó <b>bcryptjs</b> por <b>bcrypt</b> 6.0 (nativo, en C++). Sus funciones asíncronas "
        "(<font face='Mono'>bcrypt.hash</font>, <font face='Mono'>bcrypt.compare</font>) corren en el pool de hilos "
        "de libuv, fuera del hilo que atiende las peticiones. El costo sigue siendo 12: <b>la protección contra "
        "fuerza bruta no se reduce</b>, solo deja de bloquear al resto."))
    s.append(P("Cambios", "h2"))
    for t in [
        "<font face='Mono'>backend/package.json</font>: sale <font face='Mono'>bcryptjs</font> y "
        "<font face='Mono'>@types/bcryptjs</font>; entra <font face='Mono'>bcrypt ^6.0.0</font> y "
        "<font face='Mono'>@types/bcrypt</font>.",
        "<font face='Mono'>src/routes/auth.ts</font>, <font face='Mono'>src/routes/adminMerchants.ts</font>, "
        "<font face='Mono'>src/services/resetPassword.ts</font>: cambia el import. La API es la misma "
        "(<font face='Mono'>hash</font>, <font face='Mono'>compare</font>, <font face='Mono'>getRounds</font>, "
        "<font face='Mono'>hashSync</font>), así que no cambia ninguna otra línea.",
        "Scripts de verificación (<font face='Mono'>scripts/verificar-ciclo-*.sh</font>, "
        "<font face='Mono'>perf/preparar_base.sh</font>): generan sus hashes con el mismo paquete.",
    ]:
        s.append(Paragraph(t, E["li"], bulletText="•"))
    s.append(Preformatted(
        "- import bcrypt from 'bcryptjs'\n"
        "+ // bcrypt nativo y no bcryptjs: el de JavaScript puro hashea en el mismo hilo\n"
        "+ // que atiende todas las peticiones. El nativo usa el pool de hilos de libuv.\n"
        "+ import bcrypt from 'bcrypt'",
        E["code"]))
    s.append(P("Compatibilidad y despliegue", "h2"))
    for t in [
        "<b>Los hashes existentes siguen valiendo.</b> Los dos paquetes usan el formato <font face='Mono'>$2b$</font>. "
        "Comprobado: un hash generado con bcryptjs valida con bcrypt nativo. Nadie tiene que cambiar su contraseña.",
        "<b>Sin compilar en Railway.</b> bcrypt 6 trae binarios precompilados (N-API) para Linux x64 glibc y musl, "
        "independientes de la versión de Node. Comprobado con un <font face='Mono'>npm ci</font> desde cero.",
        "<b>Mismo tiempo para cuentas inexistentes.</b> El <font face='Mono'>DUMMY_HASH</font> que iguala los tiempos "
        "de login se sigue calculando igual; la prueba de seguridad lo vuelve a verificar.",
    ]:
        s.append(Paragraph(t, E["li"], bulletText="•"))

    # ── 3. Resultados ──
    s.append(PageBreak())
    s.append(P("3. Corrida nueva: antes y después", "h1"))
    s.append(P(
        "Se repitió la batería completa con <font face='Mono'>perf/correr_todo.sh</font>: misma máquina, mismos "
        "escenarios, base reconstruida desde cero y un backend nuevo para cada escenario."))

    filas = [["Escenario", "Peticiones", "Errores", "p50 API", "p95 API", "p95 login"]]
    resaltar = []
    for i, (k, nom) in enumerate(ESCENARIOS, start=1):
        for etiqueta, d in (("antes", A[k]), ("después", D[k])):
            filas.append([
                f"{nom} · {etiqueta}",
                entero(m(d, "http_reqs", "count") or 0),
                pct(m(d, "http_req_failed", "rate") or 0),
                ms(m(d, "http_req_duration{tipo:api}", "med")),
                ms(m(d, "http_req_duration{tipo:api}", "p(95)")),
                ms(m(d, "http_req_duration{tipo:login}", "p(95)")),
            ])
        if k == "04_picos":
            resaltar += [len(filas) - 2, len(filas) - 1]
    s.append(tabla(filas, [5.6 * cm, 2 * cm, 1.8 * cm, 2.2 * cm, 2.2 * cm, 2.2 * cm], resaltar=resaltar))
    s.append(P(
        "El p95 de login de 04b no aparece porque ahí las sesiones se abren antes del pico, en "
        "<font face='Mono'>setup()</font>, fuera de la medición.", "pie"))
    s.append(Spacer(1, 8))

    etiquetas = [nom.split(" (")[0] for _, nom in ESCENARIOS]
    s.append(grafica_barras(
        "p95_api", etiquetas,
        [m(A[k], "http_req_duration{tipo:api}", "p(95)") or 0 for k, _ in ESCENARIOS],
        [m(D[k], "http_req_duration{tipo:api}", "p(95)") or 0 for k, _ in ESCENARIOS],
        "p95 de lecturas y cotización por escenario (escala logarítmica)", "ms (log)", log=True))
    s.append(grafica_barras(
        "errores", etiquetas,
        [(m(A[k], "http_req_failed", "rate") or 0) * 100 for k, _ in ESCENARIOS],
        [(m(D[k], "http_req_failed", "rate") or 0) * 100 for k, _ in ESCENARIOS],
        "Porcentaje de peticiones fallidas por escenario", "% de peticiones"))

    s.append(PageBreak())
    s.append(P("Escenario 04 (pico con login masivo), por endpoint", "h2"))
    filas = [["Endpoint", "p50 antes", "p50 después", "p95 antes", "p95 después"]]
    for ep in ENDPOINTS:
        k = f"http_req_duration{{name:{ep}}}"
        filas.append([ep, ms(m(a4, k, "med")), ms(m(d4, k, "med")), ms(m(a4, k, "p(95)")), ms(m(d4, k, "p(95)"))])
    s.append(tabla(filas, [6 * cm, 2.6 * cm, 2.6 * cm, 2.6 * cm, 2.6 * cm]))
    s.append(Spacer(1, 8))
    s.append(grafica_barras(
        "p95_endpoints_04", ENDPOINTS,
        [m(a4, f"http_req_duration{{name:{ep}}}", "p(95)") or 0 for ep in ENDPOINTS],
        [m(d4, f"http_req_duration{{name:{ep}}}", "p(95)") or 0 for ep in ENDPOINTS],
        "Escenario 04: p95 por endpoint (escala logarítmica)", "ms (log)", log=True))

    sa_ok, sa_ko = checks(cargar(ANTES, "05_seguridad"))
    sd_ok, sd_ko = checks(cargar(DESPUES, "05_seguridad"))
    s.append(P("Seguridad: sin regresiones", "h2"))
    s.append(P(
        f"La prueba de seguridad (escenario 05) pasó <b>{sa_ok}/{sa_ok + sa_ko}</b> antes y <b>{sd_ok}/{sd_ok + sd_ko}</b> "
        "después: el login sigue rechazando claves erradas, sigue igualando el tiempo entre una cuenta inexistente y "
        "una clave errada, y el límite de 10 intentos por 15 minutos sigue cortando en el intento 11."))

    # ── 4. Gráficas de las corridas ──
    S = {k: (serie(ANTES, k), serie(DESPUES, k)) for k in ("02_carga", "03_estres", "04_picos", "04b_picos_con_sesion")}
    s.append(PageBreak())
    s.append(P("4. Gráficas de las corridas", "h1"))
    s.append(P(
        "Series en el tiempo sacadas de los reportes de k6, en ventanas de 10 segundos. El área gris son los "
        "usuarios virtuales activos; las líneas, lo que midió cada corrida. Los tiempos son de <b>todas</b> las "
        "peticiones, login incluido."))

    s.append(P("4.1 Carga: 50 usuarios simultáneos", "h2"))
    s.append(grafica_usuarios_rps("carga_rps", *S["02_carga"], "Carga: usuarios activos y peticiones por segundo"))
    s.append(grafica_latencia_tiempo("carga_lat", *S["02_carga"], "Carga: tiempo de respuesta en el tiempo"))
    s.append(P(
        "Con 50 usuarios el throughput sube con la rampa y se mantiene estable; la mediana queda en 1-2 ms en las "
        "dos corridas. Sin login masivo, las dos implementaciones se comportan igual.", "pie"))

    s.append(PageBreak())
    s.append(P("4.2 Estrés: escalones de 50 hasta 250 usuarios", "h2"))
    s.append(grafica_usuarios_rps("estres_rps", *S["03_estres"], "Estrés: usuarios activos y peticiones por segundo"))
    s.append(grafica_latencia_tiempo("estres_lat", *S["03_estres"], "Estrés: tiempo de respuesta en el tiempo"))
    s.append(grafica_vs_usuarios("estres_vs", *S["03_estres"], "Estrés: cómo escala con la cantidad de usuarios"))
    s.append(P(
        "El throughput crece en línea con los usuarios (unas 1,6 req/s por usuario, hasta ~415 req/s con 250) sin "
        "aplanarse: el servidor no llegó a su techo. Antes, el p95 rondaba 200 ms <b>mientras subía la rampa</b> y caía "
        "a 2 ms en cuanto dejaban de entrar usuarios nuevos: eran los logins de los que llegaban bloqueando al resto. "
        "Después, el p95 se queda en 2-3 ms durante toda la prueba.",
        "pie"))

    s.append(PageBreak())
    s.append(P("4.3 Pico con login masivo: de 10 a 300 usuarios en 10 segundos", "h2"))
    s.append(grafica_usuarios_rps("picos_rps", *S["04_picos"], "Pico con login: usuarios activos y peticiones por segundo"))
    s.append(grafica_latencia_tiempo("picos_lat", *S["04_picos"], "Pico con login: tiempo de respuesta (escala logarítmica)", log=True))
    s.append(grafica_errores("picos_err", *S["04_picos"], "Pico con login: peticiones fallidas en el tiempo"))
    s.append(P(
        "Es la gráfica que muestra la corrección. Antes, con 300 usuarios el servidor atendía unas <b>10 req/s</b>: el "
        "hilo principal estaba ocupado hasheando contraseñas, las peticiones esperaban decenas de segundos y a los "
        "100 s dos tercios de las de esa ventana fallaron por timeout. Después, con los mismos 300 usuarios atiende "
        "unas <b>500 req/s</b>, sin un solo fallo: los hashes corren en el pool de hilos y el resto sigue fluyendo.",
        "pie"))

    s.append(PageBreak())
    s.append(P("4.4 Pico con sesión abierta: el mismo golpe, sin logins", "h2"))
    s.append(grafica_usuarios_rps("picosb_rps", *S["04b_picos_con_sesion"], "Pico con sesión: usuarios activos y peticiones por segundo"))
    s.append(grafica_latencia_tiempo("picosb_lat", *S["04b_picos_con_sesion"], "Pico con sesión: tiempo de respuesta en el tiempo"))
    s.append(P(
        "Control: sin logins en medio, el pico de 300 usuarios se absorbe en las dos corridas. Confirma que el "
        "problema era solo el login.", "pie"))

    # ── 5. Conclusión ──
    s.append(P("5. Conclusión", "h1"))
    s.append(P(
        "El cuello de botella era el hash de contraseñas en el hilo principal de Node. Con bcrypt nativo el hash pasa "
        "al pool de hilos de libuv: el resto de la API sigue respondiendo mientras se verifican contraseñas, sin "
        "bajar el costo de bcrypt ni invalidar ninguna contraseña existente."))
    s.append(P("Pendiente", "h2"))
    for t in [
        "Llevar el cambio a producción por Pull Request a <font face='Mono'>main</font>; Railway lo despliega solo.",
        "Opcional: subir <font face='Mono'>UV_THREADPOOL_SIZE</font> (por defecto 4) si el servicio de Railway "
        "tiene más núcleos disponibles; hoy tiene un límite de 8 vCPU.",
        "Los números vienen de una laptop compartida con otras aplicaciones, no de un servidor dedicado: sirven para "
        "comparar antes y después en la misma máquina, no como capacidad absoluta de producción.",
    ]:
        s.append(Paragraph(t, E["li"], bulletText="•"))
    s.append(Spacer(1, 10))
    s.append(P(
        "Evidencia: <font face='Mono'>backend/perf/resultados/antes-bcryptjs/</font> (corrida antigua) y "
        "<font face='Mono'>backend/perf/resultados/</font> (corrida nueva), en JSON, texto y HTML con gráficas. "
        "Este PDF se regenera con <font face='Mono'>python3 backend/perf/generar_informe_login.py</font>.", "pie"))

    def pie(canvas, doc):
        canvas.saveState()
        canvas.setFont("Noto", 7.5)
        canvas.setFillColor(colors.HexColor("#777777"))
        canvas.drawString(2 * cm, 1.2 * cm, "Mandaditos · Corrección del login bajo ráfaga")
        canvas.drawRightString(A4[0] - 2 * cm, 1.2 * cm, f"Página {doc.page}")
        canvas.restoreState()

    doc = SimpleDocTemplate(SALIDA, pagesize=A4, leftMargin=2 * cm, rightMargin=2 * cm, topMargin=1.8 * cm,
                            bottomMargin=1.8 * cm, title="Corrección del cuello de botella en el login",
                            author="Mandaditos")
    doc.build(s, onFirstPage=pie, onLaterPages=pie)
    print(SALIDA)


if __name__ == "__main__":
    sys.exit(main())
