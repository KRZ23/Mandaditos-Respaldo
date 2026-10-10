#!/usr/bin/env python3
"""
MANDADITOS SAC - Inventario de endpoints con su control de acceso, leído del código.

Recorre src/routes/*.ts y, por cada `router.<método>(ruta, ...middlewares, handler)`,
anota qué guardas tiene delante: sesión (`requireAuth`), rol (`requireRole`),
pertenencia a un comercio (`requireMerchantMember` / `requireMerchantOwner`) y
los `router.use(prefijo, ...)` que la cubren. Marca además si el handler responde
403 por su cuenta: es la comprobación de propiedad (el pedido es tuyo, eres el
repartidor asignado).

    python3 scripts/apf2/inventario_rutas.py        (desde backend/)

Salida: docs/apf2/inventario_endpoints.md
"""
import os
import re

AQUI = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.abspath(os.path.join(AQUI, "..", "..", "src"))
SALIDA = os.path.abspath(os.path.join(AQUI, "..", "..", "..", "docs", "apf2", "inventario_endpoints.md"))

# Prefijos con que index.ts monta algunos routers (app.use('/prefijo', router)).
MONTAJE = {"adminShifts": "/admin/driver-shifts", "driverShifts": "/driver/shifts", "adminMerchants": "/admin"}

RUTA = re.compile(r"router\.(get|post|put|patch|delete)\(\s*'([^']+)'\s*,(.*?)(?:async\s*\(|\(\s*req|\(_req)", re.S)
USO = re.compile(r"router\.use\(\s*(?:'([^']+)'\s*,)?(.*?)\)\s*;?\s*\n", re.S)


def guardas(texto):
    g = []
    if "requireAuth" in texto:
        g.append("auth")
    for roles in re.findall(r"requireRole\(([^)]*)\)", texto):
        g.append("rol:" + "/".join(r.strip(" '\"") for r in roles.split(",")))
    if "requireMerchantOwner" in texto:
        g.append("comercio:OWNER")
    elif "requireMerchantMember" in texto:
        g.append("comercio:miembro")
    return g


def main():
    filas = []
    for archivo in sorted(os.listdir(os.path.join(SRC, "routes"))):
        if not archivo.endswith(".ts"):
            continue
        nombre = archivo[:-3]
        codigo = open(os.path.join(SRC, "routes", archivo), encoding="utf-8").read()
        base = MONTAJE.get(nombre, "")
        usos = []
        for m in USO.finditer(codigo):
            if "require" in m.group(2):
                usos.append((m.start(), m.group(1) or "", guardas(m.group(2))))
        posiciones = [m.start() for m in RUTA.finditer(codigo)] + [len(codigo)]
        for i, m in enumerate(RUTA.finditer(codigo)):
            metodo, ruta, medio = m.group(1).upper(), m.group(2), m.group(3)
            g = guardas(medio)
            for pos, prefijo, gu in usos:
                if pos < m.start() and (not prefijo or (ruta.startswith(prefijo) if not base else True)):
                    g = gu + [x for x in g if x not in gu]
            cuerpo = codigo[m.end():posiciones[i + 1]]
            propiedad = bool(re.search(r"status\(403\)", cuerpo))
            ruta_completa = (base + ruta) if ruta != "/" else (base or "/")
            filas.append((ruta_completa, metodo, nombre, g, propiedad))

    def acceso(g):
        if not g:
            return "Público"
        roles = [x[4:] for x in g if x.startswith("rol:")]
        com = [x for x in g if x.startswith("comercio:")]
        if roles:
            return " / ".join(roles)
        if com:
            return "MERCHANT (OWNER)" if "comercio:OWNER" in com else "MERCHANT (miembro)"
        return "Cualquier usuario con sesión"

    out = [
        "# Inventario de endpoints y control de acceso",
        "",
        "Generado desde `backend/src/routes/*.ts` con `backend/scripts/apf2/inventario_rutas.py`.",
        "",
        "- **Acceso**: quién puede llamar al endpoint según las guardas que tiene delante "
        "(`requireAuth`, `requireRole`, `requireMerchantMember/Owner`).",
        "- **403 en el handler**: además de las guardas, el handler rechaza con 403 según el recurso o la cuenta: "
        "pedido de otro cliente, repartidor no asignado, cuenta suspendida, etc.",
        "- `GET /health` (monitoreo, público) se define en `index.ts` y no aparece en la tabla.",
        "",
        f"Total: **{len(filas)} endpoints**, "
        f"{sum(1 for f in filas if not f[3])} públicos, "
        f"{sum(1 for f in filas if any(x.startswith('rol:') for x in f[3]))} con rol exigido, "
        f"{sum(1 for f in filas if f[4])} con 403 adicional en el handler.",
        "",
        "| Método | Ruta | Acceso | 403 en el handler | Archivo |",
        "|---|---|---|---|---|",
    ]
    for ruta, metodo, nombre, g, prop in sorted(filas):
        out.append(f"| {metodo} | `{ruta}` | {acceso(g)} | {'sí' if prop else ''} | `{nombre}.ts` |")
    os.makedirs(os.path.dirname(SALIDA), exist_ok=True)
    with open(SALIDA, "w", encoding="utf-8") as f:
        f.write("\n".join(out) + "\n")
    print(SALIDA, len(filas), "endpoints")


if __name__ == "__main__":
    main()
