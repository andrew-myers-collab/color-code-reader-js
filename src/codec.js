'use strict';
// Bit stream, symbols, and patch layout.
const { crc32 } = require('./crc32');
const checks = require('./checks');

const MAX_BYTES = 1024;
// Symbol = R bit * 4 + G bit * 2 + B bit. Channel value is 0 or 255.
const PALETTE = [[0, 0, 0], [0, 0, 255], [0, 255, 0], [0, 255, 255],
  [255, 0, 0], [255, 0, 255], [255, 255, 0], [255, 255, 255]];
const NAMES = ['black', 'blue', 'green', 'cyan', 'red', 'magenta', 'yellow', 'white'];
const BLACK = 0;
const WHITE = 7;

const bin = (n, width) => n.toString(2).padStart(width, '0');

// Length, bytes, CRC-32, zero padding, as 3-bit symbols.
function frameSymbols(data) {
  let bits = bin(data.length, 16);
  for (const b of data) bits += bin(b, 8);
  bits += bin(crc32(data), 32);
  bits += '0'.repeat((3 - (bits.length % 3)) % 3);
  const out = [];
  for (let i = 0; i < bits.length; i += 3) out.push(parseInt(bits.slice(i, i + 3), 2));
  return out;
}

// Symbols for UTF-8 text. Throws CheckError ENC001 above 1024 bytes.
function textSymbols(text) {
  const data = Buffer.from(text, 'utf8');
  if (data.length > MAX_BYTES) {
    throw new checks.CheckError(checks.make(
      'ENC001', `Text is ${data.length} bytes. The limit is ${MAX_BYTES} bytes.`));
  }
  return frameSymbols(data);
}

// Patches for D data symbols: 4 sync, one REF per 8, 2 end.
function patchCount(d) {
  return 6 + d + Math.ceil(d / 8);
}

// Inverse of patchCount. Returns null when no D gives N.
function dataCount(n) {
  const m = n - 6;
  if (m < 1 || m % 9 === 1) return null;
  return m - Math.ceil(m / 9);
}

// Role of each patch: SYNC, REF, DATA, END.
function layout(d) {
  const roles = ['SYNC', 'SYNC', 'SYNC', 'SYNC'];
  for (let left = d; left > 0; left -= 8) {
    roles.push('REF');
    for (let i = 0; i < Math.min(8, left); i++) roles.push('DATA');
  }
  roles.push('END', 'END');
  return roles;
}

// Symbol of every patch, including sync, reference, and end patches.
function stripSymbols(symbols) {
  const roles = layout(symbols.length);
  let next = 0;
  return roles.map((role, i) => {
    if (role === 'SYNC') return i % 2 === 0 ? WHITE : BLACK;
    if (role === 'REF') return WHITE;
    if (role === 'DATA') return symbols[next++];
    return i === roles.length - 2 ? BLACK : WHITE; // END is black, then white
  });
}

// Patch index of the k-th data symbol (k counts from 0).
function dataPatchIndex(d, k) {
  const idx = [];
  layout(d).forEach((r, i) => { if (r === 'DATA') idx.push(i); });
  return idx[k];
}

// Check the frame. Returns {status, payload, needed, have}.
function unframe(symbols) {
  const have = 3 * symbols.length;
  const bits = symbols.map((s) => bin(s, 3)).join('');
  if (have < 16) return { status: 'length', payload: null, needed: 16, have };
  const length = parseInt(bits.slice(0, 16), 2);
  const needed = 48 + 8 * length;
  if (needed > have || have - needed > 2) return { status: 'length', payload: null, needed, have };
  const payload = Buffer.alloc(length);
  for (let i = 0; i < length; i++) payload[i] = parseInt(bits.slice(16 + 8 * i, 24 + 8 * i), 2);
  const crc = parseInt(bits.slice(16 + 8 * length, 48 + 8 * length), 2);
  if (crc32(payload) !== crc) return { status: 'crc', payload, needed, have };
  return { status: 'ok', payload, needed, have };
}

module.exports = {
  MAX_BYTES, PALETTE, NAMES, BLACK, WHITE,
  frameSymbols, textSymbols, patchCount, dataCount, layout,
  stripSymbols, dataPatchIndex, unframe,
};
