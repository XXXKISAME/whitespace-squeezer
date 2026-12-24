#!/usr/bin/env node
'use strict';
/*
 * Whitespace Squeezer — fastest Node (>=22) whitespace normalizer.
 *
 * Usage: node main.js <file>
 *
 * Reads a UTF-8 file (0–50 MB, '\n' line endings) and writes to stdout:
 *   - every run of spaces/tabs compressed to a single space,
 *   - each line trimmed of leading/trailing spaces/tabs,
 *   - blank lines and the line structure preserved exactly,
 *   - no trailing newline added (an existing one is preserved).
 *
 * How it is fast:
 *   1. Byte-level, in place. Only bytes 0x09 (tab), 0x0A ('\n') and 0x20
 *      (space) are special. UTF-8 multibyte sequences never contain those
 *      byte values, so scanning raw bytes is exact for UTF-8 input and
 *      avoids decoding/re-encoding the whole file. The output is never
 *      longer than the input, so compaction happens in the input buffer
 *      with a single tight loop and no per-line allocation.
 *   2. Clean-prefix skip. A native regex scan over a latin1 view of the
 *      bytes (one char per byte, so indexes are byte offsets) locates the
 *      first "dirty" spot — a tab, a double space, or a leading/trailing
 *      space. Everything before that line is already normalized and is
 *      left untouched; a fully clean file is written out as-is. The scan
 *      stops at the first dirty spot, and a 64 KiB head sample avoids the
 *      full scan entirely when the file is dirty from the start.
 *   3. Minimal startup and I/O: one require, one read, one write.
 */
const fs = require('node:fs');

const file = process.argv[2];
if (file === undefined) {
  process.stderr.write('usage: node main.js <file>\n');
  process.exitCode = 2;
} else {
  const b = fs.readFileSync(file);
  const n = b.length;
  let start = 0; // first byte that may need rewriting; b[0..start) is clean
  let out = n; // output length; stays n when the file is already clean

  if (n > 65536) {
    // Dirty = tab anywhere, 2+ spaces, or a space at a line start/end.
    // (False positives, e.g. a space before a stray '\r', are harmless:
    // they only shrink the skipped prefix.)
    const DIRTY = /\t| {2,}|^ | $/m;
    if (b.subarray(0, 65536).toString('latin1').search(DIRTY) === -1) {
      const idx = b.toString('latin1').search(DIRTY);
      if (idx !== -1) {
        // Restart at the beginning of the dirty line: the clean prefix
        // ends with '\n' (or is empty), so the loop state there is fresh.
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

  if (out > 0) {
    let written = 0;
    try {
      while (written < out) {
        written += fs.writeSync(1, b, written, out - written);
      }
    } catch (err) {
      // Non-blocking stdout pipe: hand the remainder to the async writer,
      // which drains it before the process exits.
      if (err.code !== 'EAGAIN') throw err;
      process.stdout.write(b.subarray(written, out));
    }
  }
}
