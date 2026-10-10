#!/usr/bin/env python3
"""
MANDADITOS SAC - Tabla de casos de prueba funcionales a partir del log de k6.

07_funcional.js deja una línea `CASO {json}` por caso. Esto las junta en
docs/apf2/casos_funcionales.md, con el resultado obtenido en la corrida.

    python3 perf/apf2_casos.py        (desde backend/)
"""
import json
import os
import re
from datetime import datetime

AQUI = os.path.dirname(os.path.abspath(__file__))
LOG = os.path.join(AQUI, "resultados", "07_funcional.log")
SALIDA = os.path.abspath(os.path.join(AQUI, "..", "..", "docs", "apf2", "casos_funcionales.md"))


def main():
    casos = []
    with open(LOG, encoding="utf-8") as f:
        for linea in f:
            m = re.search(r'msg="CASO (.*)" source=console', linea)
            if m:
                casos.append(json.loads(json.loads(f'"{m.group(1)}"')))
    ok = sum(1 for c in casos if c["ok"])
    fecha = datetime.fromtimestamp(os.path.getmtime(LOG)).strftime("%Y-%m-%d %H:%M")
    out = [
        "# Casos de prueba funcionales",
        "",
        f"Ejecutados el {fecha} con `backend/perf/escenarios/07_funcional.js` contra el backend de pruebas "
        "(mismo build que producción, base aislada `mandaditos_k6`). Cada caso corre en orden y deja el estado "
        "que necesita el siguiente: es el recorrido real de un mandado de punta a punta.",
        "",
        f"**Resultado: {ok} de {len(casos)} casos aprobados.**",
        "",
        "| ID | Módulo | Caso | Resultado esperado | Resultado obtenido | Tiempo | Estado |",
        "|---|---|---|---|---|---:|---|",
    ]
    for c in casos:
        out.append(
            f"| {c['id']} | {c['modulo']} | {c['descripcion']} | {c['esperado']} | {c['obtenido']} | "
            f"{c['ms']} ms | {'Aprobado' if c['ok'] else '**Fallido**'} |")
    resumen = {}
    for c in casos:
        r = resumen.setdefault(c["modulo"], [0, 0])
        r[0] += 1
        r[1] += 1 if c["ok"] else 0
    out += ["", "## Por módulo", "", "| Módulo | Casos | Aprobados |", "|---|---:|---:|"]
    for mod, (n, a) in resumen.items():
        out.append(f"| {mod} | {n} | {a} |")
    with open(SALIDA, "w", encoding="utf-8") as f:
        f.write("\n".join(out) + "\n")
    print(SALIDA, f"{ok}/{len(casos)}")


if __name__ == "__main__":
    main()
