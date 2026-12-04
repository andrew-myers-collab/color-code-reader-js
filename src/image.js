'use strict';
// A small RGB image type, plus load and save by file type.
const fs = require('node:fs');
const path = require('node:path');
const { round } = require('./pynum');

// The file is not a readable image (check DEC001).
class ImageError extends Error {}

// 8-bit RGB image. data holds width * height * 3 bytes, row by row.
class Image {
  constructor(width, height, data) {
    if (width < 1 || height < 1 || data.length !== width * height * 3) {
      throw new RangeError('bad image size');
    }
    this.width = width;
    this.height = height;
    this.data = Uint8Array.from(data);
  }

  row(y) {
    return this.data.subarray(y * this.width * 3, (y + 1) * this.width * 3);
  }

  // Resize by nearest neighbor. Output size is round(size * factor).
  resizeNearest(factor) {
    const nw = Math.max(1, round(this.width * factor));
    const nh = Math.max(1, round(this.height * factor));
    const cols = [];
    for (let x = 0; x < nw; x++) cols.push(Math.min(this.width - 1, Math.floor((x * this.width) / nw)));
    const out = new Uint8Array(nw * nh * 3);
    let o = 0;
    for (let y = 0; y < nh; y++) {
      const row = this.row(Math.min(this.height - 1, Math.floor((y * this.height) / nh)));
      for (const x of cols) {
        out[o++] = row[x * 3];
        out[o++] = row[x * 3 + 1];
        out[o++] = row[x * 3 + 2];
      }
    }
    return new Image(nw, nh, out);
  }
}

// Read PNG or PPM bytes. The first bytes tell the type.
function decodeBytes(data) {
  const pnm = require('./pnm');
  const png = require('./png');
  const magic = data.subarray(0, 2).toString('latin1');
  if (magic === 'P6' || magic === 'P3') return pnm.decodePnm(data);
  return png.decodePng(data);
}

function load(file) {
  return decodeBytes(fs.readFileSync(file));
}

// Write PNG or PPM. The extension picks the type.
function save(file, img) {
  const ext = path.extname(file).toLowerCase();
  let bytes;
  if (ext === '.png') bytes = require('./png').encodePng(img);
  else if (ext === '.ppm') bytes = require('./pnm').encodePpm(img);
  else throw new RangeError('output file must end in .png or .ppm');
  fs.writeFileSync(file, bytes);
}

module.exports = { Image, ImageError, decodeBytes, load, save };
