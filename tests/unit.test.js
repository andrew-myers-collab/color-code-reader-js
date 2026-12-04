'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { round, fixed, roundTo } = require('../src/pynum');
const { crc32 } = require('../src/crc32');
const { MersenneTwister } = require('../src/mt');
const codec = require('../src/codec');
const pnm = require('../src/pnm');
const png = require('../src/png');
const image = require('../src/image');
const { degrade } = require('../src/degrade');
const render = require('../src/render');
const reader = require('../src/reader');

test('round goes half to even', () => {
  assert.deepEqual([0.5, 1.5, 2.5, -0.5, -1.5, 2.4, 2.6].map(round), [0, 2, 2, 0, -2, 2, 3]);
});

test('fixed formats like the original', () => {
  assert.equal(fixed(0.125, 2), '0.12');
  assert.equal(fixed(0.375, 2), '0.38');
  assert.equal(fixed(2.8, 2), '2.80');
  assert.equal(fixed(16, 1), '16.0');
  assert.equal(fixed(-0.001, 2), '-0.00');
  assert.equal(fixed(0.995, 2), '0.99'); // exact binary value is below 0.995
  assert.equal(fixed(9.999, 2), '10.00');
  assert.equal(roundTo(2.7999, 2), 2.8);
});

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  assert.equal(crc32(Buffer.alloc(0)), 0);
});

test('Mersenne Twister gives the same numbers as the original for the same seed', () => {
  const mt = new MersenneTwister(42);
  assert.deepEqual([mt.nextUint32(), mt.nextUint32(), mt.nextUint32()], [2746317213, 478163327, 107420369]);
  const r = new MersenneTwister(7);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(() => r.randint(-20, 20)), [0, -11, 5, -17, -16, 14]);
});

test('frame symbols and patch counts', () => {
  const s = codec.textSymbols('HELLO');
  assert.equal(s.length, 30);
  assert.equal(codec.patchCount(30), 40);
  assert.equal(codec.dataCount(40), 30);
  assert.equal(codec.dataCount(7), null);
  assert.equal(codec.dataCount(16), null);
  assert.equal(codec.dataCount(15), 8);
  for (let d = 16; d < 200; d++) assert.equal(codec.dataCount(codec.patchCount(d)), d);
  assert.deepEqual(codec.layout(9).slice(0, 6), ['SYNC', 'SYNC', 'SYNC', 'SYNC', 'REF', 'DATA']);
  assert.equal(codec.dataPatchIndex(30, 10), 16);
  assert.equal(codec.dataPatchIndex(30, 12), 18);
});

test('unframe reports each status', () => {
  const ok = codec.unframe(codec.textSymbols('Hi'));
  assert.equal(ok.status, 'ok');
  assert.equal(ok.payload.toString(), 'Hi');
  assert.equal(codec.unframe([1, 2]).status, 'length');
  const bad = codec.textSymbols('Hi');
  bad[7] ^= 1;
  assert.equal(codec.unframe(bad).status, 'crc');
});

test('PNG and PPM round trip, and PNG RGBA reads as RGB', () => {
  const img = render.renderText('A', 4);
  assert.deepEqual(png.decodePng(png.encodePng(img)).data, img.data);
  assert.deepEqual(pnm.decodePnm(pnm.encodePpm(img)).data, img.data);
  const rgba = Buffer.concat([Buffer.from([0, 10, 20, 30, 40, 50, 60, 70, 80])]);
  const raw = Buffer.from([0, 10, 20, 30, 255, 40, 50, 60, 255]);
  const body = require('node:zlib').deflateSync(raw);
  const head = Buffer.alloc(13);
  head.writeUInt32BE(2, 0); head.writeUInt32BE(1, 4); head.set([8, 6, 0, 0, 0], 8);
  const file = Buffer.concat([png.SIGNATURE, png.chunk('IHDR', head), png.chunk('IDAT', body), png.chunk('IEND', Buffer.alloc(0))]);
  assert.deepEqual(Array.from(png.decodePng(file).data), [10, 20, 30, 40, 50, 60]);
  assert.ok(rgba.length > 0);
});

test('PNG filters Sub, Up, Average, Paeth decode', () => {
  const rows = [[1, 5, 5, 5, 1, 1, 1], [2, 1, 1, 1, 1, 1, 1], [3, 2, 2, 2, 2, 2, 2], [4, 3, 3, 3, 3, 3, 3]];
  const raw = Buffer.from(rows.flat());
  const head = Buffer.alloc(13);
  head.writeUInt32BE(2, 0); head.writeUInt32BE(4, 4); head.set([8, 2, 0, 0, 0], 8);
  const file = Buffer.concat([png.SIGNATURE, png.chunk('IHDR', head),
    png.chunk('IDAT', require('node:zlib').deflateSync(raw)), png.chunk('IEND', Buffer.alloc(0))]);
  const got = Array.from(png.decodePng(file).data);
  assert.deepEqual(got, [5, 5, 5, 6, 6, 6, 6, 6, 6, 7, 7, 7, 5, 5, 5, 8, 8, 8, 8, 8, 8, 11, 11, 11]);
  assert.equal(got.length, 24);
});

test('PPM P3 with comments and a smaller maxval', () => {
  const img = pnm.decodePnm(Buffer.from('P3\n# note\n2 1\n15\n0 15 0  15 0 15\n'));
  assert.deepEqual(Array.from(img.data), [0, 255, 0, 255, 0, 255]);
});

test('PNG errors: interlace, depth, color type, cut off', () => {
  const head = (depth, ctype, il) => {
    const h = Buffer.alloc(13);
    h.writeUInt32BE(1, 0); h.writeUInt32BE(1, 4); h.set([depth, ctype, 0, 0, il], 8);
    return Buffer.concat([png.SIGNATURE, png.chunk('IHDR', h), png.chunk('IEND', Buffer.alloc(0))]);
  };
  assert.throws(() => png.decodePng(head(16, 2, 0)), /only 8-bit/);
  assert.throws(() => png.decodePng(head(8, 0, 0)), /only RGB and RGBA/);
  assert.throws(() => png.decodePng(head(8, 2, 1)), /interlaced/);
  const good = png.encodePng(render.renderText('A', 4));
  assert.throws(() => png.decodePng(good.subarray(0, good.length - 5)), image.ImageError);
});

test('degrade without options returns the same pixels; scale changes size', () => {
  const img = render.renderText('HELLO', 8);
  assert.deepEqual(degrade(img).data, img.data);
  const big = degrade(img, { scale: 1.5 });
  assert.deepEqual([big.width, big.height], [480, 12]);
  assert.throws(() => degrade(img, { scale: 0 }), RangeError);
});

test('degrade clamps to 0 and 255', () => {
  const img = render.renderText('HELLO', 4);
  const out = degrade(img, { offset: 300 });
  assert.ok(out.data.every((v) => v === 255));
  assert.ok(degrade(img, { offset: -300 }).data.every((v) => v === 0));
});

test('interp uses nearest end outside the range', () => {
  const pts = [[10, 100], [20, 200]];
  assert.equal(reader.interp(pts, 0), 100);
  assert.equal(reader.interp(pts, 30), 200);
  assert.equal(reader.interp(pts, 15), 150);
});

test('encoded strip has the documented size', () => {
  const img = render.renderText('HELLO', 16);
  assert.deepEqual([img.width, img.height], [640, 16]);
});
