// Runs GGUF files written by Vramnest in llama.cpp's own llama-completion program and compares the greedy text
// with Transformers' and with the Vramnest engine's. Needs a llama.cpp release: https://github.com/ggml-org/llama.cpp/releases
// Usage, from the repository root: LLAMA_CPP_BIN=<folder with llama-completion> node tests/llamacpp_check.mjs
// Writes tests/llamacpp_result.json.
import fs from 'fs'; import path from 'path'; import os from 'os'; import { execFileSync, spawnSync } from 'child_process'; import { fileURLToPath } from 'url';
import * as heap from '../engine/heap.js'; import { load } from '../cli/load.js'; import { render } from '../engine/chat.js'; import { generate } from '../engine/generate.js';
const here = path.dirname(fileURLToPath(import.meta.url)), dir = process.env.LLAMA_CPP_BIN || '';
const exe = path.join(dir, process.platform === 'win32' ? 'llama-completion.exe' : 'llama-completion');
if (!fs.existsSync(exe)) { console.log('Set LLAMA_CPP_BIN to the folder of a llama.cpp release (it holds llama-completion).'); process.exit(2); }
const vr = spawnSync(exe, ['--version'], { encoding: 'utf8' }), version = ((vr.stdout || '') + (vr.stderr || '')).match(/build (\d+)[^)]*commit (\w+)/) || [];
const build = version[1] ? `b${version[1]} (${version[2]})` : 'unknown'; console.log('llama.cpp', build);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vn-lcpp-'));
// Greedy, raw prompt from a file (chat templates keep their exact bytes), only the new text on stdout
const run = (file, prompt, n) => { const pf = path.join(tmp, 'p.txt'); fs.writeFileSync(pf, prompt);
  const o = execFileSync(exe, ['-m', file, '-f', pf, '-n', String(n), '--temp', '0', '--top-k', '1', '--repeat-penalty', '1', '--seed', '1', '-no-cnv', '--no-display-prompt', '-t', '4', '-c', '2048'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 300000 });
  // Windows consoles write \r\n; the program ends its output with a newline of its own
  return o.replace(/\x1b\[[0-9;]*m/g, '').replace(/\r\n/g, '\n').replace(/\s*\[end of text\]\s*$/, '').replace(/\s+$/, ''); };
const out = { date: new Date().toISOString().slice(0, 10), llamacpp: build, machine: `${os.cpus()[0].model.trim()}, ${os.platform()}`, rows: [] };
const row = (name, pass, d) => { out.rows.push({ name, pass, ...d }); console.log(`${pass ? 'PASS' : 'FAIL'} ${name}: ${JSON.stringify(d.llamacpp).slice(0, 90)}`); };
const firstDiff = (a, b) => { const i = [...a].findIndex((ch, k) => b[k] !== ch); return i === -1 ? a.length : i; };
await heap.init({ threads: Math.max(1, os.cpus().length - 1) });
try {
  // 1. SmolLM2-135M-Instruct as F16 and Q8_0, with its chat template: the answer against Transformers' (tests/real/gen_ref.json)
  const smol = await load(path.join(here, 'real', 'smol')), ref = JSON.parse(fs.readFileSync(path.join(here, 'real', 'gen_ref.json')));
  for (const file of ['real/ours-f16.gguf', 'real/ours-q8.gguf']) for (const r of ref) {
    const prompt = render(smol.chat.template, [{ role: 'user', content: r.q }], { ...smol.chat.special, add_generation_prompt: true });
    const got = run(path.join(here, file), prompt, r.gen.length + 4).replace(/<\|im_end\|>[\s\S]*$/, '').trim(), want = r.text.trim();
    const ended = smol.eos.includes(r.gen.at(-1)), n = firstDiff(want, got), exact = ended ? got === want : got.startsWith(want);
    const ok = file.includes('f16') ? exact : exact || n >= Math.min(want.length, want.search(/[.,\n]/) + 1 || 30);
    row(`${path.basename(file)} · ${r.q}`, ok, { transformers: want, llamacpp: got, identical: exact, same_characters: n, of: want.length }); }
  // 2. Q4_0: it must load and answer
  { const q = ref[0].q, prompt = render(smol.chat.template, [{ role: 'user', content: q }], { ...smol.chat.special, add_generation_prompt: true });
    const got = run(path.join(here, 'ollama', 'smol-q4.gguf'), prompt, 24).replace(/<\|im_end\|>[\s\S]*$/, '').trim();
    row(`smol-q4.gguf (Q4_0) · ${q}`, /paris/i.test(got), { llamacpp: got, note: 'Q4_0 rounds the weights, so only the answer is checked' }); }
  // 3. Nest F16 and the two example models: llama.cpp's greedy text against the Vramnest engine's on the same weights
  const nest = await load('nest'), engine = (m, p, n) => m.tok.decode(generate(m.model, m.tok.encode(p), { max: n, temperature: 0, repetition: 1, stop: m.eos }), { skipSpecial: true }).replace(/\s+$/, '');
  { const p = 'Once upon a time, there was a little dog named', mine = engine(nest, p, 24), got = run(path.join(here, 'ollama', 'nest-f16.gguf'), p, 24);
    row('nest-f16.gguf · ' + p, got === mine, { vramnest: mine, llamacpp: got, identical: got === mine, same_characters: firstDiff(mine, got), of: mine.length }); }
  for (const s of ['recipes', 'lighthouse']) {
    const m = await load('nest', { adapter: path.join(here, '..', 'examples', `run-${s}`) }); m.model.merge();
    const p = s === 'recipes' ? 'Butter biscuits. Rub the' : 'Monday. Wind from the', mine = engine(m, p, 32), got = run(path.join(here, '..', 'examples', `nest-${s}-q8.gguf`), p, 32), n = firstDiff(mine, got);
    // Q8_0 rounds each weight to 8 bits: the first sentence has to match the engine's
    const ok = mine.length > 0 && (got === mine || n >= Math.min(mine.length, (mine.search(/[.!?]/) + 1) || 20));
    row(`examples/nest-${s}-q8.gguf (Q8_0) · ${p}`, ok, { vramnest: mine, llamacpp: got, identical: got === mine, same_characters: n, of: mine.length }); }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
fs.writeFileSync(path.join(here, 'llamacpp_result.json'), JSON.stringify(out, null, 1));
const pass = out.rows.filter(r => r.pass).length; console.log(`${pass}/${out.rows.length} checks pass in llama.cpp ${build}`); process.exit(pass === out.rows.length ? 0 : 1);
