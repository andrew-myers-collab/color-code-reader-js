'use strict';
// Each golden case ran in the original tool. The port must give the same output.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, norm, spawnCli, tmpDir } = require('./helpers');
const image = require('../src/image');

const GOLDEN = path.join(ROOT, 'golden');
const cases = JSON.parse(fs.readFileSync(path.join(GOLDEN, 'cases.json'), 'utf8'));

test('golden: at least 3 groups and 3 cases exist', () => {
  assert.ok(cases.length >= 3);
  assert.ok(new Set(cases.map((c) => c.group)).size >= 3);
});

for (const c of cases) {
  test(`golden ${c.name}`, () => {
    let cwd = ROOT;
    if (c.cwd === 'tmp') {
      cwd = tmpDir();
      fs.copyFileSync(path.join(ROOT, 'samples/clean/hello.ppm'), path.join(cwd, 'hello.ppm'));
    }
    const got = spawnCli(c.args, cwd);
    assert.equal(got.code, c.exit);
    assert.equal(got.stdout, norm(fs.readFileSync(path.join(GOLDEN, c.stdout), 'utf8')));
    assert.equal(got.stderr !== '', Boolean(c.stderr_nonempty));
    for (const [name, expected] of Object.entries(c.outputs || {})) {
      const want = fs.readFileSync(path.join(GOLDEN, expected));
      assert.deepEqual(fs.readFileSync(path.join(cwd, name)), want);
    }
    if (c.cwd === 'tmp') fs.rmSync(cwd, { recursive: true, force: true });
  });
}

test('golden: every sample image has a JSON golden case', () => {
  const names = new Set(cases.map((c) => c.name));
  for (const dir of ['clean', 'light', 'defects']) {
    for (const f of fs.readdirSync(path.join(ROOT, 'samples', dir))) {
      assert.ok(names.has(`decode_json_${dir}_${f.split('.')[0]}`), f);
    }
  }
  assert.ok(image); // image module loads
});
