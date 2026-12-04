'use strict';
// Read PPM (P6 and P3) and write PPM (P6).
const { Image, ImageError } = require('./image');
const { round } = require('./pynum');

const isSpace = (c) => c === 32 || (c >= 9 && c <= 13);

// Return [token, new position]. Skip white space and # comments.
function token(data, start) {
  let pos = start;
  const n = data.length;
  while (pos < n) {
    if (isSpace(data[pos])) pos++;
    else if (data[pos] === 35) { // '#'
      while (pos < n && data[pos] !== 10 && data[pos] !== 13) pos++;
    } else break;
  }
  const from = pos;
  while (pos < n && !isSpace(data[pos]) && data[pos] !== 35) pos++;
  if (from === pos) throw new ImageError('PPM header is cut off');
  return [data.toString('latin1', from, pos), pos];
}

function int(text) {
  if (!/^[+-]?\d+$/.test(text)) throw new ImageError('bad number in PPM header');
  return Number(text);
}

function decodePnm(data) {
  const magic = data.toString('latin1', 0, 2);
  if (magic !== 'P6' && magic !== 'P3') throw new ImageError('bad PPM header');
  let pos = 2;
  const values = [];
  for (let i = 0; i < 3; i++) {
    const [tok, next] = token(data, pos);
    values.push(int(tok));
    pos = next;
  }
  const [width, height, maxval] = values;
  if (width < 1 || height < 1 || width * height > 50_000_000) throw new ImageError('PPM size is not supported');
  if (maxval < 1 || maxval > 255) throw new ImageError('PPM maxval must be 1 to 255');
  const count = width * height * 3;
  const samples = new Array(count);
  if (magic === 'P6') {
    const raster = data.subarray(pos + 1, pos + 1 + count); // one space after maxval
    if (pos >= data.length || raster.length !== count) throw new ImageError('PPM pixel data is cut off');
    for (let i = 0; i < count; i++) samples[i] = raster[i];
  } else {
    for (let i = 0; i < count; i++) {
      const [tok, next] = token(data, pos);
      samples[i] = int(tok);
      pos = next;
    }
  }
  const scaled = samples.map((v) => Math.max(0, Math.min(255, round((v * 255) / maxval))));
  return new Image(width, height, scaled);
}

function encodePpm(img) {
  return Buffer.concat([Buffer.from(`P6\n${img.width} ${img.height}\n255\n`, 'latin1'), Buffer.from(img.data)]);
}

module.exports = { decodePnm, encodePpm };
