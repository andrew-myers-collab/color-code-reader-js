'use strict';
// Input errors give the documented exit codes: 0, 1, or 2.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { run, sample, tmpDir, spawnCli } = require('./helpers');

test('missing file gives exit 2', () => {
  const r = run('decode', sample('nope.png'));
  assert.equal(r.code, 2);
  assert.match(r.stderr, /error:/);
});

test('empty file is an unreadable image: exit 1 with DEC001', () => {
  const dir = tmpDir();
  const f = path.join(dir, 'empty.png');
  fs.writeFileSync(f, '');
  const r = run('decode', f);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /DEC001 error: Image cannot be read: bad PNG signature\./);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('bad PPM header gives DEC001', () => {
  const dir = tmpDir();
  const f = path.join(dir, 'bad.ppm');
  fs.writeFileSync(f, 'P6\n12 x\n255\n');
  const r = run('decode', f);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /DEC001 error: Image cannot be read: bad number in PPM header\./);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('wrong options give exit 2', () => {
  assert.equal(run('encode', '--out', 'x.png').code, 2);
  assert.equal(run('encode', 'HI', '--out', 'x.png', '--patch', '3').code, 2);
  assert.equal(run('encode', 'HI', '--out', 'x.txt').code, 2);
  assert.equal(run('encode', 'HI', '--in', 'f.txt', '--out', 'x.png').code, 2);
  assert.equal(run('encode', 'HI').code, 2);
  assert.equal(run('bogus').code, 2);
  assert.equal(run().code, 2);
  assert.equal(run('decode').code, 2);
  assert.equal(run('decode', sample('clean/hello.png'), '--format', 'xml').code, 2);
  assert.equal(run('decode', sample('clean/hello.png'), '--nope').code, 2);
  assert.equal(run('encode', 'HI', '--out', 'x.png', '--patch', 'abc').code, 2);
});

test('bad degrade values give exit 2', () => {
  const out = path.join(tmpDir(), 'd.png');
  const src = sample('clean/hello.png');
  assert.equal(run('degrade', src, '--out', out, '--cast', '1,2').code, 2);
  assert.equal(run('degrade', src, '--out', out, '--scale', '0').code, 2);
  assert.equal(run('degrade', src, '--out', out, '--noise', '-1').code, 2);
  assert.equal(run('degrade', src, '--out', 'd.jpg').code, 2);
  assert.equal(run('degrade', sample('nope.png'), '--out', out).code, 2);
  assert.equal(run('degrade', src).code, 2);
});

test('too-long text gives exit 1 and ENC001 on stderr', () => {
  const out = path.join(tmpDir(), 'o.png');
  const r = run('encode', 'a'.repeat(1025), '--out', out);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /ENC001 error: Text is 1025 bytes/);
  assert.ok(!fs.existsSync(out));
});

test('encode and decode round trip for PNG and PPM', () => {
  const dir = tmpDir();
  for (const name of ['a.png', 'a.ppm']) {
    const out = path.join(dir, name);
    assert.equal(run('encode', 'Shelf 12 ✓', '--out', out).code, 0);
    const r = run('decode', out, '--speak');
    assert.deepEqual([r.code, r.stdout], [0, 'Shelf 12 ✓\n']);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('encode --in strips one final newline', () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'in.txt'), 'Room 4B\r\n');
  const out = path.join(dir, 'o.png');
  assert.equal(run('encode', '--in', path.join(dir, 'in.txt'), '--out', out, '--patch', '8').code, 0);
  assert.equal(run('decode', out, '--speak').stdout, 'Room 4B\n');
  assert.equal(run('encode', '--in', path.join(dir, 'missing.txt'), '--out', out).code, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('speak failure sentence and text mode have no ANSI codes', () => {
  const r = run('decode', sample('defects/flip.png'), '--speak');
  assert.deepEqual([r.code, r.stdout], [1, 'Could not read the code: the checksum does not match.\n']);
  for (const rel of ['clean/hello.png', 'light/gradient.png', 'defects/flip.png']) {
    assert.ok(!run('decode', sample(rel)).stdout.includes('\x1b'));
  }
});

test('degraded copy still decodes', () => {
  const out = path.join(tmpDir(), 'd.png');
  const r = run('degrade', sample('clean/hello.png'), '--out', out, '--gain-from', '1.0', '--gain-to', '0.5',
    '--cast', '1,0.9,0.8', '--noise', '5', '--seed', '2');
  assert.equal(r.code, 0);
  assert.equal(run('decode', out, '--speak').stdout, 'HELLO\n');
});

test('option values with = and negative numbers are accepted', () => {
  const out = path.join(tmpDir(), 'd.ppm');
  assert.equal(run('degrade', sample('clean/hello.png'), `--out=${out}`, '--offset', '-5').code, 0);
});

test('demo exits 0 through the real entry point', () => {
  const r = spawnCli(['demo']);
  assert.equal(r.code, 0);
  assert.equal(r.stdout.split('\n').filter(Boolean).length, 10);
  assert.ok(r.stdout.endsWith('9 of 9 read\n'));
});

test('decode exit code is 1 for an error finding and 0 for a warning', () => {
  assert.equal(run('decode', sample('light/gradient.png')).code, 0);
  assert.equal(run('decode', sample('defects/lowconf.png')).code, 0);
  assert.equal(run('decode', sample('defects/flip.png')).code, 1);
  assert.equal(run('inspect', sample('defects/flip.png')).code, 1);
});
