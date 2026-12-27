// Runs GGUF files written by Vramnest inside Ollama (which runs them on llama.cpp) and compares the text with
// Transformers' and the Vramnest engine's greedy output. Needs Ollama installed and running (http://127.0.0.1:11434).
// Usage, from the repository root: node tests/ollama_check.mjs        Writes tests/ollama_result.json.
import fs from 'fs'; import path from 'path'; import os from 'os'; import { execFileSync } from 'child_process'; import { fileURLToPath } from 'url';
import * as heap from '../engine/heap.js'; import { load } from '../cli/load.js'; import { render } from '../engine/chat.js'; import { generate } from '../engine/generate.js';
const here = path.dirname(fileURLToPath(import.meta.url)), API = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';
const bin = [process.env.OLLAMA_BIN, 'ollama', path.join(os.homedir(), 'AppData/Local/Programs/Ollama/ollama.exe'), '/usr/local/bin/ollama', '/Applications/Ollama.app/Contents/Resources/ollama']
  .filter(Boolean).find(b => { try { execFileSync(b, ['--version'], { stdio: 'pipe' }); return true; } catch { return false; } });
if (!bin) { console.log('Ollama not found. Install it from https://ollama.com, start it, then run this again.'); process.exit(2); }
const version = await fetch(API + '/api/version').then(r => r.json()).then(j => j.version).catch(() => null);
if (!version) { console.log(`Ollama is installed (${bin}) but not answering on ${API}. Start the Ollama app, or run: ollama serve`); process.exit(2); }
console.log('Ollama', version);
const GREEDY = { temperature: 0, top_k: 1, top_p: 1, repeat_penalty: 1, seed: 1, num_ctx: 2048 };
const create = (name, file) => { const mf = path.join(here, 'ollama', `${name}.Modelfile`); fs.writeFileSync(mf, `FROM ${path.resolve(file)}\n`);
  execFileSync(bin, ['create', name, '-f', mf], { stdio: 'pipe' }); fs.rmSync(mf); };
const gen = async (model, prompt, n) => { const r = await fetch(API + '/api/generate', { method: 'POST', body: JSON.stringify({ model, prompt, raw: true, stream: false, options: { ...GREEDY, num_predict: n } }) });
  if (!r.ok) throw new Error(`${model}: ${r.status} ${await r.text()}`); return (await r.json()).response; };
const chat = async (model, q, n) => { const r = await fetch(API + '/api/chat', { method: 'POST', body: JSON.stringify({ model, messages: [{ role: 'user', content: q }], stream: false, options: { ...GREEDY, num_predict: n } }) });
  if (!r.ok) throw new Error(`${model}: ${r.status} ${await r.text()}`); return (await r.json()).message.content; };
const out = { date: new Date().toISOString().slice(0, 10), ollama: version, machine: `${os.cpus()[0].model.trim()}, ${os.platform()}`, rows: [] };
const row = (name, pass, detail) => { out.rows.push({ name, pass, ...detail }); console.log(`${pass ? 'PASS' : 'FAIL'} ${name}: ${JSON.stringify(detail.ollama).slice(0, 90)}`); };
await heap.init({ threads: Math.max(1, os.cpus().length - 1) });
const made = [];
try {
  // 1. SmolLM2-135M-Instruct, F16 and Q8_0: greedy text must equal Transformers' (tests/real/gen_ref.json)
  const smol = await load(path.join(here, 'real', 'smol')), ref = JSON.parse(fs.readFileSync(path.join(here, 'real', 'gen_ref.json')));
  for (const [name, file] of [['vramnest-check-f16', 'real/ours-f16.gguf'], ['vramnest-check-q8', 'real/ours-q8.gguf']]) {
    create(name, path.join(here, file)); made.push(name);
    for (const r of ref) { const prompt = render(smol.chat.template, [{ role: 'user', content: r.q }], { ...smol.chat.special, add_generation_prompt: true });
      const got = (await gen(name, prompt, r.gen.length + 4)).replace(/<\|im_end\|>[\s\S]*$/, '').trim();
      // Transformers stopped either at the end token or at its 40-token limit; a cut-off reference is compared as a prefix
      const want = r.text.trim(), ended = smol.eos.includes(r.gen.at(-1)), same = [...want].findIndex((ch, i) => got[i] !== ch), n = same === -1 ? want.length : same;
      const exact = ended ? got === want : got.startsWith(want);
      // Q8_0 rounds every weight to 8 bits, so greedy text may part ways later; the opening sentence must still match
      const ok = file.includes('f16') ? exact : exact || n >= Math.min(want.length, want.search(/[.,\n]/) + 1 || 30);
      row(`${path.basename(file)} · ${r.q}`, ok, { transformers: want, ollama: got, identical: exact, same_characters: n, of: want.length }); } }
  // 2. Q4_0 (not covered by the converter comparison): it must load and answer
  create('vramnest-check-q4', path.join(here, 'ollama', 'smol-q4.gguf')); made.push('vramnest-check-q4');
  { const q = ref[0].q, got = (await chat('vramnest-check-q4', q, 24)).trim(); row(`smol-q4.gguf (Q4_0) · ${q}`, /paris/i.test(got), { ollama: got, note: 'Q4_0 rounds the weights, so only the answer is checked' }); }
  // 3. The adapter trained by the Vramnest command line, merged into a Q8_0 file, through Ollama's own chat template
  create('vramnest-check-tuned', path.join(here, 'cli', 'tuned-q8.gguf')); made.push('vramnest-check-tuned');
  { const c = JSON.parse(fs.readFileSync(path.join(here, 'cli_result.json'))), got = (await chat('vramnest-check-tuned', c.question, 32)).trim();
    row(`tuned-q8.gguf (trained by vramnest train) · ${c.question}`, got.startsWith(c.expected), { expected: c.expected, ollama: got }); }
  // 4. Nest, the model trained from scratch for Vramnest: Ollama's greedy text against the Vramnest engine's
  create('vramnest-check-nest', path.join(here, 'ollama', 'nest-f16.gguf')); made.push('vramnest-check-nest');
  { const nest = await load('nest'), p = 'Once upon a time, there was a little dog named', ids = nest.tok.encode(p);
    const mine = nest.tok.decode(generate(nest.model, ids, { max: 24, temperature: 0, repetition: 1, stop: nest.eos }), { skipSpecial: true });
    const got = await gen('vramnest-check-nest', p, 24), n = [...mine].findIndex((ch, i) => got[i] !== ch), same = n === -1 ? mine.length : n;
    row('nest-f16.gguf · ' + p, got === mine, { vramnest: mine, ollama: got, identical: got === mine, same_characters: same, of: mine.length }); }
} finally { for (const m of made) try { execFileSync(bin, ['rm', m], { stdio: 'pipe' }); } catch {} }
fs.writeFileSync(path.join(here, 'ollama_result.json'), JSON.stringify(out, null, 1));
const pass = out.rows.filter(r => r.pass).length; console.log(`${pass}/${out.rows.length} checks pass in Ollama ${version}`); process.exit(pass === out.rows.length ? 0 : 1);
