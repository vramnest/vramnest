// The example models are reproducible: training again from the same base, text and settings gives the same
// GGUF file and the same card, byte for byte. CI runs this on Linux and Windows.
import fs from 'fs'; import os from 'os'; import path from 'path'; import { execFileSync } from 'child_process'; import { createHash } from 'crypto';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vn-ex-')), cli = path.resolve('cli/vramnest.js'), h = f => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const run = a => execFileSync(process.execPath, [cli, ...a], { stdio: ['ignore', 'ignore', 'pipe'] });
let bad = 0; const rows = [];
// The examples were made with 8 threads; here they are trained with other counts on purpose
for (const [s, threads] of [['recipes', 2], ['lighthouse', 5]]) {
  const t0 = Date.now(), g = path.join(tmp, `nest-${s}-q8.gguf`);
  run(['train', 'nest', `site/data/samples/${s}.txt`, '--out', path.join(tmp, s), '--steps', '120', '--seq', '64', '--batch', '4', '--rank', '16', '--seed', '1', '--threads', String(threads)]);
  run(['export', 'nest', '--adapter', path.join(tmp, s), '--gguf', g, '--weights', 'q8']);
  const same = h(g) === h(`examples/nest-${s}-q8.gguf`), noEngine = f => { const c = JSON.parse(fs.readFileSync(f, 'utf8')); delete c.engine; return JSON.stringify(c); }, card = noEngine(g + '.card.json') === noEngine(`examples/nest-${s}-q8.gguf.card.json`); // the engine version may move on
  console.log(same && card ? 'PASS' : 'FAIL', `nest-${s}-q8.gguf: file ${same ? 'identical' : 'DIFFERENT'} (${h(g).slice(0, 12)}…), card ${card ? 'identical' : 'DIFFERENT'}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  rows.push({ pass: same && card, text: `nest-${s}-q8.gguf trained again with ${threads} threads (made with 8): file ${same ? 'identical' : 'different'} (SHA-256 ${h(g).slice(0, 16)}…), card ${card ? 'identical' : 'different'}` });
  if (!same || !card) bad++;
}
if (process.argv.includes('--write')) fs.writeFileSync('tests/examples_result.json', JSON.stringify({ date: new Date().toISOString().slice(0, 10), rows }, null, 1));
fs.rmSync(tmp, { recursive: true, force: true }); if (bad) process.exit(1);
