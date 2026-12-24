[![make.fun](https://make.fun/badge/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36/XXXKISAME/whitespace-squeezer/rank.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36/leaderboard)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36/XXXKISAME/whitespace-squeezer/reward.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36)

# Whitespace Squeezer

Fastest Node (≥22) whitespace normalizer. Standard library only, no network,
fully deterministic.

## Usage

```sh
node main.js <file> > normalized.txt
# or, since main.js is executable:
./main.js <file> > normalized.txt
```

The input file is UTF-8, 0–50 MB, with `\n` line endings. The normalized
result is written to stdout:

- every run of spaces/tabs is compressed to a single space,
- each line is trimmed of leading/trailing spaces/tabs,
- blank lines and the overall line structure are preserved exactly,
- no trailing newline is added (an existing one is preserved).

Example (`␣` = space, `⇥` = tab):

```
␣␣hello⇥⇥world␣␣        hello world
⇥⇥                        →
␣␣南京⇥鸭血粉丝汤␣       南京 鸭血粉丝汤
```

Only space (U+0020) and tab (U+0009) are treated as whitespace; every other
byte — including all UTF-8 multibyte sequences — is preserved verbatim.

## Why it is fast

1. **Byte-level, in place.** Only bytes `0x09` (tab), `0x0A` (`\n`) and
   `0x20` (space) are special, and UTF-8 multibyte sequences never contain
   those byte values, so scanning raw bytes is exact for UTF-8 input and
   avoids decoding/re-encoding the file. Output is never longer than input,
   so a single tight loop compacts the input buffer in place — no
   `split('\n')`, no per-line strings, no regex replace over the payload.
   The loop was selected by benchmarking several formulations (state flags,
   lookup table, run-based copying, SWAR 4-byte skipping, span copying);
   the simple whitespace-first loop with a pending-space flag won on every
   dirty dataset. Two-pass regex replacement was 1.5–5× slower end-to-end
   on dirty inputs because every whitespace run is a regex match, and the
   naive `split`/`trim`/`replace`/`join` version was ~7–10× slower.
2. **Clean-prefix skip.** A native regex scan over a latin1 view of the
   bytes (one char per byte, so match indexes are byte offsets) finds the
   first "dirty" spot: a tab, a double space, or a space at a line
   start/end. Everything before that line is already normalized and is
   left untouched; a fully clean file is written out as-is. The scan stops
   at the first dirty spot, and a 64 KiB head sample skips the full scan
   entirely when the file is dirty from the start, so dirty inputs pay
   essentially nothing for this optimization.
3. **Minimal startup and I/O.** One `require`, one `readFileSync`, one
   synchronous write loop (with an async fallback if stdout is a
   non-blocking pipe).

Memory use is the input buffer plus, for large mostly-clean files, one
latin1 string view of the same size used for the dirty-spot scan.

## Tests

```sh
node test.js   # or: npm test
```

333 checks: exact-byte cases (empty file, blank lines, no trailing newline
added, trailing newline preserved, all-whitespace lines/files, tabs, UTF-8),
300 deterministic fuzz inputs compared against a `split`/regex reference,
a 5 MB input through a pipe, large clean / dirty-at-the-end /
dirt-crossing-the-64 KiB-sample-edge inputs, and the missing-argument error.

## Benchmark

```sh
node bench.js                    # ~20 MiB per dataset, 7 runs, median
node bench.js --size-mb 50 --runs 3
```

The benchmark generates deterministic datasets, verifies the output against
a reference implementation, and times full process runs (startup + read +
transform + write to a file). Measured in this environment (Node v24.22.1;
the code uses only stable APIs and runs unchanged on Node 22):

```
node v24.22.1, target ~20 MiB per dataset, 7 runs, median reported
dataset        input MiB  output MiB   median ms   MiB/s (in)
clean              20.0       20.0       115.2      174
prose              20.0       19.1       154.4      130
ws-heavy           20.0        8.8       127.8      156
tabs-indent        20.0       18.0       142.9      140
short-lines        20.0       18.2       161.9      124
unicode            20.0       20.0       119.5      167
```

At the 50 MiB maximum size (`--size-mb 50 --runs 3`, same machine) medians
were 195–377 ms depending on dataset, output verified against the reference.

## Files

- `main.js` — the program (executable, no dependencies)
- `test.js` — correctness tests
- `bench.js` — performance benchmark
- `package.json` — metadata, `npm test` / `npm run bench`
- `LICENSE` — MIT
