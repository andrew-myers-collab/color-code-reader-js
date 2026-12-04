'use strict';
// Find the strip, correct the light, and read the patches.
const checks = require('./checks');
const codec = require('./codec');
const { round, fixed } = require('./pynum');

const LUMA = [0.2126, 0.7152, 0.0722]; // BT.709 weights, stored values, no linearization
const MIN_CONTRAST = 40;
const MIN_REF_RANGE = 20;
const LOW_MARGIN = 0.15;
const MAX_WHITE_RATIO = 2.0;

// Result of one read. Fields stay null until the reader knows them.
function newAnalysis() {
  return {
    findings: [], patches: [], n: null, patchWidth: null, d: null,
    whiteRatio: null, text: null, checksum: 'fail',
  };
}

const isOk = (a) => !a.findings.some((f) => f.severity === 'error');
const lowConfidence = (a) => a.findings.filter((f) => f.id === 'DEC010').length;

// Middle 50% of the rows, as [first, end).
function middleRows(img) {
  let r0 = Math.floor(img.height / 4);
  let r1 = img.height - Math.floor(img.height / 4);
  if (r1 <= r0) { r0 = 0; r1 = img.height; }
  return [r0, r1];
}

// Luminance of each column, averaged over the middle rows.
function columnProfile(img) {
  const [r0, r1] = middleRows(img);
  const r = new Array(img.width).fill(0);
  const g = new Array(img.width).fill(0);
  const b = new Array(img.width).fill(0);
  for (let y = r0; y < r1; y++) {
    const row = img.row(y);
    for (let x = 0; x < img.width; x++) {
      r[x] += row[3 * x];
      g[x] += row[3 * x + 1];
      b[x] += row[3 * x + 2];
    }
  }
  const k = r1 - r0;
  return r.map((_, x) => (LUMA[0] * r[x] + LUMA[1] * g[x] + LUMA[2] * b[x]) / k);
}

function fail(id, message) {
  throw new checks.CheckError(checks.make(id, message));
}

// Patch width from the four sync edges, or throw DEC002.
function findPatchWidth(profile) {
  const quarter = profile.slice(0, Math.max(1, Math.floor(profile.length / 4)));
  const hi = quarter.reduce((m, v) => (v > m ? v : m), -Infinity);
  const lo = quarter.reduce((m, v) => (v < m ? v : m), Infinity);
  if (hi - lo < MIN_CONTRAST) fail('DEC002', 'Not enough contrast at the start of the strip.');
  const t = (hi + lo) / 2;
  let state = quarter[0] >= t;
  if (!state) fail('DEC002', 'The strip does not start with a white patch.');
  const edges = [];
  for (let x = 1; x < quarter.length; x++) {
    const s = quarter[x] >= t;
    if (s !== state) { edges.push(x); state = s; }
  }
  if (edges.length < 4) fail('DEC002', 'Fewer than four sync edges found.');
  const p0 = edges[3] / 4;
  for (let k = 0; k < 4; k++) {
    if (Math.abs(edges[k] - (k + 1) * p0) > 0.25 * p0) fail('DEC002', 'Sync edges are not evenly spaced.');
  }
  return p0;
}

// Return {n, p, d} or throw DEC003.
function patchLayout(width, p0) {
  const n = round(width / p0);
  if (Math.abs(width / p0 - n) > 0.25) fail('DEC003', 'Image width is not a whole number of patches.');
  const d = codec.dataCount(n);
  if (d === null) fail('DEC003', `A strip of ${n} patches is not a valid layout.`);
  return { n, p: width / n, d };
}

// Mean RGB of the middle half of each patch.
function samplePatches(img, n, p) {
  const [r0, r1] = middleRows(img);
  const out = [];
  for (let i = 0; i < n; i++) {
    let c0 = round((i + 0.25) * p);
    const c1 = Math.min(img.width, Math.max(c0 + 1, round((i + 0.75) * p)));
    c0 = Math.min(c0, c1 - 1);
    const sums = [0, 0, 0];
    for (let y = r0; y < r1; y++) {
      const row = img.row(y);
      for (let x = c0; x < c1; x++) {
        for (let c = 0; c < 3; c++) sums[c] += row[3 * x + c];
      }
    }
    const k = (r1 - r0) * (c1 - c0);
    out.push(sums.map((s) => s / k));
  }
  return out;
}

// Linear interpolation over sorted [position, value] points.
// Outside the range, use the nearest end value.
function interp(points, x) {
  if (x <= points[0][0]) return points[0][1];
  const last = points[points.length - 1];
  if (x >= last[0]) return last[1];
  let j = 0;
  while (points[j][0] <= x) j++; // first point after x (right bisect)
  const [x0, y0] = points[j - 1];
  const [x1, y1] = points[j];
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
}

const luminance = (rgb) => LUMA[0] * rgb[0] + LUMA[1] * rgb[1] + LUMA[2] * rgb[2];

function analyze(img) {
  const a = newAnalysis();
  let n, p, d;
  try {
    const p0 = findPatchWidth(columnProfile(img));
    ({ n, p, d } = patchLayout(img.width, p0));
  } catch (err) {
    if (!(err instanceof checks.CheckError)) throw err;
    a.findings.push(err.finding);
    return a;
  }
  a.n = n; a.patchWidth = p; a.d = d;
  const roles = codec.layout(d);
  const raw = samplePatches(img, n, p);
  const pos = raw.map((_, i) => (i + 0.5) * p);
  const white = [];
  roles.forEach((r, i) => { if (r === 'REF' || i === 0 || i === 2 || i === n - 1) white.push(i); });
  const black = [1, 3, n - 2];

  let dark = null;
  for (let i = 0; i < n; i++) {
    const w = [0, 1, 2].map((c) => interp(white.map((j) => [pos[j], raw[j][c]]), pos[i]));
    const k = [0, 1, 2].map((c) => interp(black.map((j) => [pos[j], raw[j][c]]), pos[i]));
    if (dark === null && [0, 1, 2].some((c) => w[c] - k[c] < MIN_REF_RANGE)) dark = i;
    const v = [0, 1, 2].map((c) => (raw[i][c] - k[c]) / Math.max(w[c] - k[c], 1.0));
    const bits = v.map((x) => (x >= 0.5 ? 1 : 0));
    const symbol = bits[0] * 4 + bits[1] * 2 + bits[2];
    const margin = Math.min(...v.map((x) => Math.abs(x - 0.5)));
    a.patches.push({ index: i, role: roles[i], raw: raw[i], norm: v, symbol, name: codec.NAMES[symbol], margin });
  }

  if (dark !== null) {
    a.findings.push(checks.make('DEC004', `White reference is too dark near patch ${dark}.`, dark));
  }
  for (const pt of a.patches) {
    if (pt.role === 'DATA' && pt.margin < LOW_MARGIN) {
      a.findings.push(checks.make(
        'DEC010', `Low confidence at patch ${pt.index} (margin ${fixed(pt.margin, 2)}).`, pt.index));
    }
  }

  const frame = codec.unframe(a.patches.filter((pt) => pt.role === 'DATA').map((pt) => pt.symbol));
  if (frame.status === 'length') {
    a.findings.push(checks.make(
      'DEC005', `Length does not fit the strip: ${frame.needed} bits needed, ${frame.have} bits available.`));
  } else if (frame.status === 'crc') {
    a.findings.push(checks.make('DEC006', 'Checksum does not match.'));
  } else {
    a.checksum = 'ok';
    try {
      a.text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(frame.payload);
    } catch (err) {
      a.findings.push(checks.make('DEC007', 'Payload is not valid UTF-8.'));
    }
  }

  const whites = white.map((i) => luminance(raw[i]));
  const wMax = whites.reduce((m, v) => (v > m ? v : m), -Infinity);
  const wMin = whites.reduce((m, v) => (v < m ? v : m), Infinity);
  a.whiteRatio = wMax / Math.max(wMin, 1e-9);
  if (a.whiteRatio > MAX_WHITE_RATIO) {
    a.findings.push(checks.make('DEC011', `Strong uneven light: white ratio ${fixed(a.whiteRatio, 2)}.`));
  }
  a.findings.sort((f, g) => (f.id < g.id ? -1 : f.id > g.id ? 1 : (f.patch || 0) - (g.patch || 0)));
  return a;
}

module.exports = { analyze, newAnalysis, isOk, lowConfidence, columnProfile, findPatchWidth, patchLayout, interp };
