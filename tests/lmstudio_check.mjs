// Runs GGUF files written by Vramnest in LM Studio (its llama.cpp engine on the processor) through LM Studio's own
// local server, and compares the greedy text with Transformers' and with the Vramnest engine's.
// Needs LM Studio installed, opened once, and its server on: lms server start. Usage: node tests/lmstudio_check.mjs
// Imports the files as vramnest-check/*, runs them, then removes them again. Writes tests/lmstudio_result.json.
import fs from 'fs'; import path from 'path'; import os from 'os'; import { spawnSync } from 'child_process'; import { fileURLToPath } from 'url';
import * as heap from '../engine/heap.js'; import { load } from '../cli/load.js'; import { render } from '../engine/chat.js'; import { generate } from '../engine/generate.js';
const here = path.dirname(fileURLToPath(import.meta.url)), API = process.env.LMSTUDIO_HOST || 'http://127.0.0.1:1234';
const lms = [process.env.LMS_BIN, path.join(os.homedir(), '.lmstudio', 'bin', process.platform === 'win32' ? 'lms.exe' : 'lms')].filter(Boolean).find(f => fs.existsSync(f));
if (!lms) { console.log('LM Studio not found. Install it from https://lmstudio.ai, open it once, then run: lms server start'); process.exit(2); }
const L = (...a) => spawnSync(lms, a, { encoding: 'utf8', timeout: 300000 });
const ok = await fetch(API + '/v1/models').then(r => r.ok).catch(() => false);
if (!ok) { console.log(`LM Studio's server is not answering on ${API}. Run: lms server start`); process.exit(2); }
const build = ((L('version').stdout || '').match(/CLI commit: (\w+)/) || [])[1] || '';
const app = (fs.readdirSync(path.join(os.homedir(), '.lmstudio', 'extensions', 'backends')).find(d => /llama\.cpp-.*avx2-[\d.]+$/.test(d) && !/cuda|vulkan/.test(d)) || '').replace(/^.*-([\d.]+)$/, '$1');
const runtime = 'llama.cpp-win-x86_64-avx2@' + app; L('runtime', 'select', runtime);
const pj = [process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'LM Studio', 'resources', 'app', 'package.json')].filter(f => f && fs.existsSync(f))[0];
const appVersion = pj ? JSON.parse(fs.readFileSync(pj, 'utf8')).version : 'unknown';
console.log('LM Studio', appVersion, 'engine', runtime);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vn-lms-')), loaded = new Map(), imported = [];
const model = file => { if (loaded.has(file)) return loaded.get(file); const n = path.basename(file, '.gguf'), id = 'vramnest-check-' + n, copy = path.join(tmp, id + '.gguf');
  fs.copyFileSync(file, copy); L('import', '-y', '--copy', '--user-repo', 'vramnest-check/' + n, copy); imported.push(path.join(os.homedir(), '.lmstudio', 'models', 'vramnest-check', n));
  const key = JSON.parse(L('ls', '--json').stdout).find(m => m.path && m.path.includes('vramnest-check/' + n + '/')).modelKey;
  L('unload', '--all'); const ld = L('load', key, '--identifier', id, '--gpu', 'off', '-c', '2048', '-y'); if (ld.status) throw new Error('lms load ' + key + ': ' + ld.stderr);
  loaded.clear(); loaded.set(file, id); return id; };
// Greedy completion through LM Studio's OpenAI-compatible server, raw prompt (no chat template added)
const run = async (file, prompt, n) => { const id = model(file);
  // the server can drop the first request right after a load: try again a few times
  const post = async (k = 0) => { try { return await fetch(API + '/v1/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: id, prompt, max_tokens: n, temperature: 0, top_k: 1, top_p: 1, repeat_penalty: 1, seed: 1, stream: false }) }); } catch (e) { if (k > 4) throw e; await new Promise(z => setTimeout(z, 1500)); return post(k + 1); } };
  const r = await post();
  if (!r.ok) throw new Error(`${id}: ${r.status} ${await r.text()}`); return (await r.json()).choices[0].text.replace(/\s+$/, ''); };
const out = { date: new Date().toISOString().slice(0, 10), lmstudio: appVersion, runtime, cli: build, machine: `${os.cpus()[0].model.trim()}, ${os.platform()}`, rows: [] };
const row = (name, pass, d) => { out.rows.push({ name, pass, ...d }); console.log(`${pass ? 'PASS' : 'FAIL'} ${name}: ${JSON.stringify(d.lmstudio).slice(0, 90)}`); };
const firstDiff = (a, b) => { const i = [...a].findIndex((ch, k) => b[k] !== ch); return i === -1 ? a.length : i; };
await heap.init({ threads: Math.max(1, os.cpus().length - 1) });
try {
  // 1. SmolLM2-135M-Instruct as F16 and Q8_0, with its chat template: the answer against Transformers' (tests/real/gen_ref.json)
  const smol = await load(path.join(here, 'real', 'smol')), ref = JSON.parse(fs.readFileSync(path.join(here, 'real', 'gen_ref.json')));
  for (const file of ['real/ours-f16.gguf', 'real/ours-q8.gguf']) for (const r of ref) {
    const prompt = render(smol.chat.template, [{ role: 'user', content: r.q }], { ...smol.chat.special, add_generation_prompt: true });
    const got = (await run(path.join(here, file), prompt, r.gen.length + 4)).replace(/<\|im_end\|>[\s\S]*$/, '').trim(), want = r.text.trim();
    const ended = smol.eos.includes(r.gen.at(-1)), n = firstDiff(want, got), exact = ended ? got === want : got.startsWith(want);
    const ok = file.includes('f16') ? exact : exact || n >= Math.min(want.length, want.search(/[.,\n]/) + 1 || 30);
    row(`${path.basename(file)} · ${r.q}`, ok, { transformers: want, lmstudio: got, identical: exact, same_characters: n, of: want.length }); }
  // 2. Q4_0: it must load and answer
  { const q = ref[0].q, prompt = render(smol.chat.template, [{ role: 'user', content: q }], { ...smol.chat.special, add_generation_prompt: true });
    const got = (await run(path.join(here, 'ollama', 'smol-q4.gguf'), prompt, 24)).replace(/<\|im_end\|>[\s\S]*$/, '').trim();
    row(`smol-q4.gguf (Q4_0) · ${q}`, /paris/i.test(got), { lmstudio: got, note: 'Q4_0 rounds the weights, so only the answer is checked' }); }
  // 3. Nest F16 and the two example models: llama.cpp's greedy text against the Vramnest engine's on the same weights
  const nest = await load('nest'), engine = (m, p, n) => m.tok.decode(generate(m.model, m.tok.encode(p), { max: n, temperature: 0, repetition: 1, stop: m.eos }), { skipSpecial: true }).replace(/\s+$/, '');
  { const p = 'Once upon a time, there was a little dog named', mine = engine(nest, p, 24), got = await run(path.join(here, 'ollama', 'nest-f16.gguf'), p, 24);
    row('nest-f16.gguf · ' + p, got === mine, { vramnest: mine, lmstudio: got, identical: got === mine, same_characters: firstDiff(mine, got), of: mine.length }); }
  for (const s of ['recipes', 'lighthouse']) {
    const m = await load('nest', { adapter: path.join(here, '..', 'examples', `run-${s}`) }); m.model.merge();
    const p = s === 'recipes' ? 'Butter biscuits. Rub the' : 'Monday. Wind from the', mine = engine(m, p, 32), got = await run(path.join(here, '..', 'examples', `nest-${s}-q8.gguf`), p, 32), n = firstDiff(mine, got);
    // Q8_0 rounds each weight to 8 bits: the first sentence has to match the engine's
    const ok = mine.length > 0 && (got === mine || n >= Math.min(mine.length, (mine.search(/[.!?]/) + 1) || 20));
    row(`examples/nest-${s}-q8.gguf (Q8_0) · ${p}`, ok, { vramnest: mine, lmstudio: got, identical: got === mine, same_characters: n, of: mine.length }); }
} finally { L('unload', '--all'); for (const d of imported) fs.rmSync(d, { recursive: true, force: true }); try { fs.rmdirSync(path.join(os.homedir(), '.lmstudio', 'models', 'vramnest-check')); } catch {} fs.rmSync(tmp, { recursive: true, force: true }); }
fs.writeFileSync(path.join(here, 'lmstudio_result.json'), JSON.stringify(out, null, 1));
const pass = out.rows.filter(r => r.pass).length; console.log(`${pass}/${out.rows.length} checks pass in LM Studio ${appVersion} (${runtime})`); process.exit(pass === out.rows.length ? 0 : 1);
