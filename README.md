# Whitespace Squeezer

Fastest Node normalizer: collapse every run of consecutive spaces/tabs to a
single space, trim each line, keep empty lines empty and the line structure
unchanged (never add/remove newlines, never add a trailing newline the input
lacks). Least CPU time wins; output must be byte-exact.

## Usage

```sh
node main.js <path-to-utf8-text-file> > normalized.txt
```

Exactly one CLI argument (the input path, 0 B–50 MB, UTF-8, `\n` line
endings). Normalized text is written to stdout, exit code 0. Node stdlib
only, no network, deterministic.

## Interpretation notes

- Only space/tab runs collapse. Other ASCII whitespace (`\r`, `\v`, `\f`)
  counts as whitespace for trimming at line edges — so CRLF-ish endings
  normalize cleanly — but is preserved byte-exact in a line's interior.
- Every other byte passes through unchanged, including all bytes of
  multi-byte UTF-8 sequences and non-breaking spaces, so Unicode content is
  preserved byte-exact. Nothing is decoded or re-encoded.

## Approach

One in-place pass over the file `Buffer` (`main.js`, CommonJS for slightly
faster startup than ESM):

- The write index never passes the read index (output is never longer than
  input), so no second buffer is allocated.
- Content runs (bytes `> 0x20`) use tight inner loops; while the write index
  still equals the read index (already-normalized prefix) a run is scanned
  with no writes at all.
- Space/tab runs are skipped in a tight loop and emitted as one tentative
  space. Whitespace after content is written tentatively and rewound if the
  line ends before more content arrives — that implements trailing trim,
  including mixed space/tab/`\r`/`\v`/`\f` sequences, with no lookahead and
  no pending-run storage however long the run is.
- Inner loops omit bounds checks (reading a Buffer past its end yields
  `undefined`, which fails every comparison).
- A 192 KiB sample (start/middle/end) of inputs over 1 MiB detects
  long-token files (most content bytes in runs of 64+), where switching a
  content run to native `copyWithin` after 32 fused bytes is faster;
  word-sized runs stay on the fused copy loop. The sample only chooses the
  copy strategy, never the output.

Regex alternatives were benchmarked and rejected: they only win on
already-normalized input and lose several-fold on input that actually needs
squeezing (see below), plus they pay UTF-8/latin1 decode and re-encode.

## Tests

```sh
node test.mjs   # 118 checks
```

Covers empty/whitespace-only files and lines, tabs, mixed runs, CRLF-ish
endings, interior `\r`/`\v`/`\f`, missing trailing newline, Unicode
(CJK, emoji, Burmese, combining marks, NBSP, RTL) byte-exactness, long
lines, huge whitespace runs, many lines, >1 MiB inputs (both copy
strategies), and 60 pseudo-random inputs cross-checked against a reference
implementation.

## Benchmark (50 MB synthetic, this machine, best of 5)

In-process transform only (byte loop includes a fresh-buffer copy; regex
variant is latin1 decode + `replaceAll('\t',' ')` + one fixed-replacement
regex, excluding the ~55 ms re-encode):

| input shape | this byte loop | regex variant |
| --- | ---: | ---: |
| prose (mixed spaces/tabs, ragged edges) | 238 ms | 1104 ms |
| heavy whitespace runs | 175 ms | 1356 ms |
| already normalized | 285 ms | 159 ms |
| long tokens (5 KB words, adaptive mode) | 110 ms | — |
| short lines | 299 ms | — |

End-to-end `node main.js <file> > /dev/null` (includes Node startup,
file read and stdout write; startup alone is ~110 ms on this shared-CPU
box):

| input shape | best of 5 |
| --- | ---: |
| prose | 346 ms |
| already normalized | 391 ms |
| heavy whitespace | 306 ms |
| long tokens | 236 ms |

Output on all four 50 MB files was verified byte-exact against an
independent Python reference implementation.

## License

MIT, alpha-hit (see `LICENSE`).
