<div align="center">

<img src="docs/screenshots/01-title.png" width="640">

# 🖼️➡️📐 Raster → Vector

**Conversor de imágenes raster (PNG/JPG) a vectores SVG, 100 % en tu navegador.**

[![abrir ahora](https://img.shields.io/badge/▶_abrir_ahora-7c5cff?style=for-the-badge&labelColor=2a1f57)](https://gavilanbe.github.io/png-to-svg-app/)

![JavaScript](https://img.shields.io/badge/JavaScript_vanilla-7c5cff?style=flat-square)
![Web Workers](https://img.shields.io/badge/Web_Workers-2f4cc0?style=flat-square)
![potrace + imagetracer](https://img.shields.io/badge/potrace_+_imagetracer-c0392b?style=flat-square)
![Licencia MIT](https://img.shields.io/badge/licencia-MIT-3f9d77?style=flat-square)

</div>

---

## Qué es esto

Una herramienta web que convierte imágenes raster (PNG, JPG…) en gráficos vectoriales **SVG** sin servidor: todo el procesado ocurre en tu navegador, sin subir nada. Trae presets listos, un pipeline de calidad (cuantización perceptual y filtro bilateral) y un comparador para elegir el mejor resultado.

## 🕹️ Cómo se usa

1. **Carga una imagen**: arrástrala a la zona de drop, pégala con `⌘V` / `Ctrl+V`, o pulsa **elige archivos** (puedes soltar varias a la vez).
2. **Elige un preset** o pulsa **Auto-detectar** para que analice la imagen:
   - **Lineart B&N** (Potrace) · iconos y line art.
   - **Logo** · pocos colores planos.
   - **Ilustración** · multicolor balanceado.
   - **Foto** · paleta amplia.
3. Ajusta los **parámetros** avanzados si quieres (nº de colores, umbral B/N, despeckle, esquinas, suavizado…).
4. Pulsa **Convertir** (o **Comparar 4 presets**) y revisa el resultado en el comparador antes/después con zoom.
5. **Copia el SVG**, descárgalo o exporta un **ZIP** del lote.

## 📸 Capturas

| Cargar y elegir preset | Resultado vectorizado |
|:---:|:---:|
| <img src="docs/screenshots/02-play.png" width="420"> | <img src="docs/screenshots/03-action.png" width="420"> |

## ▶️ Abrir

- **Online:** [gavilanbe.github.io/png-to-svg-app](https://gavilanbe.github.io/png-to-svg-app/)
- **En local** (no necesita build ni dependencias, solo un servidor estático):

```bash
python3 -m http.server 8000
# o bien
npx serve .
```

Luego abre `http://localhost:8000`.

## 🛠️ Bajo el capó

- **JavaScript vanilla**, sin framework.
- Trazado en un **Web Worker** con barra de progreso, para mantener la UI siempre fluida.
- Motores de vectorización: **potrace** (B&N + HD multi-capa) e **imagetracer.js**.
- Preprocesado de calidad: filtro bilateral y **cuantización perceptual en espacio CIELAB**.
- Optimización del SVG resultante con **SVGO** y detección de primitivas (círculos, rectángulos).
- Librerías cargadas vía CDN (potrace, JSZip, SVGO) + CSS moderno.

## 📦 Créditos

Publicado por [@gavilanbe](https://github.com/gavilanbe). Proyecto personal para trastear con vectorización de imágenes en el navegador. ¡Disfruta cacharreando! 🚀

## 📄 Licencia

[MIT](LICENSE)
