'use strict';
// Performance benchmark: node bench.js [--size-mb 20] [--runs 7]
// Generates deterministic datasets, verifies output against a reference
// implementation, then times full process runs (startup + read + transform
// + write to a file), reporting the median.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MAIN = path.join(__dirname, 'main.js');
let sizeMB = 20;
let runs = 7;
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--size-mb') sizeMB = Number(argv[++i]);
  else if (argv[i] === '--runs') runs = Number(argv[++i]);
}
const TARGET = Math.floor(sizeMB * 1024 * 1024);

let seed = 123456789;
const rnd = () => {
  seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0;
  return seed / 4294967296;
};
const WORDS = ['the', 'quick', 'brown', 'fox', 'jumps', 'over', 'lazy', 'dog',
  'whitespace', 'squeezer', 'node', 'performance', 'benchmark', 'hello',
  'world', 'function', 'return', 'const', 'value', 'data'];
const word = () => WORDS[Math.floor(rnd() * WORDS.length)];
const words = (n) => Array.from({ length: n }, word);

function generate(kind) {
  seed = 123456789; // same stream for every dataset
  const lines = [];
  let len = 0;
  while (len < TARGET) {
    let line;
    switch (kind) {
      case 'clean': // already normalized
        line = words(5 + Math.floor(rnd() * 10)).join(' ');
        break;
      case 'prose': // typical mixed dirt
        line = words(5 + Math.floor(rnd() * 10)).join(' ');
        if (rnd() < 0.3) line = '  ' + line;
        if (rnd() < 0.2) line = line.replace(/ /g, () => (rnd() < 0.3 ? '  \t ' : ' '));
        if (rnd() < 0.2) line += ' \t ';
        if (rnd() < 0.05) line = '';
        if (rnd() < 0.03) line = '   \t  ';
        break;
      case 'ws-heavy': // long whitespace runs everywhere
        line = ' \t  ' + words(3 + Math.floor(rnd() * 6)).join('   \t\t    ') + '  \t ';
        if (rnd() < 0.1) line = '        \t\t       ';
        break;
      case 'tabs-indent': // tab-separated, tab-indented
        line = '\t\t' + words(4).join('\t') + '\t';
        break;
      case 'short-lines': // many short lines and blank lines
        line = (rnd() < 0.3 ? ' ' : '') + word() +
          (rnd() < 0.3 ? '\t' : '') +
          (rnd() < 0.2 ? '  ' + word() : '');
        if (rnd() < 0.1) line = '';
        break;
      case 'unicode': // clean UTF-8 multibyte content
        line = words(6).join(' ') + ' 南京 鸭血粉丝汤 café';
        break;
      default:
        throw new Error(kind);
    }
    lines.push(line);
    len += Buffer.byteLength(line) + 1;
  }
  return Buffer.from(lines.join('\n'), 'utf8'); // no trailing newline
}

function reference(buf) {
  return Buffer.from(
    buf.toString('utf8')
      .split('\n')
      .map((l) => l.replace(/^[ \t]+|[ \t]+$/g, '').replace(/[ \t]+/g, ' '))
      .join('\n'),
    'utf8'
  );
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-squeezer-bench-'));
const inPath = path.join(tmp, 'in.txt');
const outPath = path.join(tmp, 'out.txt');

console.log(`node ${process.version}, target ~${sizeMB} MiB per dataset, ${runs} runs, median reported`);
console.log('dataset        input MiB  output MiB   median ms   MiB/s (in)');
for (const kind of ['clean', 'prose', 'ws-heavy', 'tabs-indent', 'short-lines', 'unicode']) {
  const data = generate(kind);
  fs.writeFileSync(inPath, data);
  const expected = reference(data);

  const times = [];
  for (let r = 0; r < runs; r++) {
    const outFd = fs.openSync(outPath, 'w');
    const t0 = process.hrtime.bigint();
    const res = spawnSync(process.execPath, [MAIN, inPath], { stdio: ['ignore', outFd, 'inherit'] });
    const t1 = process.hrtime.bigint();
    fs.closeSync(outFd);
    if (res.status !== 0) throw new Error(`${kind}: exit ${res.status}`);
    times.push(Number(t1 - t0) / 1e6);
  }
  const out = fs.readFileSync(outPath);
  if (!out.equals(expected)) throw new Error(`${kind}: output mismatch vs reference`);
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)];
  const mib = data.length / 1048576;
  console.log(
    `${kind.padEnd(14)} ${mib.toFixed(1).padStart(8)}  ${(out.length / 1048576).toFixed(1).padStart(9)}` +
    `   ${median.toFixed(1).padStart(9)}   ${(mib / (median / 1000)).toFixed(0).padStart(6)}`
  );
}
fs.rmSync(tmp, { recursive: true, force: true });
