'use strict';
// Read and write PNG with Node's zlib.
const zlib = require('node:zlib');
const { crc32 } = require('./crc32');
const { Image, ImageError } = require('./image');

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_PIXELS = 50_000_000;

function chunk(kind, body) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(kind, 4, 'latin1');
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([Buffer.from(kind, 'latin1'), body])), 0);
  return Buffer.concat([head, body, tail]);
}

// Color type 2, depth 8, filter 0 on every row.
function encodePng(img) {
  const stride = img.width * 3;
  const raw = Buffer.alloc(img.height * (stride + 1));
  for (let y = 0; y < img.height; y++) {
    raw[y * (stride + 1)] = 0;
    raw.set(img.row(y), y * (stride + 1) + 1);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(img.width, 0);
  header.writeUInt32BE(img.height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// List of {kind, body}. Check every chunk CRC.
function readChunks(data) {
  const out = [];
  let pos = 8;
  while (pos < data.length) {
    if (pos + 12 > data.length) throw new ImageError('PNG chunk is cut off');
    const length = data.readUInt32BE(pos);
    const kind = data.toString('latin1', pos + 4, pos + 8);
    const end = pos + 8 + length;
    if (end + 4 > data.length) throw new ImageError('PNG chunk is cut off');
    const body = data.subarray(pos + 8, end);
    if (crc32(data.subarray(pos + 4, end)) !== data.readUInt32BE(end)) {
      throw new ImageError(`bad CRC in PNG chunk ${kind}`);
    }
    out.push({ kind, body });
    if (kind === 'IEND') return out;
    pos = end + 4;
  }
  throw new ImageError('PNG has no IEND chunk');
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

// Undo PNG filters None, Sub, Up, Average, Paeth for each row.
function unfilter(raw, width, height, bpp) {
  const stride = width * bpp;
  const out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const pos = y * (stride + 1);
    const ftype = raw[pos];
    const line = raw.subarray(pos + 1, pos + 1 + stride);
    const cur = out.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : new Uint8Array(stride);
    for (let i = 0; i < stride; i++) {
      const left = i >= bpp ? cur[i - bpp] : 0;
      const upleft = i >= bpp ? prev[i - bpp] : 0;
      let add;
      if (ftype === 0) add = 0;
      else if (ftype === 1) add = left;
      else if (ftype === 2) add = prev[i];
      else if (ftype === 3) add = (left + prev[i]) >> 1;
      else if (ftype === 4) add = paeth(left, prev[i], upleft);
      else throw new ImageError(`bad PNG filter type ${ftype}`);
      cur[i] = (line[i] + add) & 255;
    }
  }
  return out;
}

function decodePng(data) {
  if (data.length < 8 || !data.subarray(0, 8).equals(SIGNATURE)) throw new ImageError('bad PNG signature');
  let header = null;
  const idat = [];
  for (const { kind, body } of readChunks(data)) {
    if (header === null) {
      if (kind !== 'IHDR' || body.length !== 13) throw new ImageError('PNG must start with an IHDR chunk');
      header = {
        width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8],
        ctype: body[9], comp: body[10], filt: body[11], interlace: body[12],
      };
    } else if (kind === 'IDAT') {
      idat.push(body);
    }
  }
  const { width, height, depth, ctype, comp, filt, interlace } = header;
  if (depth !== 8) throw new ImageError('only 8-bit PNG is supported');
  if (ctype !== 2 && ctype !== 6) throw new ImageError('only RGB and RGBA PNG are supported');
  if (interlace !== 0) throw new ImageError('interlaced PNG is not supported');
  if (comp !== 0 || filt !== 0) throw new ImageError('unknown PNG compression or filter method');
  if (width < 1 || height < 1 || width * height > MAX_PIXELS) throw new ImageError('PNG size is not supported');
  const bpp = ctype === 2 ? 3 : 4;
  const expected = height * (1 + width * bpp);
  let raw;
  try {
    // A cut-off stream gives partial data; the size check below reports it.
    raw = zlib.inflateSync(Buffer.concat(idat), {
      maxOutputLength: expected + 1, finishFlush: zlib.constants.Z_SYNC_FLUSH,
    });
  } catch (err) {
    if (err instanceof RangeError) throw new ImageError('PNG image data has the wrong size');
    throw new ImageError('PNG image data is damaged');
  }
  if (raw.length !== expected) throw new ImageError('PNG image data has the wrong size');
  let pixels = unfilter(raw, width, height, bpp);
  if (bpp === 4) {
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0; i < width * height; i++) {
      rgb[3 * i] = pixels[4 * i];
      rgb[3 * i + 1] = pixels[4 * i + 1];
      rgb[3 * i + 2] = pixels[4 * i + 2];
    }
    pixels = rgb;
  }
  return new Image(width, height, pixels);
}

module.exports = { encodePng, decodePng, chunk, SIGNATURE };
