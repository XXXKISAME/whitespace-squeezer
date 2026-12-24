// Whitespace Squeezer — fastest Node 22 whitespace normalizer.
//
// Grader interface: no arguments; reads the single /input/<id>.in file and
// writes the normalized text to /output/<id>.out. With a file path argument
// (local use / tests) it reads that file and writes to stdout instead.
//
// Normalization: every run of spaces/tabs collapses to a single space, each
// line is trimmed of leading/trailing spaces/tabs, blank lines and the line
// structure are preserved exactly, and no trailing newline is added. Only
// space (0x20) and tab (0x09) are whitespace; every other byte — including
// all UTF-8 multibyte sequences, which never contain 0x09/0x0A/0x20 — is
// preserved verbatim, so scanning raw bytes is exact and avoids decoding.
//
// Speed: a single tight byte loop compacts the input buffer in place (the
// output is never longer than the input), plus a clean-prefix skip: a native
// regex scan over a latin1 view (one char per byte, so indexes are byte
// offsets) locates the first "dirty" spot and only the suffix from that line
// is processed; a fully clean file is written out as-is, and a 64 KiB head
// sample avoids the full scan when the file is dirty from the start.
const fs = require('node:fs');

const arg: string | undefined = process.argv[2];
let inPath: string;
let outPath: string | null = null;
if (arg !== undefined) {
  inPath = arg;
} else {
  const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  const names = fs.readdirSync(inDir).filter((name: string) => name.endsWith('.in'));
  const name = names[0];
  if (name === undefined) process.exit(0);
  inPath = inDir + '/' + name;
  outPath = outDir + '/' + name.slice(0, -3) + '.out';
}

const b: Buffer = fs.readFileSync(inPath);
const n: number = b.length;
let start = 0; // first byte that may need rewriting; b[0..start) is clean
let out = n; // output length; stays n when the file is already clean

if (n > 65536) {
  // Dirty = tab anywhere, 2+ spaces, or a space at a line start/end.
  const DIRTY = /\t| {2,}|^ | $/m;
  if (b.subarray(0, 65536).toString('latin1').search(DIRTY) === -1) {
    const idx = b.toString('latin1').search(DIRTY);
    if (idx !== -1) {
      // Restart at the beginning of the dirty line: the clean prefix ends
      // with '\n' (or is empty), so the loop state there is fresh.
      start = b.lastIndexOf(10, idx) + 1;
    } else {
      start = n; // fully clean: write the buffer unchanged
    }
  }
}

if (start < n) {
  let o = start; // write cursor; o <= i always, so in-place is safe
  let pending = 0; // a whitespace run after content may become one space
  let has = 0; // current line has content (leading ws is dropped)
  for (let i = start; i < n; i++) {
    const c = b[i];
    if (c === 32 || c === 9) {
      pending = has;
    } else if (c === 10) {
      pending = 0;
      has = 0;
      b[o++] = 10;
    } else {
      if (pending) {
        b[o++] = 32;
        pending = 0;
      }
      b[o++] = c;
      has = 1;
    }
  }
  out = o;
}

if (outPath !== null) {
  fs.mkdirSync(outPath.slice(0, outPath.lastIndexOf('/')), { recursive: true });
  fs.writeFileSync(outPath, b.subarray(0, out));
} else if (out > 0) {
  let written = 0;
  try {
    while (written < out) {
      written += fs.writeSync(1, b, written, out - written);
    }
  } catch (err) {
    // Non-blocking stdout pipe: hand the remainder to the async writer.
    if ((err as NodeJS.ErrnoException).code !== 'EAGAIN') throw err;
    process.stdout.write(b.subarray(written, out));
  }
}
