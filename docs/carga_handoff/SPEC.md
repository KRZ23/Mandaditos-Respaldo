# SPEC — Pantalla de carga Mandaditos

Fuente de verdad visual: `reference/*.html` (diseño aprobado, valores exactos; todo el movimiento es CSS) y `screenshots/*.png`.
**1 px de la referencia = 1 dp.** Lienzos de referencia: teléfono 402 × 874 · tablet 1180 × 820.

Pantallas incluidas (la antigua "overlay sobre contenido" **se descartó**: la app ya usa skeletons para eso):

| # | Archivo | Qué es |
|---|---|---|
| 1 | `reference/01_cargando.html` | Carga normal (teléfono) |
| 2 | `reference/02_tarda_mas.html` | La carga tarda más de lo normal → mensaje + "Reintentar" |
| 3 | `reference/03_tablet.html` | Carga normal en tablet horizontal |

---

## 1. Concepto

Vista cenital de una calle que **baja sin parar** mientras la moto del repartidor **avanza hacia arriba** en el centro: se siente "en camino". Manzanas, parques, pines y colores salen del mapa del login. Sobre ella: logo arriba, y abajo el texto "Cargando" con frases que rotan y tres puntos que pulsan. Olas azules al pie.

## 2. Tokens

| Uso | Valor |
|---|---|
| Naranja de marca (rayitas, puntos, pines, borde del botón) | `#F15A24` |
| Tinta / título | `#1A1853` |
| Texto secundario | `#64748B` (4.76:1 sobre blanco) |
| Texto del botón "Reintentar" | `#BD3F17` (5.4:1) |
| Calle / cruces | `#FFE9DD` · bordes de calle `#FFD3BD` · rayas y cebra `#FFFFFF` |
| Manzanas | `#FFE6D8` `#FFDDCB` `#FFE9DD` `#FFD6C0` · parque `#DCEFC9` · árbol `#76C63F` @ .65 |
| Mar / cielo (olas) | `#087AC1` / `#39B9E8` @ .45 |

Fuentes: **Baloo 2** 800 (título) y **Nunito** 600/800. Recomendado empaquetarlas como assets de la app (conexión irregular).

## 3. Capas (de abajo hacia arriba) — teléfono

1. **Calle en scroll**: `assets/street_tile_phone@3x.png` (o el `.svg`), tile de **402 × 400 dp**, se repite en vertical y se **desplaza hacia abajo**: `offsetY = (t · v) mod 400`, con `v = 400/3.4 ≈ 117.6 dp/s` (estado lento: `400/7.4 ≈ 54 dp/s`). El tile es sin costura vertical.
2. **Desvanecido superior**: rect `0,0 → 402×300`, degradado vertical blanco `#FFF` 100 % → `.96` al 55 % → `0` al 100 %.
3. **Desvanecido inferior**: rect `y=540, 402×334`, degradado vertical transparente → blanco sólido al 24 % de su alto (y≈620) y blanco hasta abajo. (Estado lento: `y=520, alto 354`, blanco al 22 %.)
4. **Logo** `assets/logo_mandaditos.png`: ancho 112 (alto ≈142) en `(145, 64)`.
5. **Repartidor** (grupo de 38 × 71) en `(182, 394)`:
   - sprite `assets/rider_top.png` (mira hacia **arriba**), sombra `0 4 4 rgba(26,24,83,.28)`;
   - **oscilación**: desplazamiento horizontal −3 ↔ +3 dp y giro −1.2° ↔ +1.2°, periodo 2.2 s, ease-in-out (lento: 3.6 s);
   - **3 rayitas de velocidad** detrás (debajo del sprite): barras de 3 × 34 dp, radio 2, `#F15A24`, en `x = 9, 17.5, 26` (relativo al grupo), `top = 76`; cada una recorre `translateY −14 → 54` con opacidad `0 → .5 (al 25 %) → 0`, periodo 0.9 s lineal, retrasos 0 / 0.3 / 0.6 s (lento: periodo 1.8 s, retrasos 0 / 0.6 / 1.2 s).
6. **Bloque de texto** (centrado, `top = 632`): 
   - Título **"Cargando"**: Baloo 2 800, 32/36, `#1A1853`.
   - Separación 8, y una línea de 22 dp de alto con **3 frases** superpuestas (Nunito 600, 16/22, `#64748B`): *"Calentando motores…"*, *"Revisando las calles de Paita…"*, *"Ya casi llegamos…"*. Ciclo de 7.2 s; la frase `k` arranca en `k·2.4 s` y se ve ~2.2 s. Curva por frase (u = fase 0–1 del ciclo): opacidad 0→1 y subida de +6→0 dp en u 0–.05; fija hasta .30; salida 1→0 y 0→−6 dp en .30–.36; invisible el resto.
7. **Puntos** (`top = 726`, centrados, 3 círculos de 11 dp, separación 10, `#F15A24`): periodo 1.2 s ease-in-out, retrasos 0 / .15 / .30 s; escala `.55 → 1 (a 40 %) → .55 (a 80 %)` y opacidad `.35 → 1 → .35`.
8. **Olas** `assets/waves_phone.svg` (402 × 64) pegadas al borde inferior.

### Estado 2 — "Tarda más de lo normal" (teléfono)
Igual que arriba, con estas diferencias: calle y moto más lentas (valores "lento"), **sin** frases ni puntos, y el bloque de texto es:
- Contenedor `left 51, top 596, ancho 300`, centrado, separación 10.
- Título: Baloo 2 800, **27/31**, `#1A1853`, balanceado: **"Esto está tardando más de lo normal"**.
- Texto: Nunito 600, 16/22, `#64748B`: **"Revisa tu conexión. Seguimos intentando."**
- Botón **"Reintentar"** en `(89, 722)`, **224 × 54**, píldora, fondo blanco, borde 2 `#F15A24`, texto Nunito 800 20/24 `#BD3F17`, icono de refrescar de 22 dp a la izquierda (trazo 2.4). Hover/presionado: fondo `#FFF5F0`. Zona táctil real ≥ 48 dp.

### Estado 3 — Tablet horizontal (≥ 840 dp de ancho)
- Calle: `assets/street_tile_tablet@2x.png`, tile **1180 × 480**, velocidad `480/3.4 ≈ 141 dp/s`; la calle está centrada (x = 590, ancho 120).
- Desvanecidos: superior `0→340`; inferior `y=500, alto 320`, blanco al 30 %.
- Logo: ancho 150 en `(515, 52)`. Moto: **52 × 97** en `(564, 347)`, oscilación ±4 dp / ±1.2°, rayitas de 4 × 46 en `x = 12, 24, 36`, `top = 104`, recorrido `−18 → 74`.
- Texto en `top = 612`: título 40/44, frases 20/28, separación 10. Puntos de 13 dp en `top = 722`, separación 12. Olas `assets/waves_tablet.svg` (1180 × 80).

## 4. Adaptación a otros tamaños

- **Fondo (calle)**: escala uniforme *cover* centrada horizontalmente (teléfono: `ancho/402`; tablet: `max(ancho/1180, alto/820)`), repetido en vertical. La calle central siempre queda en el centro de la pantalla.
- **Primer plano** (logo, moto, textos, puntos, botón, olas): tamaños en dp de la referencia, centrados, con posiciones verticales proporcionales al alto de la referencia (teléfono: logo 7.3 %, centro de la moto 49 %, título 72 %, puntos 83 %; tablet: 6.3 %, 48 %, 74.6 %, 88 %). Garantiza que nada se solape en pantallas bajas o altas.
- Ancho 600–839 dp: layout de teléfono con ancho máx. 480 centrado.
- Respeta safe areas (notch, barra de gestos).

## 5. Movimiento: un solo reloj

Usa **un único `Ticker`** que entrega `t` (segundos) y deriva todo con funciones puras (fácil de probar y de pausar):

```
road   = (t * v) mod tileH                       // v según estado y dispositivo
sway   = -A * cos(2π t / T)                      // A = 3 dp (tablet 4), T = 2.2 s (lento 3.6)
tilt   = -1.2° * cos(2π t / T)
streak_i: p = ((t - d_i) mod P) / P  (t >= d_i)  // P = 0.9 s (lento 1.8)
          y = lerp(-14, 54, p); op = p<.25 ? lerp(0,.5,p/.25) : lerp(.5,0,(p-.25)/.75)
dot_i:    q = ((t - d_i) mod 1.2) / 1.2          // scale/opacity por tramos 0-.4 sube, .4-.8 baja, .8-1 reposo
phrase_k: u = ((t - 2.4k) mod 7.2) / 7.2  (t >= 2.4k)   // opacidad/offset por tramos del §3, punto 6
```

- Dibuja en **un solo `CustomPainter`** con `repaint:` a un notificador (nada de `setState` por frame) dentro de un `RepaintBoundary`. Decodifica los PNG una sola vez.
- Pausa el reloj si la app va a segundo plano o si la ruta queda tapada.
- **Reducir movimiento** (ajuste del sistema): calle quieta, moto centrada sin oscilar, rayitas fijas a 0.3 de opacidad, solo la primera frase, puntos fijos a 0.7. El mensaje "tarda más" y el botón siguen funcionando.

## 6. Accesibilidad

- Todo el decorado (calle, moto, rayitas, logo, puntos) fuera del árbol semántico; el contenedor de texto es una *live region*: se anuncia "Cargando" y, en el estado lento, "Esto está tardando más de lo normal. Revisa tu conexión. Seguimos intentando."
- Las frases rotativas son decorativas (no se anuncian cada una).
- "Reintentar" es un botón real, enfocable, ≥ 48 dp, con etiqueta "Reintentar".
- Contrastes de la tabla de tokens (texto ≥ 4.5:1; botón blanco/naranja no se usa para texto pequeño).

## 7. Textos (es-PE)

Cargando · Calentando motores… · Revisando las calles de Paita… · Ya casi llegamos… · Esto está tardando más de lo normal · Revisa tu conexión. Seguimos intentando. · Reintentar
