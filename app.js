"use strict";

/* ============================================================
 *  Raster → Vector — main thread orchestration
 * ============================================================ */

// ---------- presets ----------
const PRESETS = {
  lineart: {
    label: "Lineart B&W",
    engine: "potrace",
    params: { threshold: 128, turdsize: 2, alphamax: 1, opttolerance: 0.2, optcurve: true, turnpolicy: "minority", invert: false },
  },
  logo: {
    label: "Logo",
    engine: "imagetracer",
    params: { numberofcolors: 8, ltres: 1, qtres: 1, pathomit: 8, linefilter: true, colorquantcycles: 3, turdsize: 1, alphamax: 1, opttolerance: 0.2 },
  },
  ilustracion: {
    label: "Ilustración",
    engine: "imagetracer",
    params: { numberofcolors: 24, ltres: 1, qtres: 1, pathomit: 4, linefilter: false, colorquantcycles: 3, turdsize: 1, alphamax: 1, opttolerance: 0.2 },
  },
  foto: {
    label: "Foto",
    engine: "imagetracer",
    params: { numberofcolors: 48, ltres: 1.2, qtres: 1.2, pathomit: 2, linefilter: false, colorquantcycles: 4, turdsize: 1, alphamax: 1, opttolerance: 0.3 },
  },
};

const SVGO_CONFIG = {
  multipass: true,
  floatPrecision: 2,
  plugins: [
    {
      name: "preset-default",
      params: {
        overrides: {
          removeViewBox: false,
          cleanupIds: false,
        },
      },
    },
    "convertStyleToAttrs",
    "removeDimensions",
  ],
};

// ---------- state ----------
const state = {
  files: [],          // { id, file, dataUrl, img, width, height, status, svg, optimizedSvg, stats, preset }
  activeFileId: null,
  preset: "logo",
  zoom: 1,
  view: "detail",     // "detail" | "compare"
  busy: false,
  cancelled: false,
  svgoReady: false,
  worker: null,
};

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const dom = {
  hero: $("hero"),
  heroDropzone: $("heroDropzone"),
  fileInput: $("fileInput"),
  browseBtn: $("browseBtn"),
  workspace: $("workspace"),
  resetBtn: $("resetBtn"),
  addMoreBtn: $("addMoreBtn"),
  fileList: $("fileList"),
  presetBadge: $("presetBadge"),
  presets: document.querySelectorAll(".preset"),
  advanced: $("advanced"),
  // color params
  numColors: $("numColors"),
  numColorsVal: $("numColorsVal"),
  ltres: $("ltres"),
  ltresVal: $("ltresVal"),
  qtres: $("qtres"),
  qtresVal: $("qtresVal"),
  pathomit: $("pathomit"),
  pathomitVal: $("pathomitVal"),
  // lineart params
  threshold: $("threshold"),
  thresholdVal: $("thresholdVal"),
  turdsize: $("turdsize"),
  turdsizeVal: $("turdsizeVal"),
  alphamax: $("alphamax"),
  alphamaxVal: $("alphamaxVal"),
  opttolerance: $("opttolerance"),
  opttoleranceVal: $("opttoleranceVal"),
  invertBW: $("invertBW"),
  // shared
  bilateral: $("bilateral"),
  svgo: $("svgo"),
  primitives: $("primitives"),
  hdMode: $("hdMode"),
  autoBtn: $("autoBtn"),
  autoHint: $("autoHint"),
  autoOnLoad: $("autoOnLoad"),
  paramGroups: document.querySelectorAll("[data-show-when]"),
  // actions
  convertBtn: $("convertBtn"),
  compareBtn: $("compareBtn"),
  cancelBtn: $("cancelBtn"),
  // tabs / views
  tabs: document.querySelectorAll(".tab"),
  viewDetail: $("viewDetail"),
  viewCompare: $("viewCompare"),
  compareGrid: $("compareGrid"),
  compareCells: document.querySelectorAll(".compare-cell"),
  // detail panes
  paneOriginal: $("paneOriginal"),
  paneSvg: $("paneSvg"),
  // progress
  progress: $("progress"),
  progressFill: $("progressFill"),
  progressMsg: $("progressMsg"),
  // zoom
  zoomIn: $("zoomIn"),
  zoomOut: $("zoomOut"),
  zoomReset: $("zoomReset"),
  zoomLabel: $("zoomLabel"),
  // stats
  statDims: $("statDims"),
  statOriginal: $("statOriginal"),
  statSvg: $("statSvg"),
  statDelta: $("statDelta"),
  statPaths: $("statPaths"),
  statTime: $("statTime"),
  // footer actions
  copyBtn: $("copyBtn"),
  zipBtn: $("zipBtn"),
  downloadBtn: $("downloadBtn"),
  // overlays
  toast: $("toast"),
  dropOverlay: $("dropOverlay"),
};

// ---------- utils ----------
function bytesToHuman(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}
function cuid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

let toastTimer = null;
function toast(message, variant = "") {
  dom.toast.textContent = message;
  dom.toast.className = "toast is-show" + (variant ? ` is-${variant}` : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { dom.toast.className = "toast"; }, 2800);
}

function setProgress(progress, message = "") {
  if (progress == null) {
    dom.progress.hidden = true;
    return;
  }
  dom.progress.hidden = false;
  dom.progressFill.style.width = `${Math.round(progress * 100)}%`;
  dom.progressMsg.textContent = message;
}

// ---------- libs readiness ----------
if (window.__svgoOptimize) state.svgoReady = true;
window.addEventListener("svgo-ready", () => { state.svgoReady = true; });

// ---------- file ingestion ----------
async function ingestFiles(fileLike) {
  const files = Array.from(fileLike).filter((f) => f.type.startsWith("image/"));
  if (files.length === 0) {
    toast("Nada que importar — esos archivos no son imágenes.", "warn");
    return;
  }
  for (const file of files) {
    await addFile(file);
  }
  if (!state.activeFileId && state.files.length) {
    setActiveFile(state.files[0].id);
  }
  showWorkspace();
}

async function addFile(file) {
  const id = cuid();
  const entry = {
    id,
    file,
    name: file.name || "imagen",
    size: file.size,
    dataUrl: null,
    img: null,
    width: 0,
    height: 0,
    status: "ready",
    svg: null,
    optimizedSvg: null,
    stats: null,
    preset: state.preset,
  };
  state.files.push(entry);

  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  entry.dataUrl = dataUrl;

  const img = await new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = dataUrl;
  });
  entry.img = img;
  entry.width = img.naturalWidth;
  entry.height = img.naturalHeight;
  renderFileList();
}

function setActiveFile(id) {
  state.activeFileId = id;
  renderFileList();
  renderOriginal();
  renderActiveStats();
  renderActiveSvg();
  if (dom.autoOnLoad?.checked) {
    const f = getActive();
    if (f?.img) autoApplyForActive();
  }
}

function getActive() {
  return state.files.find((f) => f.id === state.activeFileId);
}

function removeFile(id) {
  const idx = state.files.findIndex((f) => f.id === id);
  if (idx < 0) return;
  state.files.splice(idx, 1);
  if (state.activeFileId === id) {
    state.activeFileId = state.files[0]?.id || null;
  }
  renderFileList();
  renderOriginal();
  renderActiveStats();
  renderActiveSvg();
  if (state.files.length === 0) showHero();
}

// ---------- DOM rendering ----------
function showWorkspace() {
  dom.hero.hidden = true;
  dom.workspace.hidden = false;
  dom.resetBtn.hidden = false;
}
function showHero() {
  dom.hero.hidden = false;
  dom.workspace.hidden = true;
  dom.resetBtn.hidden = true;
}

function renderFileList() {
  dom.fileList.innerHTML = "";
  for (const entry of state.files) {
    const row = document.createElement("div");
    row.className = "file-row" + (entry.id === state.activeFileId ? " is-active" : "");
    row.onclick = () => setActiveFile(entry.id);

    const thumb = document.createElement("img");
    thumb.src = entry.dataUrl;
    thumb.className = "file-thumb";
    row.appendChild(thumb);

    const name = document.createElement("div");
    name.className = "file-name";
    name.textContent = entry.name;
    row.appendChild(name);

    const status = document.createElement("span");
    status.className = "file-status";
    if (entry.status === "done") { status.classList.add("is-done"); status.textContent = "✓"; }
    else if (entry.status === "error") { status.classList.add("is-error"); status.textContent = "!"; }
    else if (entry.status === "working") { status.textContent = "…"; }
    else { status.textContent = "·"; }
    row.appendChild(status);

    const rm = document.createElement("button");
    rm.className = "file-remove";
    rm.textContent = "×";
    rm.title = "Quitar";
    rm.onclick = (e) => { e.stopPropagation(); removeFile(entry.id); };
    row.appendChild(rm);

    dom.fileList.appendChild(row);
  }
  dom.zipBtn.disabled = state.files.filter((f) => f.optimizedSvg).length < 2;
}

function renderOriginal() {
  const f = getActive();
  dom.paneOriginal.innerHTML = "";
  if (!f) {
    const p = document.createElement("p");
    p.className = "muted"; p.textContent = "Sin imagen.";
    dom.paneOriginal.appendChild(p);
    return;
  }
  const img = document.createElement("img");
  img.src = f.dataUrl;
  img.alt = f.name;
  dom.paneOriginal.appendChild(img);
}

function renderActiveStats() {
  const f = getActive();
  if (!f) {
    dom.statDims.textContent = "—";
    dom.statOriginal.textContent = "—";
    dom.statSvg.textContent = "—";
    dom.statDelta.textContent = "—";
    dom.statPaths.textContent = "—";
    dom.statTime.textContent = "—";
    dom.copyBtn.disabled = true;
    dom.downloadBtn.disabled = true;
    return;
  }
  dom.statDims.textContent = `${f.width}×${f.height}`;
  dom.statOriginal.textContent = bytesToHuman(f.size);
  if (f.stats) {
    dom.statSvg.textContent = bytesToHuman(f.stats.svgSize);
    dom.statPaths.textContent = String(f.stats.pathCount);
    dom.statTime.textContent = `${f.stats.elapsed.toFixed(2)}s`;
    const delta = ((f.stats.svgSize - f.size) / f.size) * 100;
    dom.statDelta.textContent = `${delta > 0 ? "+" : ""}${delta.toFixed(0)}%`;
    dom.statDelta.classList.toggle("is-positive", delta < 0);
    dom.statDelta.classList.toggle("is-negative", delta > 50);
    dom.copyBtn.disabled = false;
    dom.downloadBtn.disabled = false;
  } else {
    dom.statSvg.textContent = "—";
    dom.statPaths.textContent = "—";
    dom.statTime.textContent = "—";
    dom.statDelta.textContent = "—";
    dom.copyBtn.disabled = true;
    dom.downloadBtn.disabled = true;
  }
}

function renderActiveSvg() {
  const f = getActive();
  dom.paneSvg.innerHTML = "";
  if (!f || !f.optimizedSvg) {
    const p = document.createElement("p");
    p.className = "muted"; p.innerHTML = 'Pulsa <strong>Convertir</strong>.';
    dom.paneSvg.appendChild(p);
    return;
  }
  dom.paneSvg.innerHTML = f.optimizedSvg;
  const svg = dom.paneSvg.querySelector("svg");
  if (svg) {
    svg.removeAttribute("width");
    svg.removeAttribute("height");
  }
}

// ---------- presets ----------
function applyPreset(name, opts = {}) {
  state.preset = name;
  dom.presets.forEach((b) => b.classList.toggle("is-active", b.dataset.preset === name));
  const hd = dom.hdMode?.checked;
  const engineSuffix = (name !== "lineart" && hd) ? " · HD" : (name !== "lineart" ? " · Rápido" : "");
  dom.presetBadge.textContent = PRESETS[name].label + engineSuffix;

  // visibilidad de grupos/sliders según contexto
  const isLineart = name === "lineart";
  const usesPotrace = isLineart || hd;
  const usesRapid = !isLineart && !hd;
  dom.paramGroups.forEach((g) => {
    const t = g.dataset.showWhen;
    if (t === "lineart") g.hidden = !isLineart;
    else if (t === "color") g.hidden = isLineart;
    else if (t === "potrace") g.hidden = !usesPotrace;
    else if (t === "rapid") g.hidden = !usesRapid;
  });

  if (!opts.keepSliders) {
    const p = PRESETS[name].params;
    if (PRESETS[name].engine === "imagetracer") {
      dom.numColors.value = p.numberofcolors;
      dom.ltres.value = p.ltres;
      dom.qtres.value = p.qtres;
      dom.pathomit.value = p.pathomit;
      // potrace params para HD
      dom.turdsize.value = p.turdsize ?? 1;
      dom.alphamax.value = p.alphamax ?? 1;
      dom.opttolerance.value = p.opttolerance ?? 0.2;
    } else if (PRESETS[name].engine === "potrace") {
      dom.threshold.value = p.threshold;
      dom.turdsize.value = p.turdsize;
      dom.alphamax.value = p.alphamax;
      dom.opttolerance.value = p.opttolerance;
      dom.invertBW.checked = !!p.invert;
    }
    syncSliderValues();
  }
}

function syncSliderValues() {
  dom.numColorsVal.textContent = dom.numColors.value;
  dom.ltresVal.textContent = parseFloat(dom.ltres.value).toFixed(1);
  dom.qtresVal.textContent = parseFloat(dom.qtres.value).toFixed(1);
  dom.pathomitVal.textContent = dom.pathomit.value;
  dom.thresholdVal.textContent = dom.threshold.value;
  dom.turdsizeVal.textContent = dom.turdsize.value;
  dom.alphamaxVal.textContent = parseFloat(dom.alphamax.value).toFixed(2);
  dom.opttoleranceVal.textContent = parseFloat(dom.opttolerance.value).toFixed(2);
}

function gatherParams(preset) {
  if (PRESETS[preset].engine === "imagetracer") {
    return {
      numberofcolors: parseInt(dom.numColors.value, 10),
      ltres: parseFloat(dom.ltres.value),
      qtres: parseFloat(dom.qtres.value),
      pathomit: parseInt(dom.pathomit.value, 10),
      linefilter: PRESETS[preset].params.linefilter,
      colorquantcycles: PRESETS[preset].params.colorquantcycles ?? 3,
      strokewidth: 1,
      scale: 1,
      blurradius: 0,
      // potrace params used by Multi-Layer Potrace (HD)
      turdsize: parseInt(dom.turdsize.value, 10),
      alphamax: parseFloat(dom.alphamax.value),
      opttolerance: parseFloat(dom.opttolerance.value),
    };
  }
  return {
    threshold: parseInt(dom.threshold.value, 10),
    turdsize: parseInt(dom.turdsize.value, 10),
    alphamax: parseFloat(dom.alphamax.value),
    opttolerance: parseFloat(dom.opttolerance.value),
    optcurve: true,
    turnpolicy: "minority",
    invert: dom.invertBW.checked,
  };
}

// ---------- image classification ----------
/**
 * Analyse an image and pick the best preset + engine.
 * Returns { preset, engineHD, reason, signals }
 *
 * Heuristics, in order:
 *  - Lineart B&W: >85% of pixels near pure black or white, low saturation
 *  - Logo: very few unique colors AND mostly flat (low block-level variance)
 *  - Ilustración: moderate colors, mostly flat
 *  - Foto: high color count or high local variance
 */
function classifyImage(img) {
  // downscale for analysis (256 max edge keeps it sub-100ms)
  const maxEdge = 256;
  const ratio = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(8, Math.round(img.naturalWidth * ratio));
  const h = Math.max(8, Math.round(img.naturalHeight * ratio));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const n = w * h;

  // pass 1: per-pixel stats + color histogram (3-bit quantization for dominance)
  const colorSet = new Set();
  const colorHist = new Map(); // key → count, 3-bit quant
  let sumSat = 0, sumLum = 0, extremeCount = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    colorSet.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
    const dKey = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    colorHist.set(dKey, (colorHist.get(dKey) || 0) + 1);

    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const lum = (max + min) / 2;
    sumLum += lum;
    if (max > 0) sumSat += (max - min) / max;
    if (lum < 30 || lum > 225) extremeCount++;
  }
  const avgSat = sumSat / n;
  const avgLum = sumLum / n;
  const bwRatio = extremeCount / n;
  const uniqueColors = colorSet.size;

  // top-N color dominance — robust against antialiasing inflating uniqueColors
  const sortedCounts = [...colorHist.values()].sort((a, b) => b - a);
  const cumAt = (k) => sortedCounts.slice(0, k).reduce((a, b) => a + b, 0) / n;
  const top2 = cumAt(2), top3 = cumAt(3), top5 = cumAt(5), top10 = cumAt(10);

  // pass 2: local variance by 16×16 blocks (gauges texture/photo)
  const blockSize = 16;
  const blocksX = Math.max(1, Math.floor(w / blockSize));
  const blocksY = Math.max(1, Math.floor(h / blockSize));
  let highVarBlocks = 0, totalBlocks = 0;
  for (let by = 0; by < blocksY; by++) {
    for (let bx = 0; bx < blocksX; bx++) {
      let sum = 0, sumSq = 0, cnt = 0;
      for (let py = 0; py < blockSize; py++) {
        for (let px = 0; px < blockSize; px++) {
          const xy = ((by * blockSize + py) * w + (bx * blockSize + px)) * 4;
          const l = (data[xy] + data[xy + 1] + data[xy + 2]) / 3;
          sum += l; sumSq += l * l; cnt++;
        }
      }
      const mean = sum / cnt;
      const v = sumSq / cnt - mean * mean;
      if (v > 1500) highVarBlocks++;
      totalBlocks++;
    }
  }
  const highVarRatio = highVarBlocks / totalBlocks;

  const signals = { uniqueColors, avgSat, avgLum, bwRatio, highVarRatio, top2, top3, top5, top10 };

  // decision tree — top-N dominance has priority over raw uniqueColors
  if (bwRatio > 0.85 && avgSat < 0.15) {
    return {
      preset: "lineart", engineHD: false,
      reason: `${(bwRatio * 100).toFixed(0)}% píxeles en extremos B/N`,
      signals,
    };
  }
  // 2-3 dominant colors covering >90% → flat logo
  if (top3 > 0.90) {
    const suggested = top2 > 0.92 ? 4 : 6;
    return {
      preset: "logo", engineHD: true,
      suggestedColors: suggested,
      reason: `Top 3 colores cubren ${(top3 * 100).toFixed(0)}% del área`,
      signals,
    };
  }
  // up to ~5 dominant colors covering most of the image → simple illustration
  if (top5 > 0.90 && highVarRatio < 0.30) {
    return {
      preset: "logo", engineHD: true,
      suggestedColors: 8,
      reason: `Top 5 colores cubren ${(top5 * 100).toFixed(0)}% del área`,
      signals,
    };
  }
  // ~10 dominant colors → standard illustration
  if (top10 > 0.85 && highVarRatio < 0.50) {
    return {
      preset: "ilustracion", engineHD: true,
      suggestedColors: 16,
      reason: `Top 10 colores cubren ${(top10 * 100).toFixed(0)}% · arte plano`,
      signals,
    };
  }
  if (uniqueColors < 400 && highVarRatio < 0.50) {
    return {
      preset: "ilustracion", engineHD: true,
      suggestedColors: 24,
      reason: `${uniqueColors} colores · arte plano con detalles`,
      signals,
    };
  }
  return {
    preset: "foto", engineHD: false,
    reason: `Imagen rica (${uniqueColors} colores · ${(highVarRatio * 100).toFixed(0)}% texturas)`,
    signals,
  };
}

function autoApplyForActive() {
  const f = getActive();
  if (!f) return null;
  dom.autoBtn.classList.add("is-running");
  const result = classifyImage(f.img);
  window.__lastClassResult = result;
  if (PRESETS[result.preset].engine === "imagetracer") {
    if (dom.hdMode.checked !== result.engineHD) {
      dom.hdMode.checked = result.engineHD;
    }
  }
  applyPreset(result.preset);
  // sobrescribir nº de colores con el sugerido por el clasificador
  if (result.suggestedColors && PRESETS[result.preset].engine === "imagetracer") {
    dom.numColors.value = result.suggestedColors;
    syncSliderValues();
  }
  dom.presetBadge.classList.add("is-auto");
  const engineText = result.preset !== "lineart" ? (result.engineHD ? " · HD" : " · Rápido") : "";
  const colorsText = result.suggestedColors ? ` · ${result.suggestedColors} colores` : "";
  dom.presetBadge.textContent = PRESETS[result.preset].label + engineText;
  dom.autoHint.textContent = `Detectado: ${PRESETS[result.preset].label}${engineText}${colorsText} — ${result.reason}`;
  dom.autoHint.title = result.reason;
  setTimeout(() => dom.autoBtn.classList.remove("is-running"), 200);
  return result;
}

// ---------- image preprocessing ----------
function getImageData(img, maxDim = 1600) {
  const canvas = document.createElement("canvas");
  let w = img.naturalWidth, h = img.naturalHeight;
  if (w > maxDim || h > maxDim) {
    const r = maxDim / Math.max(w, h);
    w = Math.round(w * r); h = Math.round(h * r);
  }
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

// ---------- engines ----------
function ensureWorker() {
  if (state.worker) return state.worker;
  state.worker = new Worker("worker.js");
  return state.worker;
}

let workerCounter = 0;
function workerTrace(imageData, options, preset, preprocess, onProgress) {
  return new Promise((resolve, reject) => {
    const id = `w${++workerCounter}`;
    const worker = ensureWorker();
    const handler = (e) => {
      if (e.data.id !== id) return;
      if (e.data.kind === "progress") {
        onProgress?.(e.data.progress, e.data.message);
      } else if (e.data.kind === "result") {
        worker.removeEventListener("message", handler);
        resolve(e.data.svg);
      } else if (e.data.kind === "error") {
        worker.removeEventListener("message", handler);
        reject(new Error(e.data.error));
      }
    };
    worker.addEventListener("message", handler);
    worker.postMessage({
      id, type: "trace",
      payload: { imageData, options, preset, preprocess },
    });
  });
}

// Potrace usa estado global, no es reentrante. Serializamos llamadas.
let potraceChain = Promise.resolve();
function potraceRawSVG(dataUrl, params) {
  const job = () => new Promise((resolve, reject) => {
    try {
      Potrace.loadImageFromUrl(dataUrl);
      Potrace.setParameter({
        turdsize: params.turdsize ?? 2,
        turnpolicy: params.turnpolicy ?? "minority",
        alphamax: params.alphamax ?? 1,
        optcurve: params.optcurve ?? true,
        opttolerance: params.opttolerance ?? 0.2,
      });
      Potrace.process(() => {
        try { resolve(Potrace.getSVG(1)); }
        catch (err) { reject(err); }
      });
    } catch (err) { reject(err); }
  });
  potraceChain = potraceChain.then(job, job);
  return potraceChain;
}

function potraceTrace(dataUrl, params, onProgress) {
  onProgress?.(0.2, "Trazando con Potrace");
  return potraceRawSVG(dataUrl, params).then((svg) => {
    onProgress?.(0.85, "Generando SVG");
    if (params.invert) {
      svg = svg.replace(/<svg([^>]*)>/, (m, attrs) => {
        const wMatch = attrs.match(/width="(\d+)"/);
        const hMatch = attrs.match(/height="(\d+)"/);
        const w = wMatch ? wMatch[1] : 1000;
        const h = hMatch ? hMatch[1] : 1000;
        return `<svg${attrs}><rect width="${w}" height="${h}" fill="#000"/>`;
      });
      svg = svg.replace(/fill="[^"]*"/g, 'fill="#fff"');
    }
    return svg;
  });
}

// Yield to the event loop so we don't freeze the UI between heavy steps.
function yieldUI() { return new Promise((r) => setTimeout(r, 0)); }

/**
 * Multi-Layer Potrace pipeline (HD motor for color presets).
 * 1. quantize to N colors in CIELAB
 * 2. for each color, build a binary mask
 * 3. trace each mask with Potrace
 * 4. compose final SVG, painting largest area first (back-to-front)
 */
async function multiLayerPotraceTrace(img, params, onProgress) {
  const imageData = getImageData(img, 1600);
  const { width, height } = imageData;
  const numColors = params.numberofcolors ?? 8;

  onProgress?.(0.04, "Cuantizando en CIELAB");
  await yieldUI();
  const { palette, indexBuffer } = ColorUtils.quantizeToLabPalette(imageData, numColors);

  const counts = new Array(palette.length).fill(0);
  for (let i = 0; i < indexBuffer.length; i++) counts[indexBuffer[i]]++;
  const layers = palette
    .map((color, idx) => ({ color, idx, count: counts[idx] }))
    .filter((l) => l.count > 0)
    .sort((a, b) => b.count - a.count);

  const paths = [];
  // reusable canvas across layers
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d");

  for (let k = 0; k < layers.length; k++) {
    const { color, idx, count } = layers[k];
    onProgress?.(
      0.12 + 0.82 * (k / layers.length),
      `Trazando capa ${k + 1}/${layers.length}`
    );
    await yieldUI();

    const mask = ctx.createImageData(width, height);
    const md = mask.data;
    for (let i = 0; i < indexBuffer.length; i++) {
      const off = i * 4;
      const v = indexBuffer[i] === idx ? 0 : 255;
      md[off] = v; md[off + 1] = v; md[off + 2] = v; md[off + 3] = 255;
    }
    ctx.putImageData(mask, 0, 0);
    const dataUrl = canvas.toDataURL("image/png");

    const svg = await potraceRawSVG(dataUrl, {
      turdsize: params.turdsize ?? 1,
      alphamax: params.alphamax ?? 1.0,
      opttolerance: params.opttolerance ?? 0.2,
      optcurve: true,
      turnpolicy: "minority",
    });

    const m = svg.match(/<path\s+d="([^"]+)"/);
    if (m && m[1]) {
      const fill = `rgb(${color.r},${color.g},${color.b})`;
      paths.push({ d: m[1], fill, count });
    }
  }

  onProgress?.(0.96, "Componiendo SVG");
  const body = paths
    .map((p) => `<path d="${p.d}" fill="${p.fill}" fill-rule="evenodd"/>`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${body}</svg>`;
}

// ---------- post-processing ----------
function optimizeSvgWithSvgo(svg) {
  if (!state.svgoReady || !window.__svgoOptimize) return svg;
  try {
    const result = window.__svgoOptimize(svg, SVGO_CONFIG);
    return result.data || svg;
  } catch (err) {
    console.warn("SVGO falló, devolviendo SVG sin optimizar", err);
    return svg;
  }
}

// Detect simple primitives: circles and axis-aligned rectangles inside paths.
function detectPrimitives(svgString) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgString, "image/svg+xml");
  const errNode = doc.querySelector("parsererror");
  if (errNode) return svgString;
  const paths = doc.querySelectorAll("path");
  let replaced = 0;

  for (const path of paths) {
    const d = path.getAttribute("d") || "";
    const points = extractPathPoints(d);
    if (!points || points.length < 4) continue;

    const rect = isAxisAlignedRect(points);
    if (rect) {
      const el = doc.createElementNS("http://www.w3.org/2000/svg", "rect");
      el.setAttribute("x", rect.x.toFixed(2));
      el.setAttribute("y", rect.y.toFixed(2));
      el.setAttribute("width", rect.w.toFixed(2));
      el.setAttribute("height", rect.h.toFixed(2));
      copyStyle(path, el);
      path.replaceWith(el);
      replaced++;
      continue;
    }
    if (points.length >= 8) {
      const circ = isCircle(points);
      if (circ) {
        const el = doc.createElementNS("http://www.w3.org/2000/svg", "circle");
        el.setAttribute("cx", circ.cx.toFixed(2));
        el.setAttribute("cy", circ.cy.toFixed(2));
        el.setAttribute("r", circ.r.toFixed(2));
        copyStyle(path, el);
        path.replaceWith(el);
        replaced++;
      }
    }
  }

  if (replaced === 0) return svgString;
  return new XMLSerializer().serializeToString(doc);
}

function copyStyle(from, to) {
  ["fill", "stroke", "stroke-width", "fill-opacity", "stroke-opacity", "opacity"].forEach((attr) => {
    const v = from.getAttribute(attr);
    if (v) to.setAttribute(attr, v);
  });
}

// rough path-point extractor: pulls every absolute coordinate pair.
function extractPathPoints(d) {
  if (!d) return null;
  // tokenize
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[+-]?\d+)?/g);
  if (!tokens) return null;
  const points = [];
  let cmd = null, i = 0;
  let cx = 0, cy = 0;
  let startX = 0, startY = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (/[a-zA-Z]/.test(t)) { cmd = t; i++; continue; }
    if (cmd === "M" || cmd === "L") {
      const x = parseFloat(tokens[i++]); const y = parseFloat(tokens[i++]);
      cx = x; cy = y;
      if (cmd === "M") { startX = x; startY = y; }
      points.push([cx, cy]);
      if (cmd === "M") cmd = "L";
    } else if (cmd === "m" || cmd === "l") {
      const x = parseFloat(tokens[i++]); const y = parseFloat(tokens[i++]);
      cx += x; cy += y;
      if (cmd === "m") { startX = cx; startY = cy; }
      points.push([cx, cy]);
      if (cmd === "m") cmd = "l";
    } else if (cmd === "H") { cx = parseFloat(tokens[i++]); points.push([cx, cy]); }
    else if (cmd === "h") { cx += parseFloat(tokens[i++]); points.push([cx, cy]); }
    else if (cmd === "V") { cy = parseFloat(tokens[i++]); points.push([cx, cy]); }
    else if (cmd === "v") { cy += parseFloat(tokens[i++]); points.push([cx, cy]); }
    else if (cmd === "C") { i += 4; cx = parseFloat(tokens[i++]); cy = parseFloat(tokens[i++]); points.push([cx, cy]); }
    else if (cmd === "c") { i += 4; cx += parseFloat(tokens[i++]); cy += parseFloat(tokens[i++]); points.push([cx, cy]); }
    else if (cmd === "Q") { i += 2; cx = parseFloat(tokens[i++]); cy = parseFloat(tokens[i++]); points.push([cx, cy]); }
    else if (cmd === "q") { i += 2; cx += parseFloat(tokens[i++]); cy += parseFloat(tokens[i++]); points.push([cx, cy]); }
    else if (cmd === "S" || cmd === "T") { i += 0; cx = parseFloat(tokens[i++]); cy = parseFloat(tokens[i++]); points.push([cx, cy]); }
    else if (cmd === "s" || cmd === "t") { cx += parseFloat(tokens[i++]); cy += parseFloat(tokens[i++]); points.push([cx, cy]); }
    else if (cmd === "Z" || cmd === "z") { cx = startX; cy = startY; }
    else { i++; }
  }
  return points;
}

function isAxisAlignedRect(points) {
  if (points.length < 4 || points.length > 6) return null;
  // bbox
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x; if (y < minY) minY = y;
    if (x > maxX) maxX = x; if (y > maxY) maxY = y;
  }
  const w = maxX - minX, h = maxY - minY;
  if (w < 2 || h < 2) return null;
  // each point must lie on the bbox border within tolerance
  const tol = Math.max(0.5, Math.min(w, h) * 0.01);
  for (const [x, y] of points) {
    const onLR = Math.abs(x - minX) <= tol || Math.abs(x - maxX) <= tol;
    const onTB = Math.abs(y - minY) <= tol || Math.abs(y - maxY) <= tol;
    if (!(onLR && onTB)) return null;
  }
  return { x: minX, y: minY, w, h };
}

function isCircle(points) {
  if (points.length < 8) return null;
  // center = bbox center
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x; if (y < minY) minY = y;
    if (x > maxX) maxX = x; if (y > maxY) maxY = y;
  }
  const w = maxX - minX, h = maxY - minY;
  if (Math.abs(w - h) > Math.max(w, h) * 0.05) return null;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const r = (w + h) / 4;
  if (r < 3) return null;
  const tol = r * 0.04;
  for (const [x, y] of points) {
    const dx = x - cx, dy = y - cy;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (Math.abs(d - r) > tol) return null;
  }
  return { cx, cy, r };
}

function countPaths(svg) {
  const m = svg.match(/<(?:path|circle|rect|polygon|polyline|line|ellipse)\b/g);
  return m ? m.length : 0;
}

// ---------- main convert flow ----------
async function convertActive() {
  const f = getActive();
  if (!f) return;
  await convertOne(f, state.preset);
  renderActiveStats();
  renderActiveSvg();
  renderFileList();
}

async function convertOne(entry, preset) {
  if (state.busy) return;
  state.busy = true;
  state.cancelled = false;
  entry.status = "working";
  renderFileList();
  dom.convertBtn.classList.add("is-loading");
  dom.convertBtn.disabled = true;
  dom.cancelBtn.hidden = false;
  setProgress(0.05, `${PRESETS[preset].label}…`);

  const t0 = performance.now();
  try {
    let svg;
    const params = gatherParams(preset);
    const onProgress = (p, msg) => setProgress(p, msg);

    if (PRESETS[preset].engine === "potrace") {
      svg = await potraceTrace(entry.dataUrl, params, onProgress);
    } else if (dom.hdMode.checked) {
      // Motor HD: Multi-Layer Potrace
      svg = await multiLayerPotraceTrace(entry.img, params, onProgress);
    } else {
      const imageData = getImageData(entry.img, 1600);
      const preprocess = { bilateral: dom.bilateral.checked, spaceSigma: 2, rangeSigma: 28 };
      const idPlain = { data: imageData.data, width: imageData.width, height: imageData.height };
      svg = await workerTrace(idPlain, params, preset, preprocess, onProgress);
    }
    if (state.cancelled) throw new Error("Cancelado");

    setProgress(0.92, "Optimizando SVG");
    let optimized = svg;
    if (dom.svgo.checked) optimized = optimizeSvgWithSvgo(optimized);
    if (dom.primitives.checked) optimized = detectPrimitives(optimized);

    entry.svg = svg;
    entry.optimizedSvg = optimized;
    entry.preset = preset;
    entry.stats = {
      elapsed: (performance.now() - t0) / 1000,
      svgSize: new Blob([optimized]).size,
      pathCount: countPaths(optimized),
    };
    entry.status = "done";
    setProgress(1, "Listo");
    setTimeout(() => setProgress(null), 600);
    toast(`${PRESETS[preset].label} · ${bytesToHuman(entry.stats.svgSize)} · ${entry.stats.elapsed.toFixed(1)}s`, "success");
  } catch (err) {
    console.error(err);
    entry.status = "error";
    setProgress(null);
    toast(`Error: ${err.message || err}`, "error");
  } finally {
    state.busy = false;
    dom.convertBtn.classList.remove("is-loading");
    dom.convertBtn.disabled = false;
    dom.cancelBtn.hidden = true;
  }
}

async function compareAllPresets() {
  const f = getActive();
  if (!f || state.busy) return;
  state.busy = true;
  dom.compareBtn.disabled = true;
  switchView("compare");

  const presets = ["lineart", "logo", "ilustracion", "foto"];
  const results = [];

  // limpiar celdas
  dom.compareCells.forEach((cell) => {
    const canvas = cell.querySelector(".cell-canvas");
    canvas.innerHTML = '<span class="placeholder">…</span>';
    cell.classList.add("is-loading");
    cell.classList.remove("is-best");
    cell.querySelector(".cell-stat").textContent = "…";
  });

  for (const preset of presets) {
    const cell = dom.compareGrid.querySelector(`[data-preset="${preset}"]`);
    const canvas = cell.querySelector(".cell-canvas");
    const stat = cell.querySelector(".cell-stat");
    const engineLabel = cell.querySelector(".cell-engine");
    if (engineLabel) {
      if (preset === "lineart") engineLabel.textContent = "Potrace";
      else engineLabel.textContent = dom.hdMode.checked ? "Multi-Layer Potrace" : "ImageTracer · LAB";
    }

    try {
      setProgress(0.1, `${PRESETS[preset].label}…`);
      let svg;
      const t0 = performance.now();
      // params por defecto (sin sliders)
      const params = PRESETS[preset].engine === "imagetracer"
        ? Object.assign({}, PRESETS[preset].params, { scale: 1, blurradius: 0, strokewidth: 1 })
        : PRESETS[preset].params;

      if (PRESETS[preset].engine === "potrace") {
        svg = await potraceTrace(f.dataUrl, params, (p, m) => setProgress(p, `${PRESETS[preset].label}: ${m}`));
      } else if (dom.hdMode.checked) {
        svg = await multiLayerPotraceTrace(f.img, params, (p, m) => setProgress(p, `${PRESETS[preset].label}: ${m}`));
      } else {
        const imageData = getImageData(f.img, 1200);
        const idPlain = { data: imageData.data, width: imageData.width, height: imageData.height };
        svg = await workerTrace(idPlain, params, preset, { bilateral: false },
          (p, m) => setProgress(p, `${PRESETS[preset].label}: ${m}`));
      }
      let optimized = svg;
      if (dom.svgo.checked) optimized = optimizeSvgWithSvgo(optimized);
      if (dom.primitives.checked) optimized = detectPrimitives(optimized);

      const elapsed = (performance.now() - t0) / 1000;
      const size = new Blob([optimized]).size;
      canvas.innerHTML = optimized;
      const svgEl = canvas.querySelector("svg");
      if (svgEl) { svgEl.removeAttribute("width"); svgEl.removeAttribute("height"); }
      cell.classList.remove("is-loading");
      stat.textContent = `${bytesToHuman(size)} · ${elapsed.toFixed(1)}s`;
      cell.dataset.svg = optimized;
      results.push({ preset, size, elapsed });
    } catch (err) {
      console.error(err);
      cell.classList.remove("is-loading");
      canvas.innerHTML = `<span class="placeholder" style="color: var(--danger)">Error: ${err.message}</span>`;
      stat.textContent = "—";
    }
  }

  setProgress(null);
  state.busy = false;
  dom.compareBtn.disabled = false;

  // marcar el mejor ratio (menor tamaño con conversión exitosa)
  if (results.length) {
    const best = results.reduce((a, b) => (a.size < b.size ? a : b));
    const cell = dom.compareGrid.querySelector(`[data-preset="${best.preset}"]`);
    cell?.classList.add("is-best");
  }
}

// ---------- view switching ----------
function switchView(view) {
  state.view = view;
  dom.tabs.forEach((t) => t.classList.toggle("is-active", t.dataset.view === view));
  dom.viewDetail.classList.toggle("is-active", view === "detail");
  dom.viewCompare.classList.toggle("is-active", view === "compare");
}

// ---------- zoom ----------
function applyZoom() {
  dom.paneOriginal.style.transform = `scale(${state.zoom})`;
  dom.paneSvg.style.transform = `scale(${state.zoom})`;
  dom.zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
}

// ---------- event wiring ----------
function bindEvents() {
  // hero dropzone
  dom.heroDropzone.addEventListener("click", (e) => {
    if (e.target.tagName !== "BUTTON") dom.fileInput.click();
  });
  dom.browseBtn.addEventListener("click", (e) => { e.stopPropagation(); dom.fileInput.click(); });
  dom.fileInput.addEventListener("change", (e) => ingestFiles(e.target.files));

  // add more
  dom.addMoreBtn.addEventListener("click", () => dom.fileInput.click());
  dom.resetBtn.addEventListener("click", () => {
    state.files = [];
    state.activeFileId = null;
    showHero();
    renderFileList();
    renderActiveStats();
  });

  // global drag
  let dragCount = 0;
  window.addEventListener("dragenter", (e) => {
    if (e.dataTransfer?.types?.includes("Files")) {
      e.preventDefault();
      dragCount++;
      dom.dropOverlay.classList.add("is-show");
    }
  });
  window.addEventListener("dragover", (e) => {
    if (e.dataTransfer?.types?.includes("Files")) e.preventDefault();
  });
  window.addEventListener("dragleave", (e) => {
    dragCount--;
    if (dragCount <= 0) {
      dragCount = 0;
      dom.dropOverlay.classList.remove("is-show");
    }
  });
  window.addEventListener("drop", (e) => {
    if (e.dataTransfer?.files?.length) {
      e.preventDefault();
      dragCount = 0;
      dom.dropOverlay.classList.remove("is-show");
      ingestFiles(e.dataTransfer.files);
    }
  });

  // paste
  window.addEventListener("paste", (e) => {
    const items = e.clipboardData?.items || [];
    const files = [];
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length) {
      ingestFiles(files);
      toast(`Pegada(s) ${files.length} imagen(es).`, "success");
    }
  });

  // presets — clic manual desactiva la marca "auto"
  dom.presets.forEach((b) => {
    b.addEventListener("click", () => {
      applyPreset(b.dataset.preset);
      dom.presetBadge.classList.remove("is-auto");
      dom.autoHint.textContent = "Analiza la imagen y elige el preset";
    });
  });

  // auto-detect button
  dom.autoBtn.addEventListener("click", () => {
    const r = autoApplyForActive();
    if (r) toast(`Auto: ${PRESETS[r.preset].label} — ${r.reason}`, "success");
    else toast("Carga una imagen primero.", "warn");
  });

  // sliders
  const colorSliders = [dom.numColors, dom.ltres, dom.qtres, dom.pathomit];
  const lineartSliders = [dom.threshold, dom.turdsize, dom.alphamax, dom.opttolerance];
  [...colorSliders, ...lineartSliders].forEach((el) => {
    el.addEventListener("input", syncSliderValues);
  });

  // HD toggle updates badge label
  dom.hdMode.addEventListener("change", () => applyPreset(state.preset, { keepSliders: true }));

  // actions
  dom.convertBtn.addEventListener("click", convertActive);
  dom.compareBtn.addEventListener("click", compareAllPresets);
  dom.cancelBtn.addEventListener("click", () => {
    state.cancelled = true;
    if (state.worker) {
      state.worker.terminate();
      state.worker = null;
    }
    setProgress(null);
    toast("Cancelado.", "warn");
  });

  // tabs
  dom.tabs.forEach((tab) => {
    tab.addEventListener("click", () => switchView(tab.dataset.view));
  });

  // compare grid: "Usar" button
  dom.compareGrid.addEventListener("click", (e) => {
    const btn = e.target.closest('[data-action="use"]');
    if (!btn) return;
    const cell = btn.closest(".compare-cell");
    const preset = cell.dataset.preset;
    const svg = cell.dataset.svg;
    if (!svg) return;
    const f = getActive();
    if (!f) return;
    f.optimizedSvg = svg;
    f.preset = preset;
    f.stats = {
      elapsed: 0,
      svgSize: new Blob([svg]).size,
      pathCount: countPaths(svg),
    };
    f.status = "done";
    applyPreset(preset);
    switchView("detail");
    renderActiveSvg();
    renderActiveStats();
    renderFileList();
    toast(`Aplicado: ${PRESETS[preset].label}`, "success");
  });

  // zoom
  dom.zoomIn.addEventListener("click", () => { state.zoom = Math.min(8, state.zoom * 1.25); applyZoom(); });
  dom.zoomOut.addEventListener("click", () => { state.zoom = Math.max(0.25, state.zoom / 1.25); applyZoom(); });
  dom.zoomReset.addEventListener("click", () => { state.zoom = 1; applyZoom(); });

  // copy / download / zip
  dom.copyBtn.addEventListener("click", async () => {
    const f = getActive();
    if (!f?.optimizedSvg) return;
    try {
      await navigator.clipboard.writeText(f.optimizedSvg);
      toast("SVG copiado.", "success");
    } catch {
      toast("No se pudo copiar.", "error");
    }
  });
  dom.downloadBtn.addEventListener("click", () => {
    const f = getActive();
    if (!f?.optimizedSvg) return;
    const blob = new Blob([f.optimizedSvg], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = f.name.replace(/\.[^.]+$/, "") + ".svg";
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  });
  dom.zipBtn.addEventListener("click", async () => {
    const ready = state.files.filter((f) => f.optimizedSvg);
    if (!ready.length || typeof JSZip === "undefined") return;
    const zip = new JSZip();
    for (const f of ready) {
      const name = f.name.replace(/\.[^.]+$/, "") + ".svg";
      zip.file(name, f.optimizedSvg);
    }
    const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "svg-batch.zip";
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    toast(`ZIP con ${ready.length} SVG.`, "success");
  });

  // keyboard shortcuts
  window.addEventListener("keydown", (e) => {
    if (e.target.matches("input, textarea")) return;
    if (e.key === "Enter" && !state.busy) { e.preventDefault(); convertActive(); }
    if (e.key === "c" && (e.metaKey || e.ctrlKey) && e.shiftKey) {
      e.preventDefault();
      compareAllPresets();
    }
    if (e.key === "Escape" && state.busy) {
      dom.cancelBtn.click();
    }
  });
}

// ---------- init ----------
applyPreset("logo");
syncSliderValues();
bindEvents();
