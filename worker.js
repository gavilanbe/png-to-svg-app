"use strict";
/* eslint-disable no-undef */

importScripts("color-utils.js");
importScripts("https://cdn.jsdelivr.net/gh/jankovicsandras/imagetracerjs@1.2.6/imagetracer_v1.2.6.js");

self.onmessage = async (e) => {
  const { id, type, payload } = e.data;
  if (type !== "trace") return;

  const post = (data) => self.postMessage({ id, ...data });
  const progress = (p, msg) => post({ kind: "progress", progress: p, message: msg });

  try {
    let imageData = payload.imageData;
    const opts = payload.options;
    const preset = payload.preset;

    if (payload.preprocess?.bilateral) {
      progress(0.1, "Filtro bilateral");
      imageData = ColorUtils.bilateralFilter(
        imageData,
        payload.preprocess.spaceSigma ?? 2,
        payload.preprocess.rangeSigma ?? 28
      );
    }

    let palette = null;
    if (opts.numberofcolors && opts.numberofcolors >= 2 && preset !== "lineart") {
      const q = ColorUtils.quantizeToLabPalette(imageData, opts.numberofcolors, progress);
      imageData = q.imageData;
      palette = q.palette;
    }

    progress(0.7, "Trazando vectores (ImageTracer)");
    const tracerOpts = Object.assign({}, opts, {
      colorsampling: palette ? 0 : 2,
      pal: palette,
      colorquantcycles: palette ? 1 : 3,
    });
    const svg = ImageTracer.imagedataToSVG(imageData, tracerOpts);

    progress(0.95, "Listo");
    post({ kind: "result", svg });
  } catch (err) {
    post({ kind: "error", error: err.message || String(err) });
  }
};
