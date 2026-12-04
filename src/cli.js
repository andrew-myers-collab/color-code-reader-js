'use strict';
// Command line: encode, decode, inspect, degrade, demo.
const fs = require('node:fs');
const path = require('node:path');
const checks = require('./checks');
const degradeLib = require('./degrade');
const image = require('./image');
const reader = require('./reader');
const render = require('./render');
const { round, fixed, roundTo } = require('./pynum');

const ROOT = path.resolve(__dirname, '..');
const PROG = 'color-code-reader-js';

// Exit code 2: bad arguments or a file that cannot be opened.
class UsageError extends Error {}

const fmt = (value, digits) => (value === null ? 'n/a' : digits === null ? String(value) : fixed(value, digits));
const reason = (err) => err.code || err.message;

function analyzeFile(file) {
  let img;
  try {
    img = image.load(file);
  } catch (err) {
    if (err instanceof image.ImageError) {
      return failedRead(`Image cannot be read: ${err.message}.`);
    }
    if (err.code) throw new UsageError(`cannot read ${file}: ${reason(err)}`);
    throw err;
  }
  return reader.analyze(img);
}

// An analysis that holds only a DEC001 finding.
function failedRead(message) {
  const a = reader.newAnalysis();
  a.findings.push(checks.make('DEC001', message));
  return a;
}

// Python-style float text: 16 prints as 16.0.
const floatText = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

function decodeJson(a) {
  const out = {
    text: reader.isOk(a) ? a.text : null,
    ok: reader.isOk(a),
    patches: a.n,
    patch_width: a.patchWidth === null ? null : `@@${floatText(roundTo(a.patchWidth, 2))}@@`,
    symbols: a.d,
    checksum: a.checksum,
    white_ratio: a.whiteRatio === null ? null : `@@${floatText(roundTo(a.whiteRatio, 2))}@@`,
    findings: a.findings.map((f) => ({ id: f.id, severity: f.severity, message: f.message, patch: f.patch })),
  };
  return JSON.stringify(out, null, 2).replace(/^( {2}"(?:patch_width|white_ratio)": )"@@(.+)@@"/gm, '$1$2');
}

function cmdDecode(args, io) {
  const a = analyzeFile(args.image);
  const ok = reader.isOk(a);
  if (args.speak) {
    io.out(ok ? a.text : checks.speakSentence(a.findings));
    return ok ? 0 : 1;
  }
  if (args.format === 'json') {
    io.out(decodeJson(a));
    return ok ? 0 : 1;
  }
  io.out(`text: ${ok ? a.text : '(not decoded)'}`);
  io.out(`patches: ${fmt(a.n, null)}, patch width: ${fmt(a.patchWidth, 1)} px, data symbols: ${fmt(a.d, null)}, checksum: ${a.checksum}`);
  io.out(`light: white ratio ${fmt(a.whiteRatio, 2)}, low-confidence patches: ${reader.lowConfidence(a)}`);
  for (const f of a.findings) io.out(checks.line(f));
  return ok ? 0 : 1;
}

function cmdInspect(args, io) {
  const a = analyzeFile(args.image);
  for (const p of a.patches) {
    io.out([p.index, p.role, p.raw.map((v) => round(v)).join(','),
      p.norm.map((v) => fixed(v, 2)).join(','), p.symbol, p.name, fixed(p.margin, 2)].join(' '));
  }
  for (const f of a.findings) io.out(checks.line(f));
  return reader.isOk(a) ? 0 : 1;
}

const badOut = (file) => !['.png', '.ppm'].includes(path.extname(file).toLowerCase());

function cmdEncode(args, io) {
  if ((args.text === null) === (args.infile === null)) {
    throw new UsageError('give the text or --in FILE, not both and not neither');
  }
  if (args.patch < render.MIN_PATCH) throw new UsageError(`--patch must be ${render.MIN_PATCH} or more`);
  if (badOut(args.out)) throw new UsageError('--out must end in .png or .ppm');
  let text = args.text;
  if (args.infile !== null) {
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(args.infile));
    } catch (err) {
      throw new UsageError(`cannot read ${args.infile}: ${reason(err)}`);
    }
    if (text.endsWith('\r\n')) text = text.slice(0, -2);
    else if (text.endsWith('\n')) text = text.slice(0, -1);
  }
  let img;
  try {
    img = render.renderText(text, args.patch);
  } catch (err) {
    if (!(err instanceof checks.CheckError)) throw err;
    io.err(checks.line(err.finding));
    return 1;
  }
  try {
    image.save(args.out, img);
  } catch (err) {
    throw new UsageError(`cannot write ${args.out}: ${reason(err)}`);
  }
  io.out(`wrote ${args.out} (${img.width / args.patch} patches, ${img.width} x ${img.height} px)`);
  return 0;
}

function cmdDegrade(args, io) {
  if (args.scale <= 0) throw new UsageError('--scale must be more than 0');
  if (args.noise < 0) throw new UsageError('--noise must be 0 or more');
  if (args.noise >= 2 ** 31) throw new UsageError('--noise must be below 2147483648');
  if (badOut(args.out)) throw new UsageError('--out must end in .png or .ppm');
  let img;
  try {
    img = image.load(args.image);
  } catch (err) {
    throw new UsageError(`cannot read ${args.image}: ${reason(err)}`);
  }
  const out = degradeLib.degrade(img, {
    gainFrom: args.gainFrom, gainTo: args.gainTo, cast: args.cast,
    offset: args.offset, noise: args.noise, seed: args.seed, scale: args.scale,
  });
  try {
    image.save(args.out, out);
  } catch (err) {
    throw new UsageError(`cannot write ${args.out}: ${reason(err)}`);
  }
  io.out(`wrote ${args.out} (${out.width} x ${out.height} px)`);
  return 0;
}

function cmdDemo(_args, io) {
  const files = [];
  for (const folder of ['clean', 'light']) {
    const dir = path.join(ROOT, 'samples', folder);
    if (!fs.existsSync(dir)) continue;
    fs.readdirSync(dir).filter((f) => f.includes('.')).sort().forEach((f) => files.push(`samples/${folder}/${f}`));
  }
  if (files.length === 0) throw new UsageError(`no sample files found in ${path.join(ROOT, 'samples')}`);
  let good = 0;
  for (const rel of files) {
    const a = analyzeFile(path.join(ROOT, rel));
    if (reader.isOk(a)) {
      good++;
      io.out(`${rel}  OK  "${a.text}"  white ratio ${fixed(a.whiteRatio, 2)}  low-confidence ${reader.lowConfidence(a)}`);
    } else {
      io.out(`${rel}  FAILED  ${a.findings.filter((f) => f.severity === 'error').map((f) => f.id).join(',')}`);
    }
  }
  io.out(`${good} of ${files.length} read`);
  return good === files.length ? 0 : 1;
}

// ---- Argument parsing (small subset of argparse behavior) ----

const INT_RE = /^\s*[+-]?\d+\s*$/;
const FLOAT_RE = /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/;

const toInt = (v) => {
  if (!INT_RE.test(v)) throw new UsageError(`invalid int value: '${v}'`);
  return Number(v);
};
const toFloat = (v) => {
  if (!FLOAT_RE.test(v)) throw new UsageError(`invalid float value: '${v}'`);
  return Number(v);
};
const toCast = (v) => {
  const parts = v.split(',');
  if (parts.length !== 3 || !parts.every((p) => FLOAT_RE.test(p))) {
    throw new UsageError('--cast: use three numbers, for example 1,0.8,0.6');
  }
  return parts.map(Number);
};
const toSeed = (v) => {
  if (!INT_RE.test(v)) throw new UsageError(`invalid int value: '${v}'`);
  return BigInt(v.trim());
};

// name -> [key, converter or null for a flag, default]
const COMMANDS = {
  encode: {
    positionals: [['text', true]],
    options: {
      '--in': ['infile', (v) => v, null], '--out': ['out', (v) => v, undefined],
      '--patch': ['patch', toInt, 16],
    },
    run: cmdEncode,
  },
  decode: {
    positionals: [['image', false]],
    options: {
      '--format': ['format', (v) => {
        if (v !== 'text' && v !== 'json') throw new UsageError(`invalid choice: '${v}' (choose from text, json)`);
        return v;
      }, 'text'],
      '--speak': ['speak', null, false],
    },
    run: cmdDecode,
  },
  inspect: { positionals: [['image', false]], options: {}, run: cmdInspect },
  degrade: {
    positionals: [['image', false]],
    options: {
      '--out': ['out', (v) => v, undefined], '--gain-from': ['gainFrom', toFloat, 1.0],
      '--gain-to': ['gainTo', toFloat, 1.0], '--cast': ['cast', toCast, [1.0, 1.0, 1.0]],
      '--offset': ['offset', toFloat, 0.0], '--noise': ['noise', toInt, 0],
      '--seed': ['seed', toSeed, 1n], '--scale': ['scale', toFloat, 1.0],
    },
    run: cmdDegrade,
  },
  demo: { positionals: [], options: {}, run: cmdDemo },
};

function parse(argv) {
  if (argv.length === 0) throw new UsageError(`the following arguments are required: command (${Object.keys(COMMANDS).join(', ')})`);
  const spec = COMMANDS[argv[0]];
  if (!spec) throw new UsageError(`invalid choice: '${argv[0]}' (choose from ${Object.keys(COMMANDS).join(', ')})`);
  const args = {};
  for (const [key, conv, dflt] of Object.values(spec.options)) args[key] = dflt;
  const given = [];
  const rest = argv.slice(1);
  for (let i = 0; i < rest.length; i++) {
    let tok = rest[i];
    if (tok.startsWith('--') && tok.length > 2) {
      let inline = null;
      const eq = tok.indexOf('=');
      if (eq > 0) { inline = tok.slice(eq + 1); tok = tok.slice(0, eq); }
      const opt = spec.options[tok];
      if (!opt) throw new UsageError(`unrecognized arguments: ${tok}`);
      const [key, conv] = opt;
      if (conv === null) { args[key] = true; continue; }
      let value = inline;
      if (value === null) {
        i++;
        if (i >= rest.length || (rest[i].startsWith('-') && !FLOAT_RE.test(rest[i]))) {
          throw new UsageError(`argument ${tok}: expected one argument`);
        }
        value = rest[i];
      }
      args[key] = conv(value);
    } else if (tok.startsWith('-') && tok.length > 1 && !FLOAT_RE.test(tok)) {
      throw new UsageError(`unrecognized arguments: ${tok}`);
    } else {
      given.push(tok);
    }
  }
  const slots = spec.positionals;
  const required = slots.filter(([, optional]) => !optional).length;
  if (given.length > slots.length) throw new UsageError(`unrecognized arguments: ${given.slice(slots.length).join(' ')}`);
  if (given.length < required) throw new UsageError(`the following arguments are required: ${slots[given.length][0]}`);
  slots.forEach(([name], i) => { args[name] = i < given.length ? given[i] : null; });
  for (const [flag, [key, , dflt]] of Object.entries(spec.options)) {
    if (dflt === undefined && args[key] === undefined) throw new UsageError(`the following arguments are required: ${flag}`);
  }
  return { command: argv[0], args, run: spec.run };
}

// Run the CLI. Returns {code, stdout, stderr}; nothing is printed here.
function main(argv) {
  const out = [];
  const err = [];
  const io = { out: (s) => out.push(`${s}\n`), err: (s) => err.push(`${s}\n`) };
  let code;
  try {
    const { args, run } = parse(argv);
    code = run(args, io);
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    err.push(`${PROG}: error: ${e.message}\n`);
    code = 2;
  }
  return { code, stdout: out.join(''), stderr: err.join('') };
}

module.exports = { main, analyzeFile, ROOT };
