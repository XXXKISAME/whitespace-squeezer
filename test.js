'use strict';
// Correctness tests: node test.js
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MAIN = path.join(__dirname, 'main.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-squeezer-test-'));
const inputPath = path.join(tmp, 'input.txt');

function run(input) {
  fs.writeFileSync(inputPath, input);
  const r = spawnSync(process.execPath, [MAIN, inputPath], { maxBuffer: 64 * 1024 * 1024 });
  assert.strictEqual(r.status, 0, `exit ${r.status}: ${r.stderr}`);
  assert.strictEqual(r.stderr.length, 0, `unexpected stderr: ${r.stderr}`);
  return r.stdout; // Buffer, exact bytes (stdout captured via pipe)
}

function reference(s) {
  return s
    .split('\n')
    .map((line) => line.replace(/^[ \t]+|[ \t]+$/g, '').replace(/[ \t]+/g, ' '))
    .join('\n');
}

const cases = [
  ['empty file', '', ''],
  ['single newline', '\n', '\n'],
  ['blank lines only', '\n\n\n', '\n\n\n'],
  ['no trailing newline added', 'hello', 'hello'],
  ['trailing newline preserved', 'hello\n', 'hello\n'],
  ['trailing blank line preserved', 'hello\n\n', 'hello\n\n'],
  ['leading/trailing spaces', '   hello world   ', 'hello world'],
  ['leading/trailing tabs', '\t\thello\tworld\t\t', 'hello world'],
  ['mixed run compressed', 'a \t  \t b\t\tc  d', 'a b c d'],
  ['single tab becomes single space', 'a\tb', 'a b'],
  ['single space unchanged', 'a b c', 'a b c'],
  ['all-whitespace line becomes empty', 'a\n   \t  \nb', 'a\n\nb'],
  ['all-whitespace file, no newline', '  \t   ', ''],
  ['all-whitespace file, with newline', '  \t  \n \t ', '\n'],
  ['blank lines kept between content', 'a\n\n\nb\n', 'a\n\n\nb\n'],
  ['indent and trailing ws per line', '  a  b  \n\tc\td\t\n  e', 'a b\nc d\ne'],
  ['CRLF-free multi-line', 'one  two\nthree\tfour\nfive', 'one two\nthree four\nfive'],
  ['utf-8 preserved', '  南京\t鸭血粉丝汤  好吃  \n  café ☕  ', '南京 鸭血粉丝汤 好吃\ncafé ☕'],
  ['punctuation untouched', '  a,b...  c!  ', 'a,b... c!'],
  ['only spaces and newlines', ' \n  \n\t\n', '\n\n\n'],
  ['word then ws then EOF', 'abc   \t', 'abc'],
  ['ws then word then newline', '\t abc\n', 'abc\n'],
];

let passed = 0;
for (const [name, input, expected] of cases) {
  const out = run(Buffer.from(input, 'utf8'));
  assert.ok(
    out.equals(Buffer.from(expected, 'utf8')),
    `${name}: got ${JSON.stringify(out.toString('utf8'))}, want ${JSON.stringify(expected)}`
  );
  passed++;
}

// Deterministic fuzz vs. the split/regex reference (small inputs, many shapes).
let seed = 0x12345678;
const rnd = () => {
  seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0;
  return seed / 4294967296;
};
const alphabet = ['a', 'bb', ' ', '  ', '\t', '\t\t', ' \t ', '\n', '\n\n', '南京', 'é', '.', 'x'];
for (let iter = 0; iter < 300; iter++) {
  const n = Math.floor(rnd() * 200);
  let s = '';
  for (let i = 0; i < n; i++) s += alphabet[Math.floor(rnd() * alphabet.length)];
  const out = run(Buffer.from(s, 'utf8')).toString('utf8');
  assert.strictEqual(out, reference(s), `fuzz #${iter}: ${JSON.stringify(s)}`);
  passed++;
}

// Larger input through a pipe (exceeds pipe buffer; exercises partial writes).
{
  let s = '';
  while (s.length < 5 * 1024 * 1024) {
    s += '  the\t quick   brown fox  \n\n\tjumps   over\t\tthe lazy dog   \n';
  }
  const out = run(Buffer.from(s, 'utf8'));
  assert.ok(out.equals(Buffer.from(reference(s), 'utf8')), 'large pipe input mismatch');
  passed++;
}

// Large inputs exercising the clean-prefix skip (>64 KiB head sample):
// fully clean, dirty only near the end, and dirt crossing the sample edge.
{
  const cleanLine = 'the quick brown fox jumps over the lazy dog\n';
  const clean = cleanLine.repeat(50000); // ~2.2 MB, already normalized
  const variants = [
    clean,
    clean + '  dirty\t\tline  \n',
    clean.slice(0, 1000000) + '  dirty  \n' + clean.slice(1000000),
    'a'.repeat(65535) + '  b\n' + clean, // double space crosses 64 KiB edge
    'a'.repeat(65534) + ' \n' + clean, // trailing space at the edge
    'a'.repeat(65535) + '\n b\n' + clean, // leading space just past the edge
    cleanLine.repeat(2000) + '\t' + clean, // first dirt is a lone tab
    'x'.repeat(65536), // exactly sample size, clean, no newline
    'x'.repeat(65537) + '  ', // just over, trailing dirt at EOF
  ];
  for (const [i, s] of variants.entries()) {
    const out = run(Buffer.from(s, 'utf8'));
    assert.ok(out.equals(Buffer.from(reference(s), 'utf8')), `large variant #${i} mismatch`);
    passed++;
  }
}

// Missing argument: non-zero exit, usage on stderr, nothing on stdout.
{
  const r = spawnSync(process.execPath, [MAIN]);
  assert.notStrictEqual(r.status, 0);
  assert.strictEqual(r.stdout.length, 0);
  passed++;
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`all ${passed} tests passed`);
