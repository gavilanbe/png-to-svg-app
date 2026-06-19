"use strict";
/* Color utilities — usable from both main thread and worker (classic script). */

(function (root) {
  function srgbToLinear(c) {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function linearToSrgb(c) {
    const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    return Math.max(0, Math.min(255, Math.round(v * 255)));
  }
  function rgbToLab(r, g, b) {
    const rl = srgbToLinear(r);
    const gl = srgbToLinear(g);
    const bl = srgbToLinear(b);
    const x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047;
    const y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750) / 1.0;
    const z = (rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041) / 1.08883;
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const fx = f(x), fy = f(y), fz = f(z);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }
  function labToRgb(L, a, b) {
    const fy = (L + 16) / 116;
    const fx = a / 500 + fy;
    const fz = fy - b / 200;
    const finv = (t) => {
      const t3 = t * t * t;
      return t3 > 0.008856 ? t3 : (t - 16 / 116) / 7.787;
    };
    const x = finv(fx) * 0.95047;
    const y = finv(fy) * 1.0;
    const z = finv(fz) * 1.08883;
    const rl =  3.2404542 * x - 1.5371385 * y - 0.4985314 * z;
    const gl = -0.9692660 * x + 1.8760108 * y + 0.0415560 * z;
    const bl =  0.0556434 * x - 0.2040259 * y + 1.0572252 * z;
    return [linearToSrgb(rl), linearToSrgb(gl), linearToSrgb(bl)];
  }

  function kmeansLab(pixelsLab, k, maxIter = 18) {
    const n = pixelsLab.length / 3;
    const centers = new Float32Array(k * 3);
    // k-means++ seeding
    const firstIdx = Math.floor(Math.random() * n);
    centers[0] = pixelsLab[firstIdx * 3];
    centers[1] = pixelsLab[firstIdx * 3 + 1];
    centers[2] = pixelsLab[firstIdx * 3 + 2];
    const d2 = new Float32Array(n);
    for (let c = 1; c < k; c++) {
      let total = 0;
      for (let i = 0; i < n; i++) {
        let best = Infinity;
        for (let j = 0; j < c; j++) {
          const dL = pixelsLab[i * 3] - centers[j * 3];
          const da = pixelsLab[i * 3 + 1] - centers[j * 3 + 1];
          const db = pixelsLab[i * 3 + 2] - centers[j * 3 + 2];
          const d = dL * dL + da * da + db * db;
          if (d < best) best = d;
        }
        d2[i] = best;
        total += best;
      }
      let r = Math.random() * total;
      let pick = 0;
      for (let i = 0; i < n; i++) {
        r -= d2[i];
        if (r <= 0) { pick = i; break; }
      }
      centers[c * 3] = pixelsLab[pick * 3];
      centers[c * 3 + 1] = pixelsLab[pick * 3 + 1];
      centers[c * 3 + 2] = pixelsLab[pick * 3 + 2];
    }
    const assign = new Int32Array(n);
    for (let iter = 0; iter < maxIter; iter++) {
      let changed = 0;
      for (let i = 0; i < n; i++) {
        let best = Infinity, bestJ = 0;
        const L = pixelsLab[i * 3], a = pixelsLab[i * 3 + 1], b = pixelsLab[i * 3 + 2];
        for (let j = 0; j < k; j++) {
          const dL = L - centers[j * 3];
          const da = a - centers[j * 3 + 1];
          const db = b - centers[j * 3 + 2];
          const d = dL * dL + da * da + db * db;
          if (d < best) { best = d; bestJ = j; }
        }
        if (assign[i] !== bestJ) { assign[i] = bestJ; changed++; }
      }
      const sums = new Float64Array(k * 3);
      const counts = new Int32Array(k);
      for (let i = 0; i < n; i++) {
        const j = assign[i];
        sums[j * 3]     += pixelsLab[i * 3];
        sums[j * 3 + 1] += pixelsLab[i * 3 + 1];
        sums[j * 3 + 2] += pixelsLab[i * 3 + 2];
        counts[j]++;
      }
      for (let j = 0; j < k; j++) {
        if (counts[j] > 0) {
          centers[j * 3]     = sums[j * 3]     / counts[j];
          centers[j * 3 + 1] = sums[j * 3 + 1] / counts[j];
          centers[j * 3 + 2] = sums[j * 3 + 2] / counts[j];
        }
      }
      if (changed / n < 0.001) break;
    }
    return { centers };
  }

  /**
   * Quantize an ImageData to a perceptual LAB palette of `numColors`.
   * Returns:
   *   - imageData: new ImageData-like object with quantized RGB values
   *   - palette:   array of { r, g, b, a } for each color
   *   - indexBuffer: Uint8Array (length = w*h) mapping pixel → palette index
   */
  function quantizeToLabPalette(imageData, numColors, onProgress) {
    const data = imageData.data;
    const w = imageData.width, h = imageData.height;
    const n = w * h;

    // sample for k-means
    const targetSamples = 12000;
    const sampleStep = Math.max(1, Math.floor(n / targetSamples));
    const sampleCount = Math.floor(n / sampleStep);
    const sample = new Float32Array(sampleCount * 3);
    let si = 0;
    for (let i = 0; i < n; i += sampleStep) {
      if (si >= sampleCount) break;
      const off = i * 4;
      const lab = rgbToLab(data[off], data[off + 1], data[off + 2]);
      sample[si * 3] = lab[0];
      sample[si * 3 + 1] = lab[1];
      sample[si * 3 + 2] = lab[2];
      si++;
    }
    onProgress?.(0.3, "Cuantizando colores en CIELAB");

    const { centers } = kmeansLab(sample.subarray(0, si * 3), numColors);

    // assign every pixel to nearest center; build output + index buffer
    onProgress?.(0.55, "Aplicando paleta perceptual");
    const out = new Uint8ClampedArray(data.length);
    const indexBuffer = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const off = i * 4;
      const lab = rgbToLab(data[off], data[off + 1], data[off + 2]);
      let best = Infinity, bj = 0;
      for (let j = 0; j < numColors; j++) {
        const dL = lab[0] - centers[j * 3];
        const da = lab[1] - centers[j * 3 + 1];
        const db = lab[2] - centers[j * 3 + 2];
        const d = dL * dL + da * da + db * db;
        if (d < best) { best = d; bj = j; }
      }
      indexBuffer[i] = bj;
      const rgb = labToRgb(centers[bj * 3], centers[bj * 3 + 1], centers[bj * 3 + 2]);
      out[off] = rgb[0]; out[off + 1] = rgb[1]; out[off + 2] = rgb[2]; out[off + 3] = data[off + 3];
    }

    const palette = [];
    for (let j = 0; j < numColors; j++) {
      const rgb = labToRgb(centers[j * 3], centers[j * 3 + 1], centers[j * 3 + 2]);
      palette.push({ r: rgb[0], g: rgb[1], b: rgb[2], a: 255 });
    }
    return {
      imageData: { data: out, width: w, height: h },
      palette,
      indexBuffer,
    };
  }

  // bilateral filter — edge-preserving smoothing
  function bilateralFilter(imageData, sigmaSpace, sigmaRange) {
    if (sigmaSpace <= 0) return imageData;
    const { width: w, height: h, data: src } = imageData;
    const dst = new Uint8ClampedArray(src.length);
    const radius = Math.ceil(sigmaSpace * 1.8);
    const spaceCoef = -0.5 / (sigmaSpace * sigmaSpace);
    const rangeCoef = -0.5 / (sigmaRange * sigmaRange);

    const spaceK = new Float32Array((radius * 2 + 1) * (radius * 2 + 1));
    for (let dy = -radius, idx = 0; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++, idx++) {
        spaceK[idx] = Math.exp((dx * dx + dy * dy) * spaceCoef);
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const ci = (y * w + x) * 4;
        const cR = src[ci], cG = src[ci + 1], cB = src[ci + 2];
        let sumW = 0, sumR = 0, sumG = 0, sumB = 0;
        for (let dy = -radius, ki = 0; dy <= radius; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) { ki += radius * 2 + 1; continue; }
          for (let dx = -radius; dx <= radius; dx++, ki++) {
            const xx = x + dx;
            if (xx < 0 || xx >= w) continue;
            const pi = (yy * w + xx) * 4;
            const dR = src[pi] - cR;
            const dG = src[pi + 1] - cG;
            const dB = src[pi + 2] - cB;
            const range = dR * dR + dG * dG + dB * dB;
            const wgt = spaceK[ki] * Math.exp(range * rangeCoef);
            sumW += wgt;
            sumR += wgt * src[pi];
            sumG += wgt * src[pi + 1];
            sumB += wgt * src[pi + 2];
          }
        }
        dst[ci]     = sumR / sumW;
        dst[ci + 1] = sumG / sumW;
        dst[ci + 2] = sumB / sumW;
        dst[ci + 3] = src[ci + 3];
      }
    }
    return { data: dst, width: w, height: h };
  }

  const api = { rgbToLab, labToRgb, kmeansLab, quantizeToLabPalette, bilateralFilter };
  if (typeof self !== "undefined") self.ColorUtils = api;
  if (typeof window !== "undefined") window.ColorUtils = api;
})(typeof self !== "undefined" ? self : this);
