#!/usr/bin/env python3
"""
MANDADITOS SAC - Modelo entidad-relación y diccionario de datos, leídos de la base.

No se dibuja a mano: tablas, columnas, claves y relaciones salen del catálogo
de Postgres. Por defecto lee la copia local de producción (`railway` en
mandaditos-pg-local), que tiene la misma estructura que Railway. Solo lecturas.

    python3 scripts/apf2/generar_er.py [base]        (desde backend/)

Salida en docs/apf2/er/: un .mmd y un .png por dominio, y diccionario_datos.md.
Los .png necesitan mermaid-cli (npx -y @mermaid-js/mermaid-cli).
"""
import csv
import io
import os
import subprocess
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
BACKEND = os.path.abspath(os.path.join(AQUI, "..", ".."))
SALIDA = os.path.abspath(os.path.join(BACKEND, "..", "docs", "apf2", "er"))
BASE = sys.argv[1] if len(sys.argv) > 1 else "railway"

DOMINIOS = {
    "1_mandados": (
        "Mandados: usuarios, pedidos, entregas, ofertas y pagos",
        ["users", "orders", "deliveries", "order_bids", "payments", "driver_reviews", "driver_documents",
         "order_messages", "order_attachments", "driver_gps_track", "driver_gps_history", "push_tokens",
         "refresh_tokens", "password_resets", "email_verifications"],
    ),
    "2_courier": (
        "Courier: comercios, carta y pedidos de comercio",
        ["merchants", "merchant_users", "merchant_hours", "merchant_documents", "menu_categories", "menu_items",
         "menu_option_groups", "menu_options", "menu_promotions", "promo_redemptions", "merchant_orders",
         "merchant_order_items", "merchant_charges", "merchant_reviews", "merchant_incidents", "refunds",
         "orders", "users"],
    ),
    "3_administracion": (
        "Administración, cumplimiento y auditoría",
        ["users", "orders", "admin_audit", "order_audit", "claims", "claim_attachments", "claim_codes",
         "account_deletion_requests", "driver_shift_subscriptions", "sanction_log", "chat_reports",
         "user_blocks", "payment_events"],
    ),
    "4_data_warehouse": (
        "Data warehouse: modelo estrella de pedidos",
        ["fact_pedidos", "dim_usuarios", "dim_tiempo", "dim_ubicaciones", "dim_estados_pedido",
         "dim_estados_pago", "dim_categorias_encargo", "dim_motivos_cancelacion", "dim_merchant",
         "dim_menu_item"],
    ),
}
# Columnas que no son clave pero se muestran: cap por tabla para que entre en una lámina.
EXTRA_POR_TABLA = 5


def leer_env():
    env = dict(os.environ)
    with open(os.path.join(BACKEND, ".env.docker")) as f:
        for l in f:
            l = l.strip()
            if l and not l.startswith("#") and "=" in l:
                k, v = l.split("=", 1)
                env[k] = v
    env["PGPASSWORD"] = env["POSTGRES_PASSWORD"]
    return env


def consulta(sql):
    env = leer_env()
    r = subprocess.run(
        ["psql", "-h", env["PGHOST"], "-p", env["PGPORT"], "-U", env["POSTGRES_USER"], "-d", BASE,
         "--csv", "-c", sql],
        env=env, capture_output=True, text=True, check=True)
    return list(csv.DictReader(io.StringIO(r.stdout)))


def tipo_corto(t):
    return {
        "character varying": "varchar", "timestamp with time zone": "timestamptz",
        "timestamp without time zone": "timestamp", "double precision": "float",
        "USER-DEFINED": "custom", "ARRAY": "array",
    }.get(t, t).replace(" ", "_")


def main():
    columnas = consulta("""
        select table_name, column_name, data_type, is_nullable, ordinal_position::int as pos,
               coalesce(col_description(format('public.%I', table_name)::regclass, ordinal_position), '') as comentario
          from information_schema.columns c
          join pg_class k on k.relname = c.table_name and k.relkind = 'r'
          join pg_namespace n on n.oid = k.relnamespace and n.nspname = 'public'
         where table_schema = 'public' order by table_name, ordinal_position""")
    pks = {(r["tabla"], r["col"]) for r in consulta("""
        select conrelid::regclass::text as tabla, a.attname as col from pg_constraint co
          join pg_attribute a on a.attrelid = co.conrelid and a.attnum = any(co.conkey)
         where contype = 'p' and connamespace = 'public'::regnamespace""")}
    uks = {(r["tabla"], r["col"]) for r in consulta("""
        select conrelid::regclass::text as tabla, a.attname as col from pg_constraint co
          join pg_attribute a on a.attrelid = co.conrelid and a.attnum = co.conkey[1]
         where contype = 'u' and array_length(co.conkey, 1) = 1 and connamespace = 'public'::regnamespace""")}
    fks = consulta("""
        select conrelid::regclass::text as tabla, a.attname as col, confrelid::regclass::text as ref,
               a.attnotnull as obligatoria
          from pg_constraint co join pg_attribute a on a.attrelid = co.conrelid and a.attnum = co.conkey[1]
         where contype = 'f' and connamespace = 'public'::regnamespace order by 1, 2""")
    unicas_fk = {(r["tabla"], r["col"]) for r in consulta("""
        select conrelid::regclass::text as tabla, a.attname as col from pg_constraint co
          join pg_attribute a on a.attrelid = co.conrelid and a.attnum = co.conkey[1]
         where contype in ('u','p') and array_length(co.conkey, 1) = 1 and connamespace = 'public'::regnamespace""")}
    filas = {r["tabla"]: r["filas"] for r in consulta("""
        select relname as tabla, greatest(reltuples, 0)::bigint as filas from pg_class c
          join pg_namespace n on n.oid = c.relnamespace where nspname = 'public' and relkind = 'r'""")}

    por_tabla = {}
    for c in columnas:
        por_tabla.setdefault(c["table_name"], []).append(c)
    fk_cols = {(f["tabla"], f["col"]) for f in fks}

    os.makedirs(SALIDA, exist_ok=True)
    for clave, (titulo, tablas) in DOMINIOS.items():
        conj = set(tablas)
        lineas = ["---", f"title: \"{titulo}\"", "---", "erDiagram"]
        for f in fks:
            if f["tabla"] in conj and f["ref"] in conj:
                # 1:1 si la FK además es única; si no, 1:N. Opcional si la FK admite NULL.
                lado_hijo = "|o" if (f["tabla"], f["col"]) in unicas_fk else "o{"
                lado_padre = "||" if f["obligatoria"] == "t" else "|o"
                lineas.append(f'    {f["ref"]} {lado_padre}--{lado_hijo} {f["tabla"]} : "{f["col"]}"')
        for t in tablas:
            cols = por_tabla.get(t, [])
            if not cols:
                continue
            lineas.append(f"    {t} {{")
            extra = 0
            for c in cols:
                k = (t, c["column_name"])
                marcas = [m for m, ok in (("PK", k in pks), ("FK", k in fk_cols), ("UK", k in uks)) if ok]
                if not marcas:
                    if extra >= EXTRA_POR_TABLA:
                        continue
                    extra += 1
                lineas.append(f'        {tipo_corto(c["data_type"])} {c["column_name"]} {",".join(marcas)}'.rstrip())
            lineas.append("    }")
        ruta = os.path.join(SALIDA, f"er_{clave}.mmd")
        with open(ruta, "w") as fh:
            fh.write("\n".join(lineas) + "\n")
        print("mmd", ruta)

    # Diccionario de datos: TODAS las columnas, con el comentario de la base si lo hay.
    dd = ["# Diccionario de datos", "",
          f"Generado desde la base `{BASE}` (estructura de producción) con `backend/scripts/apf2/generar_er.py`.",
          f"{len(por_tabla)} tablas en el esquema `public`. Filas: estimación de Postgres (`reltuples`).", ""]
    for t in sorted(por_tabla):
        dd.append(f"## `{t}` — {filas.get(t, '?')} filas")
        dd.append("")
        dd.append("| Columna | Tipo | Nulo | Clave | Comentario |")
        dd.append("|---|---|---|---|---|")
        for c in por_tabla[t]:
            k = (t, c["column_name"])
            ref = next((f["ref"] for f in fks if f["tabla"] == t and f["col"] == c["column_name"]), None)
            claves = " ".join(m for m, ok in (("PK", k in pks), (f"FK→{ref}" if ref else "", bool(ref)), ("UK", k in uks)) if ok)
            com = c["comentario"].replace("\n", " ").replace("|", "/")[:160]
            dd.append(f"| `{c['column_name']}` | {c['data_type']} | {'sí' if c['is_nullable'] == 'YES' else 'no'} | {claves} | {com} |")
        dd.append("")
    with open(os.path.join(SALIDA, "diccionario_datos.md"), "w") as fh:
        fh.write("\n".join(dd))
    print("diccionario", len(por_tabla), "tablas")


if __name__ == "__main__":
    main()
