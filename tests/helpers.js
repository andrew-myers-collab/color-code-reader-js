'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { main, analyzeFile, ROOT } = require('../src/cli');

const CLI = path.join(ROOT, 'bin', 'cli.js');
const sample = (rel) => path.join(ROOT, 'samples', rel);
const norm = (s) => s.replace(/\r\n/g, '\n');

// Run the CLI in this process. Returns {code, stdout, stderr}.
const run = (...argv) => main(argv.map(String));

// Run the real entry point as a child process.
function spawnCli(args, cwd = ROOT) {
  const p = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });
  return { code: p.status, stdout: norm(p.stdout), stderr: norm(p.stderr) };
}

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ccr-'));
const analyzeSample = (rel) => analyzeFile(sample(rel));
const ids = (a) => a.findings.map((f) => f.id);

module.exports = { ROOT, CLI, sample, norm, run, spawnCli, tmpDir, analyzeSample, ids };
