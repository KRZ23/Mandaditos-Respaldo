
# Guía de UI/CSS: Migración a Navegación por Paneles (Bottom Sheets)

Para eliminar el "scroll infinito" de tu formulario actual y lograr la experiencia del video, el secreto no está solo en el CSS, sino en un patrón de diseño llamado **Progressive Disclosure** (Divulgación progresiva). 

En lugar de mostrar todos los campos de entrada a la vez (lo que genera el scroll), la pantalla principal solo muestra un **resumen interactivo**. Cada sección del resumen actúa como un botón que abre un modal o panel específico.

A continuación, se detalla la estructura CSS y de componentes (orientada a React + Tailwind CSS) para lograr este comportamiento.

## 1. La Arquitectura Base (Sin Scroll)

El contenedor principal (`body` o `main`) debe tener el tamaño exacto de la pantalla y ocultar cualquier desbordamiento. El mapa va al fondo, y la interfaz flota encima.

```jsx
// Contenedor principal de la página
<div className="relative w-full h-screen overflow-hidden bg-gray-100">
  
  {/* Capa 1: El Mapa (Fondo fijo) */}
  <div className="absolute inset-0 z-0">
    <MapComponent /> 
  </div>

  {/* Capa 2: Controles flotantes del mapa (Ej. botón de ubicación) */}
  <button className="absolute bottom-[350px] right-4 z-10 bg-white p-3 rounded-full shadow-md">
    <IconLocation />
  </button>

  {/* Capa 3: Bottom Sheet (El panel principal) */}
  <div className="absolute bottom-0 w-full bg-white rounded-t-3xl shadow-[0_-10px_20px_rgba(0,0,0,0.1)] z-20 flex flex-col max-h-[90vh]">
    {/* Contenido del panel */}
  </div>

</div>
```

## 2. Los "Botones de Resumen" (Reemplazando el Scroll)

En tu sistema actual, probablemente tienes el formulario de origen, destino y detalles uno debajo del otro. En el video, esto se reemplaza por una lista de "botones de menú". 

**Estructura CSS de cada botón (Item del panel):**
- Deben ocupar todo el ancho (`w-full`).
- Contenido alineado a los extremos (`flex justify-between items-center`).
- Un separador sutil (`border-b`).
- Espaciado generoso para que sea fácil de tocar (`p-4` o `p-5`).

```jsx
// Ejemplo de un botón de resumen (Ej. Detalles de la solicitud)
<button 
  onClick={() => openModal('detalles')}
  className="w-full flex items-center justify-between p-5 border-b border-gray-100 bg-white hover:bg-gray-50 transition-colors"
>
  <div className="flex items-center gap-3">
    <IconBox className="text-gray-400" /> {/* Icono a la izquierda */}
    <div className="text-left">
      {/* Si hay datos, se muestran. Si no, texto genérico */}
      <p className="font-semibold text-gray-900 text-base">Detalles de la solicitud</p>
      <p className="text-sm text-gray-500">Alimentos, Ropa...</p> 
    </div>
  </div>
  <IconChevronRight className="text-gray-400" /> {/* Flecha indicadora */}
</button>
```

## 3. Modales y Paneles Deslizables (El detalle de la acción)

Cuando el usuario hace clic en uno de los botones anteriores (por ejemplo, "Detalles de la solicitud"), en lugar de hacer scroll, **deslizas un nuevo panel sobre el actual**.

**Características CSS del Modal (00:41 del video):**
- Ocupa gran parte de la pantalla pero deja ver el fondo o tiene un *backdrop* oscuro (`bg-black/50`).
- Fondo blanco puro, bordes superiores redondeados (`rounded-t-2xl`).
- Contiene su propio botón de "Guardar" fijo en la parte inferior.

```jsx
// Contenedor del Modal de Detalles
<div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-sm animate-fade-in">
  
  {/* Tarjeta del Modal que sube desde abajo */}
  <div className="w-full bg-white rounded-t-3xl max-h-[85vh] flex flex-col animate-slide-up">
    
    {/* Header del modal fijo */}
    <div className="p-4 flex justify-between items-center border-b sticky top-0 bg-white z-10">
      <h2 className="text-lg font-bold">Detalles de la solicitud</h2>
      <button className="bg-gray-100 p-2 rounded-full"><IconClose /></button>
    </div>

    {/* Zona escroleable SOLO dentro del modal */}
    <div className="overflow-y-auto p-4 flex-1">
      {/* Aquí van los inputs, chips, textareas */}
    </div>

    {/* Footer fijo con botón de acción */}
    <div className="p-4 border-t sticky bottom-0 bg-white shadow-[0_-5px_10px_rgba(0,0,0,0.05)]">
      <button className="w-full bg-[#CCFF00] text-black font-bold py-4 rounded-xl text-lg">
        Guardar
      </button>
    </div>

  </div>
</div>
```

## 4. Elementos UI Específicos del Video

### A. Los "Chips" (Selección Múltiple - 01:03)
Para seleccionar "Ropa", "Documentos", no usan un `<select>` tradicional, usan *Chips*. Son mucho más amigables para móvil y ahorran espacio vertical.

**CSS clave:** `display: inline-flex`, `border-radius: 9999px` (píldora).
```jsx
<div className="flex flex-wrap gap-2 mt-2">
  <button className="px-4 py-2 rounded-full border border-gray-300 text-sm font-medium bg-white hover:bg-gray-50 flex items-center gap-1">
    <IconPlus size={14} /> Ropa
  </button>
  <button className="px-4 py-2 rounded-full text-sm font-medium bg-[#CCFF00] text-black flex items-center gap-1 border border-transparent">
    <IconCheck size={14} /> Documentos (Seleccionado)
  </button>
</div>
```

### B. Input de Precio Gigante (01:12)
Para la oferta de precio, el input no tiene bordes y usa una fuente enorme. Es el centro de atención.

**CSS clave:** `outline: none`, `text-align: center`, tipografía muy grande.
```jsx
<div className="flex items-center justify-center my-6">
  <span className="text-4xl font-bold text-gray-900 mr-1">S/</span>
  <input 
    type="number" 
    placeholder="10"
    className="text-6xl font-bold text-gray-900 bg-transparent outline-none w-32 text-left placeholder-gray-300"
  />
</div>
```

### C. El Botón Flotante Principal (CTA - Call To Action)
El botón verde fluorescente de "Buscar un repartidor". Nunca se pierde de vista porque no está al final de un scroll; está **anclado** a la parte inferior del panel principal.

```jsx
// En el contenedor padre (Bottom Sheet principal)
<div className="p-4 bg-white border-t mt-auto">
  <button className="w-full bg-[#CCFF00] text-black font-bold text-lg py-4 rounded-xl shadow-sm transition-transform active:scale-95 flex flex-col items-center justify-center leading-tight">
    <span>Buscar un repartidor</span>
    <span className="text-xs font-normal opacity-80">desde S/ 3.20</span>
  </button>
</div>
```

## Resumen de la Estrategia CSS

1. **Evitar `height: auto` en el body:** Usa `height: 100vh` y `overflow: hidden` en el layout principal.
2. **Delegar el scroll:** El único lugar donde debe existir `overflow-y: auto` es dentro del contenido de los modales superpuestos, nunca en la pantalla base.
3. **Botones expansivos:** Usa Flexbox (`flex`, `justify-between`, `items-center`) para que cada opción del resumen actúe como un botón grande y tocable.
4. **Posicionamiento Sticky/Absolute:** Asegúrate de que los botones de "Guardar" o "Buscar" estén en contenedores con `position: sticky; bottom: 0;` o anclados al fondo de sus respectivos modales para que el usuario no tenga que buscarlos.
