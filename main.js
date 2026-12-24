#!/usr/bin/env node
'use strict';
// Whitespace Squeezer — fastest Node normalizer (stdlib only, deterministic).
//
// Usage: node main.js <path-to-utf8-text-file>
//
// Normalization, per line (line endings are already "\n"):
//   * every run of consecutive spaces/tabs collapses to a single space;
//   * each line is trimmed — no leading/trailing whitespace;
//   * empty lines stay empty, line structure is unchanged, and no trailing
//     newline is added that the input lacks.
// Other ASCII whitespace (\r, \v, \f) counts as whitespace for trimming at
// line edges (so CRLF-ish endings normalize cleanly) but is preserved
// byte-exact in a line's interior, since only space/tab runs collapse.
// Every other byte — including all bytes of multi-byte UTF-8 sequences —
// passes through unchanged, so output is byte-exact for any UTF-8 content.
//
// Algorithm: one in-place pass over the file Buffer. The write index never
// passes the read index (output is never longer than input), so no second
// buffer is allocated and nothing is decoded/re-encoded. Content runs use
// tight inner loops and are skipped with no writes at all while the write
// index still equals the read index (already-normalized prefix). Whitespace
// after content is written tentatively and rewound if the line ends before
// more content arrives, which implements trailing trim — including mixed
// space/tab/\r/\v/\f sequences — with no lookahead and no pending-run
// storage, however long the run is. Inner loops omit bounds checks: reading
// a Buffer past its end yields undefined, which fails every comparison.
//
// A 192 KiB sample (start/middle/end) of large inputs detects long-token
// files (most content bytes in runs of 64+), where switching a content run
// to native copyWithin after 32 fused bytes is faster; ordinary word-sized
// runs stay on the fused copy loop, which benchmarks faster for them. The
// sample only chooses the copy strategy, never the output.
const fs = require('node:fs');

const buf = fs.readFileSync(process.argv[2]);
const n = buf.length;

let longMode = false;
if (n > 1048576) {
  let longBytes = 0;
  let contentBytes = 0;
  const starts = [0, (n >> 1) - 32768, n - 65536];
  for (let s = 0; s < 3; s++) {
    const end = starts[s] + 65536;
    let run = 0;
    for (let i = starts[s]; i < end; i++) {
      if (buf[i] > 32) {
        run++;
      } else if (run > 0) {
        contentBytes += run;
        if (run >= 64) longBytes += run;
        run = 0;
      }
    }
    if (run > 0) {
      contentBytes += run;
      if (run >= 64) longBytes += run;
    }
  }
  longMode = contentBytes > 0 && longBytes * 4 > contentBytes;
}

let w = 0; // write index
let i = 0; // read index
let hasContent = false; // current line has emitted content
let pendingStart = -1; // w at start of tentative trailing whitespace, or -1
let lastWasSpace = false; // tentative whitespace last emitted a collapsed space

while (i < n) {
  const c = buf[i];
  if (c > 32) {
    // Content run (all bytes > 0x20, incl. UTF-8 lead/continuation bytes).
    pendingStart = -1;
    lastWasSpace = false;
    hasContent = true;
    if (w === i) {
      do i++; while (buf[i] > 32);
      w = i;
    } else if (longMode) {
      let k = 0;
      while (k < 32 && buf[i] > 32) {
        buf[w++] = buf[i++];
        k++;
      }
      if (buf[i] > 32) {
        const start = i;
        do i++; while (buf[i] > 32);
        buf.copyWithin(w, start, i);
        w += i - start;
      }
    } else {
      do buf[w++] = buf[i++]; while (buf[i] > 32);
    }
  } else if (c === 32 || c === 9) {
    // Space/tab run: collapse to one tentative space (never leading).
    do i++; while (buf[i] === 32 || buf[i] === 9);
    if (hasContent && !lastWasSpace) {
      if (pendingStart < 0) pendingStart = w;
      buf[w++] = 32;
      lastWasSpace = true;
    }
  } else if (c === 10) {
    // Newline: drop tentative trailing whitespace, keep line structure.
    i++;
    if (pendingStart >= 0) w = pendingStart;
    pendingStart = -1;
    lastWasSpace = false;
    hasContent = false;
    buf[w++] = 10;
  } else if (c === 13 || c === 11 || c === 12) {
    // \r / \v / \f: tentative (trimmed at edges, preserved in interior).
    i++;
    if (hasContent) {
      if (pendingStart < 0) pendingStart = w;
      buf[w++] = c;
      lastWasSpace = false;
    }
  } else {
    // Any other control byte is content, preserved as-is.
    i++;
    pendingStart = -1;
    lastWasSpace = false;
    hasContent = true;
    buf[w++] = c;
  }
}
if (pendingStart >= 0) w = pendingStart; // trailing trim at EOF

if (w > 0) process.stdout.write(buf.subarray(0, w));
