# SPEC — Login Mandaditos

Fuente de verdad visual: `reference/*.html` (son el diseño aprobado, con valores exactos) y `screenshots/*.png`.
Este documento resume los valores y el comportamiento. **1 px de la referencia = 1 dp.**

---

## 1. Tokens

| Uso | Valor |
|---|---|
| Naranja de marca (botón, acentos, pines, estela) | `#F15A24` |
| Naranja presionado (borde inferior del botón) | `rgba(209,74,26,.6)` (de `#D14A1A`) |
| Tinta / texto principal | `#1A1853` |
| Texto secundario | `#64748B` |
| Placeholder | `#5F6F86` |
| Links (naranja oscuro, 5.4:1 sobre blanco) | `#BD3F17` (hover `#8F2E0E`) |
| Fondo de campo | `#FFF5F0` (crema) · borde `#E6D2C7` |
| Error: texto `#9B1C2E` · borde de campo `#E0354A` · fondo de campo `#FFF5F6` · icono `#C42B3A` · aviso: borde `#F2B8C0` fondo `#FFF1F2` |
| Mar / cielo / hoja (mapa y olas) | `#087AC1` / `#39B9E8` / `#76C63F` |
| Manzanas del mapa | `#FFE6D8` `#FFDDCB` `#FFE9DD` `#FFD6C0` · parque `#DCEFC9` |

Tipografías: **Baloo 2** 800 (títulos) y **Nunito** 600/700/800 (UI). Recomendado empaquetarlas como assets (la app se usa con conexión irregular) en vez de descargarlas en runtime.

Sombras "clay":
- Hoja: `0 -10 28 rgba(26,24,83,.08)`
- Botón: `0 10 22 rgba(241,90,36,.28)` + sombra interna inferior de 5 dp `rgba(209,74,26,.6)` (tablet: `0 12 24` + 6 dp)
- Botón cargando: `0 6 14 rgba(241,90,36,.22)` + la misma interna

Regla de contraste: texto blanco sobre naranja **solo ≥ 24 sp y en negrita** (por eso el botón es 24 sp / 800).

## 2. Layout teléfono (lienzo de referencia 402 × 874)

Capas de abajo hacia arriba: **banner** (0–330) → **hoja blanca** (empieza en y=300, esquinas superiores 34) → **olas** al pie.

Hoja: padding `28 24 0`, separación vertical entre bloques 14.

| Bloque | Medidas |
|---|---|
| Título "Hola de nuevo" | Baloo 2 800, 30/34, `#1A1853` |
| Subtítulo "Entra para pedir o seguir tu mandado." | Nunito 600, 15/20, `#64748B` (gap 2 bajo el título) |
| Label ("Email", "Contraseña") | Nunito 800, 13/18, gap 6 hasta el campo |
| Campo | alto 54, radio 18, borde 1.5, icono 22 a 16 del borde izq., texto Nunito 700 **16** con padding-izq 48 |
| Ojo (mostrar contraseña) | botón 44×44, a 4 del borde derecho, radio 14 |
| Fila Recordarme / ¿Olvidaste tu contraseña? | alto 44; checkbox 20 (acento `#F15A24`), texto 14/700; link 14/800 `#BD3F17` |
| Botón "Iniciar sesión" | alto 58, pill, `#F15A24`, texto blanco 24/28 800 |
| "¿No tienes cuenta? **Regístrate**" | 15/600 `#64748B`, link 800 `#BD3F17`, alto mín. 44 |
| "📍 Paita, Piura" | 13/20 700 `#64748B`, icono pin 16 |
| Olas | `assets/waves_phone.svg` (402×64) pegadas al pie |

### Estados del campo
- **Normal**: borde `#E6D2C7`, fondo `#FFF5F0`, icono `#64748B`.
- **Foco**: borde `#F15A24`, fondo blanco, halo 4 dp `rgba(241,90,36,.16)`, icono `#F15A24`.
- **Error**: borde `#E0354A`, fondo `#FFF5F6`, icono `#C42B3A`, `aria-invalid`.
- **Deshabilitado (cargando)**: opacidad .6.

### Estados de pantalla (ver `reference/01…04`)
1. **Login** (`01_login.html`): campos vacíos con placeholders `tucorreo@gmail.com` / `Tu contraseña`.
2. **Escribiendo** (`02`): email lleno, contraseña con foco.
3. **Datos incorrectos** (`03`): ambos campos en error y, en lugar del subtítulo, un aviso (alto 38, radio 14, icono de alerta 18, texto 13.5/800 `#9B1C2E`): **"Email o contraseña incorrectos"**. Debe anunciarse a lectores de pantalla (live region / alert).
4. **Ingresando** (`04`): campos y checkbox deshabilitados, botón con spinner blanco de 26 dp girando (0.9 s) + texto **"Ingresando…"** (no clicable, `aria-busy`), y **el repartidor acelera ×2.2**.

## 3. Banner animado (la parte nueva)

Lienzo del banner: **402 × 330**, a ancho completo arriba de la pantalla.

Capas (abajo → arriba):
1. `assets/map_phone.svg` — mapa estático (fondo blanco, manzanas, 2 parques, avenida punteada, mar en la esquina sup-izq).
2. **Pulsos** (animados) bajo cada pin: elipse `#F15A24` que pasa de rx 8 / ry 3 / opacidad .45 a rx 26 / ry 10 / opacidad 0, **2.4 s**, repetida, con retrasos 0 / 0.8 / 1.6 s.
3. **Estela** del repartidor (3 trazos superpuestos, ver abajo).
4. **Pines** (`assets/pin.svg`, 28×36) con la **punta** en: `(67,172)`, `(338,176)`, `(338,256)`. Los pulsos se centran en `(67,174)`, `(338,178)`, `(338,258)`.
5. **Repartidor** (`assets/rider_top.png`).
6. **Halo blanco** detrás del logo: rect `left 96, top 24, 210×232`, gradiente radial elíptico (closest-side) blanco `.97` en 0 % → `.92` en 50 % → `0` en 100 %. Sin interacción.
7. **Logo** `assets/logo_mandaditos.png`: ancho 123 (alto proporcional ≈156) en `(139, 58)`.
8. **Tagline** "Tu mandado, en minutos": centrado a todo el ancho, `top 222`, Nunito 800 15.5/22 `#1A1853`.

Nota: la hoja blanca (y=300) tapa el borde inferior del banner; el repartidor nunca baja de y=300.

### Repartidor
- Sprite `rider_top.png` (204×384, **mira hacia arriba**), mostrado a **30×56** con anclaje en el centro. Sombra `0 3 3 rgba(26,24,83,.28)`.
- Rotación = `atan2(dy, dx)` del rumbo (ejes de pantalla, y hacia abajo) **+ 90°**.
- Rumbo: dirección entre los puntos del camino a `s−7` y `s+7`.

### Estela
Tres polilíneas que terminan en el centro del repartidor, color `#F15A24`, ancho 5, puntas y uniones redondas:

| Trazo | Largo hacia atrás | Opacidad |
|---|---|---|
| 1 | 150 px | .18 |
| 2 | 90 px | .28 |
| 3 | 40 px | .50 |

### Movimiento: recorrido ALEATORIO por las calles (no es un circuito fijo)
Grafo de calles del banner (coordenadas del lienzo 402×330):

```
Calles verticales   V = [22, 112, 205, 292, 384]
Calles horizontales H = [40, 120, 198, 272]
Cruce = (i, j) → punto (V[i], H[j]).   El cruce (0,0) NO existe (es mar).
Vecinos = 4 direcciones; solo cruces válidos.
```

Algoritmo (probado en `reference/*.html`, función `boot`):
1. Arranca en un cruce válido aleatorio y su primer vecino aleatorio.
2. **En cada cruce elige al azar la siguiente calle**: sin dar media vuelta (nunca vuelve al cruce anterior salvo que sea la única salida) y con **peso ×2 para seguir recto**.
3. Construye una polilínea con longitudes acumuladas. En una esquina (cambio de dirección) redondea: punto `a = cruce − d1·R`, curva Bézier cuadrática con control en el cruce hasta `b = cruce + d2·R` (8 pasos), **R = 13**. En recto solo añade el cruce.
4. Avanza por distancia: `s += dt · SPEED · factorVelocidad` con **SPEED = 72 px/s**, `dt` limitado a 50 ms.
5. Mantén ≥ 260 px de camino por delante (extiende eligiendo más cruces) y descarta puntos antiguos para no crecer sin límite.
6. Empieza con `s = 20`.

Velocidad: **×1** normal, **×2.2** en estado "Ingresando" (cambio suave ~400 ms).

Comportamientos obligatorios:
- Corre en bucle mientras la pantalla de login esté montada; **se detiene al entrar al panel principal** (liberar el ticker al destruir el widget).
- Se pausa si la app pasa a segundo plano o si la pantalla queda tapada por otra ruta.
- **Reducir movimiento** (ajuste de accesibilidad del sistema): repartidor quieto en `s = 60`, sin pulsos, spinner más lento (2.4 s).
- Cada vez que se construye la pantalla el recorrido es distinto (nueva semilla aleatoria).

## 4. Tablet horizontal (lienzo 1180 × 820, ver `reference/05_tablet.html`)

- **Panel izquierdo** 620 × 820 con esquinas derechas de 44: mapa grande (`assets/map_tablet.svg`, 620×820; las manzanas ya vienen expandidas porque `flutter_svg` no soporta `<pattern>`), halo, logo, tagline y olas (`assets/waves_tablet.svg`, 620×80, al pie).
  - Halo: `left 140, top 60, 340×460`. Logo: ancho **230** en `(195,130)`. Tagline: `top 442`, 20/28 800.
  - Pines (punta): `(130,272)`, `(490,392)`, `(490,632)`; el pin se dibuja a **×1.21** (≈34×44); pulsos en `y+2` con rx 10→32, ry 4→12.
  - Repartidor **38×71**, estela ancho **7**, largos 200 / 120 / 55, rumbo con `s±9`.
  - Grafo: `V = [70,190,310,430,550]`, `H = [60,180,300,420,540,660]`, cruce (0,0) = mar (excluido), **R = 18**, **SPEED = 96**, lookahead 340, `s` inicial 28.
- **Panel derecho** 560 de ancho, columna de **400** centrada vertical y horizontalmente. Título 36/40, subtítulo 16/22, labels 14/20, campos alto **58** radio 20 texto 17 (icono a 18, padding-izq 52), fila Recordarme 15 px, botón alto **62**, "¿No tienes cuenta?" 16, "Paita, Piura" 13.

## 5. Adaptación a otros tamaños

- **Teléfono** (ancho < 600 dp): `escala = ancho / 402` aplicada **uniformemente** al lienzo del banner (alto del banner = 330·escala; la hoja arranca en 300·escala). La hoja y sus campos NO se escalan (dp reales).
- **Ancho 600–839 dp** (tablet vertical): layout de teléfono con ancho máximo 480 centrado, fondo crema `#FFF5F0`.
- **Ancho ≥ 840 dp** (tablet horizontal): layout de tablet. Panel izquierdo ≈ 53 % del ancho, derecho 47 %. Mapa con escala uniforme tipo *cover* centrada; **descarta del grafo los cruces que queden fuera del área visible** (margen 24 dp) — el resto sigue siendo una grilla conexa.
- La pantalla completa es **scrolleable** (banner incluido): con teclado abierto el contenido sube y los campos quedan visibles. Las olas van al pie del contenido, sin tapar ni interceptar toques (reserva ≥ 64 dp de padding inferior).
- Texto del sistema hasta 130 %: nada debe desbordarse.

## 6. Accesibilidad

- Zonas táctiles ≥ 44 dp (en Android usar 48 dp aunque el dibujo sea de 44).
- Etiqueta del ojo: "Mostrar contraseña" / "Ocultar contraseña".
- Aviso de error con live region; foco al primer campo con error.
- Banner decorativo (mapa, pines, estela, repartidor) excluido del árbol semántico; el logo con etiqueta "Mandaditos".
- Teclado: email → `next`, contraseña → `done` y envía; `autofillHints` de email/contraseña.
- Orden de foco: email → contraseña → ojo → Recordarme → ¿Olvidaste…? → Iniciar sesión → Regístrate.

## 7. Textos (es-PE)

Hola de nuevo · Entra para pedir o seguir tu mandado. · Email · tucorreo@gmail.com · Contraseña · Tu contraseña · Mostrar contraseña · Recordarme · ¿Olvidaste tu contraseña? · Iniciar sesión · Ingresando… · Email o contraseña incorrectos · ¿No tienes cuenta? · Regístrate · Paita, Piura · Tu mandado, en minutos
