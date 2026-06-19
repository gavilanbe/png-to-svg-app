# 🖼️➡️📐 Raster → Vector (PNG to SVG)

> Conversor de imágenes raster (PNG/JPG) a vectores SVG, 100% en el navegador.

## ✨ Características

- 🎨 Conversión **raster → vector** sin servidor: todo ocurre en tu navegador.
- 🧩 Presets listos: Lineart B&N, Logo, Ilustración y más.
- ⚙️ Motores de trazado: **potrace** e **imagetracer**.
- 🧠 Preprocesado de calidad: filtro bilateral y cuantización de color en espacio Lab.
- 🧵 Trazado en un **Web Worker**, con barra de progreso (UI siempre fluida).
- 📋 Pega con `⌘V` o arrastra y suelta varias imágenes a la vez.
- 🔍 Comparador antes/después del resultado.

## 🚀 Cómo ejecutar

No necesita build ni dependencias. Sirve la carpeta con cualquier servidor estático:

```bash
# opción 1
python3 -m http.server 8000

# opción 2
npx serve .
```

Luego abre `http://localhost:8000`.

## 🛠️ Tecnología

- 🟨 JavaScript (vanilla, sin framework)
- 🧵 Web Workers
- ✏️ potrace + imagetracer.js
- 🎨 CSS moderno

## 📦 Proyecto personal

Proyecto personal para trastear con vectorización de imágenes en el navegador. Sin garantías ni soporte. ¡Disfruta cacharreando! 🚀
