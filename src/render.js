'use strict';
// Draw a strip of color patches.
const codec = require('./codec');
const { Image } = require('./image');

const MIN_PATCH = 4;

// One strip, one RGB color per patch, each patch px by px.
function drawColors(colors, px) {
  if (px < 1) throw new RangeError('patch size must be 1 or more');
  const width = colors.length * px;
  const out = new Uint8Array(width * px * 3);
  for (let y = 0; y < px; y++) {
    colors.forEach((c, i) => {
      for (let x = 0; x < px; x++) out.set(c, ((y * width) + i * px + x) * 3);
    });
  }
  return new Image(width, px, out);
}

function renderSymbols(symbols, px = 16) {
  return drawColors(codec.stripSymbols(symbols).map((s) => codec.PALETTE[s]), px);
}

function renderText(text, px = 16) {
  if (px < MIN_PATCH) throw new RangeError(`patch size must be ${MIN_PATCH} or more`);
  return renderSymbols(codec.textSymbols(text), px);
}

module.exports = { MIN_PATCH, drawColors, renderSymbols, renderText };
