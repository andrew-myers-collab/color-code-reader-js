'use strict';
// Simulate uneven light, color cast, noise, and scale on an image.
const { Image } = require('./image');
const { MersenneTwister } = require('./mt');
const { round } = require('./pynum');

// out = clamp(round(in * g(x) * cast + offset + n), 0, 255)
function degrade(img, opts = {}) {
  const {
    gainFrom = 1.0, gainTo = 1.0, cast = [1.0, 1.0, 1.0],
    offset = 0.0, noise = 0, seed = 1, scale = 1.0,
  } = opts;
  if (scale <= 0) throw new RangeError('scale must be more than 0');
  const src0 = scale !== 1.0 ? img.resizeNearest(scale) : img;
  const rng = new MersenneTwister(seed);
  const w = src0.width;
  const span = Math.max(1, w - 1);
  const src = src0.data;
  const out = new Uint8Array(src.length);
  let i = 0;
  for (let y = 0; y < src0.height; y++) {
    for (let x = 0; x < w; x++) {
      const g = gainFrom + ((gainTo - gainFrom) * x) / span;
      for (let c = 0; c < 3; c++) {
        const n = noise ? rng.randint(-noise, noise) : 0;
        const v = round(src[i] * g * cast[c] + offset + n);
        out[i++] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }
  }
  return new Image(w, src0.height, out);
}

module.exports = { degrade };
