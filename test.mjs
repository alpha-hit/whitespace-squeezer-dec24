// Thorough correctness tests for main.js. Run: node test.mjs
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const main = path.join(dir, 'main.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-squeezer-test-'));
const inputPath = path.join(tmp, 'input.txt');

let passed = 0;
let failed = 0;

function check(name, input, expected) {
  const inBuf = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8');
  const expBuf = Buffer.isBuffer(expected) ? expected : Buffer.from(expected, 'utf8');
  fs.writeFileSync(inputPath, inBuf);
  const res = spawnSync(process.execPath, [main, inputPath], { maxBuffer: 64 * 1024 * 1024 });
  const ok = res.status === 0 && res.stdout.equals(expBuf) && res.stderr.length === 0;
  if (ok) {
    passed++;
  } else {
    failed++;
    console.error(`FAIL: ${name}`);
    console.error(`  status=${res.status} stderr=${JSON.stringify(res.stderr.toString())}`);
    console.error(`  input   =${JSON.stringify(inBuf.toString('utf8'))}`);
    console.error(`  expected=${JSON.stringify(expBuf.toString('utf8'))}`);
    console.error(`  actual  =${JSON.stringify(res.stdout.toString('utf8'))}`);
  }
}

// --- basics ---
check('empty file', '', '');
check('single newline', '\n', '\n');
check('several empty lines', '\n\n\n', '\n\n\n');
check('no trailing newline, plain', 'hello', 'hello');
check('plain with newline', 'hello\n', 'hello\n');
check('already normalized', 'the quick brown fox\njumps over\n', 'the quick brown fox\njumps over\n');
check('multiple spaces collapse', 'a    b     c\n', 'a b c\n');
check('tabs collapse', 'a\t\t\tb\tc\n', 'a b c\n');
check('mixed space/tab run', 'a \t  \t b\n', 'a b\n');
check('single tab becomes single space', 'a\tb\n', 'a b\n');
check('leading spaces trimmed', '     hello world\n', 'hello world\n');
check('leading tabs trimmed', '\t\t\thello\n', 'hello\n');
check('trailing spaces trimmed', 'hello world     \n', 'hello world\n');
check('trailing tabs trimmed', 'hello\t\t\n', 'hello\n');
check('both ends trimmed, interior collapsed', '  \t a   b \t \n', 'a b\n');
check('only spaces, no newline', '        ', '');
check('only tabs and spaces with newline', ' \t \t \n', '\n');
check('whitespace-only lines stay empty lines', 'a\n   \n\t\nb\n', 'a\n\n\nb\n');
check('empty lines preserved between content', 'a\n\n\nb\n', 'a\n\n\nb\n');
check('no trailing newline added after trim', '  hello   ', 'hello');
check('last line no newline, multiple lines', '  a  b  \n  c   d  ', 'a b\nc d');
check('trailing newline preserved exactly once', 'a  \n', 'a\n');
check('two trailing newlines preserved', 'a  \n\n', 'a\n\n');
check('punctuation and digits untouched', '  a,b.c!  123   x-y_z  \n', 'a,b.c! 123 x-y_z\n');
check('single char lines', ' a \n b \n c ', 'a\nb\nc');
check('space-only final line without newline', 'a\n   ', 'a\n');
check('leading blank-ish first line', '   \nhello\n', '\nhello\n');

// --- other ASCII whitespace (\r, \v, \f): trimmed at line edges,
//     preserved in the interior (only space/tab runs collapse) ---
check('CRLF-ish line ending', 'hello world\r\n', 'hello world\n');
check('CRLF-ish multiple lines', 'a  b\r\nc\td\r\n', 'a b\nc d\n');
check('trailing CR without newline', 'hello\r', 'hello');
check('leading CR trimmed', '\rhello\n', 'hello\n');
check('spaces around trailing CR trimmed', 'hello  \r  \n', 'hello\n');
check('CR-only line becomes empty', 'a\n\r\nb\n', 'a\n\nb\n');
check('interior CR preserved', 'a\rb\n', 'a\rb\n');
check('interior CR with surrounding runs collapsed', 'a   \r   b\n', 'a \r b\n');
check('leading VT/FF trimmed', '\v\f hello\n', 'hello\n');
check('trailing VT/FF trimmed', 'hello \v\f\n', 'hello\n');
check('interior VT preserved', 'a\vb\n', 'a\vb\n');
check('interior FF preserved', 'a\fb\n', 'a\fb\n');
check('mixed edge whitespace trimmed', ' \t\r\v\f hello \f\v\r\t \n', 'hello\n');

// --- unicode: content bytes preserved exactly ---
check('unicode preserved', '  héllo   wörld  \n', 'héllo wörld\n');
check('CJK preserved', '\t你好   世界\t\n', '你好 世界\n');
check('emoji preserved', '  a  😀🎉  b  \n', 'a 😀🎉 b\n');
check('Burmese preserved', '  မြန်မာ   စာ  \n', 'မြန်မာ စာ\n');
check('combining marks preserved', '  é   x  \n', 'é x\n');
check('NBSP is content, preserved interior', 'a\u00A0\u00A0b\n', 'a\u00A0\u00A0b\n');
check('NBSP at edge preserved (not space/tab)', '\u00A0hello\u00A0\n', '\u00A0hello\u00A0\n');
check('RTL text preserved', '  مرحبا   بالعالم  \n', 'مرحبا بالعالم\n');

// --- long / large shapes ---
check('long line', '  ' + 'word   '.repeat(20000) + 'end  \n',
  ('word '.repeat(20000) + 'end\n').replace(' end', ' end'));
check('huge whitespace run', 'a' + ' '.repeat(100000) + 'b\n', 'a b\n');
check('huge tab run', 'a' + '\t'.repeat(100000) + 'b', 'a b');
check('many lines', '  a   b  \n'.repeat(50000), 'a b\n'.repeat(50000));
check('many empty lines', '\n'.repeat(100000), '\n'.repeat(100000));
check('alternating content and blank lines',
  ' x \n\n y \n\n'.repeat(10000), 'x\n\ny\n\n'.repeat(10000));

// --- large inputs (>1 MiB, exercises the sampling / long-token path) ---
check('large long-token input',
  ('  ' + 'x'.repeat(5000) + '   ' + 'y'.repeat(5000) + '\t \n').repeat(200),
  ('x'.repeat(5000) + ' ' + 'y'.repeat(5000) + '\n').repeat(200));
check('large prose input',
  '  the   quick\tbrown  fox   \n'.repeat(60000),
  'the quick brown fox\n'.repeat(60000));
check('large normalized input',
  'the quick brown fox jumps over\n'.repeat(60000),
  'the quick brown fox jumps over\n'.repeat(60000));
check('large input, no trailing newline',
  ('a   b  \n'.repeat(200000)) + '  c   d  ',
  ('a b\n'.repeat(200000)) + 'c d');

// --- reference cross-check on generated pseudo-random inputs ---
// Reference: per line, trim ASCII whitespace edges, collapse space/tab runs.
// (Interior \r/\v/\f preserved, matching the documented interpretation.)
function reference(buf) {
  const s = buf.toString('latin1');
  const lines = s.split('\n');
  const out = lines.map((line) =>
    line.replace(/^[ \t\r\v\f]+/, '').replace(/[ \t\r\v\f]+$/, '').replace(/[ \t]+/g, ' '));
  return Buffer.from(out.join('\n'), 'latin1');
}
let seed = 987654321;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const alphabet = ['a', 'bb', 'ccc', ' ', '  ', '\t', ' \t ', '\r', '\v', '\f', 'é', '😀', '.', '1'];
for (let trial = 0; trial < 60; trial++) {
  let s = '';
  const lines = 1 + (rnd() * 12 | 0);
  for (let l = 0; l < lines; l++) {
    const pieces = rnd() * 30 | 0;
    for (let p = 0; p < pieces; p++) s += alphabet[(rnd() * alphabet.length) | 0];
    if (l < lines - 1 || rnd() < 0.5) s += '\n';
  }
  const inBuf = Buffer.from(s, 'utf8');
  check(`random trial ${trial}`, inBuf, reference(inBuf));
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
