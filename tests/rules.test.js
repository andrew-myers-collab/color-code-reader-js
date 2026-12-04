'use strict';
// One test group per rule ID: it fires, and it does not fire.
const test = require('node:test');
const assert = require('node:assert/strict');
const { analyzeSample, ids } = require('./helpers');
const codec = require('../src/codec');
const render = require('../src/render');
const reader = require('../src/reader');
const checks = require('../src/checks');
const { Image } = require('../src/image');

const analyzeImage = (img) => reader.analyze(img);

test('ENC001 fires above 1024 bytes and not at 1024', () => {
  assert.throws(() => render.renderText('a'.repeat(1025)),
    (e) => e instanceof checks.CheckError && e.finding.id === 'ENC001' &&
      e.finding.message === 'Text is 1025 bytes. The limit is 1024 bytes.');
  assert.doesNotThrow(() => render.renderText('a'.repeat(1024)));
});

test('ENC001 counts UTF-8 bytes, not characters', () => {
  assert.throws(() => render.renderText('é'.repeat(513)), (e) => e.finding.id === 'ENC001');
  assert.doesNotThrow(() => render.renderText('é'.repeat(512)));
});

test('DEC001 fires for a text file and a bad chunk CRC, not for a good PNG', () => {
  assert.deepEqual(ids(analyzeSample('defects/notpng.png')), ['DEC001']);
  const bad = analyzeSample('defects/badchunk.png');
  assert.deepEqual(ids(bad), ['DEC001']);
  assert.equal(bad.findings[0].message, 'Image cannot be read: bad CRC in PNG chunk IDAT.');
  assert.deepEqual(ids(analyzeSample('clean/hello.png')), []);
});

test('DEC002 fires for a strip with no contrast and for a black first patch', () => {
  const blank = new Image(640, 16, new Uint8Array(640 * 16 * 3).fill(255));
  assert.deepEqual(ids(analyzeImage(blank)), ['DEC002']);
  const colors = codec.stripSymbols(codec.textSymbols('HELLO')).map((s) => codec.PALETTE[s]);
  colors[0] = [0, 0, 0];
  const f = analyzeImage(render.drawColors(colors, 16)).findings[0];
  assert.equal(f.id, 'DEC002');
  assert.equal(f.message, 'The strip does not start with a white patch.');
  assert.deepEqual(ids(analyzeSample('clean/hello.png')), []);
});

test('DEC002 fires for fewer than four sync edges', () => {
  const colors = [[255, 255, 255], [0, 0, 0], [255, 255, 255], [255, 255, 255]];
  for (let i = 0; i < 20; i++) colors.push([255, 255, 255]);
  const f = analyzeImage(render.drawColors(colors, 16)).findings[0];
  assert.equal(f.id, 'DEC002');
});

test('DEC003 fires for a bad width and for an invalid patch count', () => {
  const hello = render.renderText('HELLO', 16);
  const w = hello.width - 5;
  const data = new Uint8Array(w * hello.height * 3);
  for (let y = 0; y < hello.height; y++) {
    data.set(hello.data.subarray(y * hello.width * 3, y * hello.width * 3 + w * 3), y * w * 3);
  }
  const cut = new Image(w, hello.height, data);
  const a = analyzeImage(cut);
  assert.deepEqual(ids(a), ['DEC003']);
  assert.equal(a.findings[0].message, 'Image width is not a whole number of patches.');
  const colors = [[255, 255, 255], [0, 0, 0], [255, 255, 255], [0, 0, 0]];
  while (colors.length < 25) colors.push([255, 255, 255]);
  const b = analyzeImage(render.drawColors(colors, 16));
  assert.deepEqual(ids(b), ['DEC003']);
  assert.equal(b.findings[0].message, 'A strip of 25 patches is not a valid layout.');
  assert.deepEqual(ids(analyzeSample('clean/hello.png')), []);
});

test('DEC004 fires for a dark white reference', () => {
  const dark = render.renderText('HELLO', 16);
  const faded = new Image(dark.width, dark.height, dark.data.map((v) => Math.round(v * 0.9 + 0)));
  assert.ok(!ids(analyzeImage(faded)).includes('DEC004'));
  // Blue channel range of 10 is below the minimum of 20, while the strip start still has contrast.
  const very = new Image(dark.width, dark.height, dark.data.map((v, i) => (i % 3 === 2 ? Math.min(v, 10) : v)));
  const a = analyzeImage(very);
  assert.ok(ids(a).includes('DEC004'));
  assert.equal(a.findings.find((f) => f.id === 'DEC004').message, 'White reference is too dark near patch 0.');
});

test('DEC005 fires when the length does not fit, and not for a good strip', () => {
  const a = analyzeSample('defects/truncated.png');
  assert.ok(ids(a).includes('DEC005'));
  assert.equal(a.findings.find((f) => f.id === 'DEC005').message,
    'Length does not fit the strip: 88 bits needed, 72 bits available.');
  assert.ok(!ids(analyzeSample('clean/hello.png')).includes('DEC005'));
});

test('DEC006 fires for a flipped data symbol and not for a good strip', () => {
  const a = analyzeSample('defects/flip.png');
  assert.deepEqual(ids(a), ['DEC006']);
  assert.equal(a.checksum, 'fail');
  assert.equal(analyzeSample('clean/hello.png').checksum, 'ok');
});

test('DEC007 fires for a payload that is not UTF-8', () => {
  const a = analyzeSample('defects/badutf8.png');
  assert.deepEqual(ids(a), ['DEC007']);
  assert.equal(a.text, null);
  assert.equal(a.checksum, 'ok');
});

test('DEC007 does not fire for a payload that starts with a byte order mark', () => {
  const syms = codec.frameSymbols(Buffer.from([0xef, 0xbb, 0xbf, 0x41]));
  const a = analyzeImage(render.renderSymbols(syms, 16));
  assert.deepEqual(ids(a), []);
  assert.equal(a.text, '﻿A');
});

test('DEC010 fires for a weak patch and not for a clean one', () => {
  const a = analyzeSample('defects/lowconf.png');
  assert.deepEqual(ids(a), ['DEC010']);
  assert.equal(a.findings[0].patch, 18);
  assert.equal(a.findings[0].message, 'Low confidence at patch 18 (margin 0.11).');
  assert.ok(reader.isOk(a));
  assert.deepEqual(ids(analyzeSample('clean/hello.png')), []);
});

test('DEC011 fires above a white ratio of 2.0 and not below', () => {
  const a = analyzeSample('light/gradient.png');
  assert.deepEqual(ids(a), ['DEC011']);
  assert.equal(a.findings[0].message, 'Strong uneven light: white ratio 2.80.');
  assert.deepEqual(ids(analyzeSample('light/noise.png')), []);
  assert.deepEqual(ids(analyzeSample('light/combined.png')), ['DEC011']);
});

test('findings are sorted by id', () => {
  const a = analyzeSample('defects/truncated.png');
  assert.deepEqual(ids(a), ['DEC004', 'DEC005']);
});

test('speak sentence follows the order of the original', () => {
  const f = (id) => checks.make(id, 'x');
  assert.equal(checks.speakSentence([f('DEC006'), f('DEC002')]),
    'Could not read the code: the start marker was not found.');
  assert.equal(checks.speakSentence([f('DEC011')]), 'Could not read the code.');
});
