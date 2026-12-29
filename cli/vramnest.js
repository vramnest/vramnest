#!/usr/bin/env node
// vramnest: train, run and export open language models on your own computer.
import fs from 'fs'; import path from 'path'; import os from 'os'; import readline from 'readline'; import * as heap from '../engine/heap.js';
import { load, pull, where } from './load.js'; import { prepare, split } from '../engine/data.js'; import { Trainer } from '../engine/train.js';
import { generate } from '../engine/generate.js'; import { render } from '../engine/chat.js'; import { writeGguf, modelfile } from '../engine/gguf.js';
import { peftAdapter, hfModel } from '../engine/export.js'; import { plan } from '../engine/plan.js'; import { serve } from './serve.js'; import { ggufTokens } from '../engine/bundle.js'; import { TARGETS } from '../engine/model.js';
import { createHash } from 'crypto'; import { card, client, REGISTRY, CHAIN } from '../engine/registry.js';
const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url))).version;
const HELP = `vramnest ${VERSION}: train and run open language models on your own computer

  vramnest pull <hf-model>                         download a model (set HF_TOKEN for gated ones)
  vramnest train <model> <files...> [options]      fine-tune on .txt, .md, .jsonl or an X archive's tweets.js
      --out DIR  --steps 200  --lr 2e-4  --batch 4  --seq 256  --rank 16  --alpha 32
      --targets q_proj,v_proj  --full  --per-line  --seed 1
      --gpu   train on the graphics card (WebGPU); needs the optional webgpu package: npm install -g webgpu
  vramnest generate <model> --prompt TEXT [--adapter DIR] [--chat] [--max 120] [--temp 0.8] [--seed N]
  vramnest chat <model> [--adapter DIR]            talk to it in the terminal
  vramnest eval <model> <files...> [--adapter DIR] held-out loss and perplexity
  vramnest export <model> [--adapter DIR] (--gguf FILE [--weights f16|q8|q4|f32] | --peft DIR | --merged DIR)
  vramnest serve <model> [--adapter DIR] [--port 8080] [--host 0.0.0.0 --api-key KEY] [--cors]
  vramnest plan <model> [--bits 4|8|16|32] [--mode run|lora|full] [--card GB]
  vramnest tokens <model> TEXT                     see how text becomes tokens
  vramnest fingerprint <file>                      SHA-256 of a model file and of its training card
  vramnest verify <file>                           look the file up in the model registry on Robinhood Chain

Every command takes --threads N (default: one less than your processor's cores).
<model> is "nest" (built in), a folder with config.json, or a Hugging Face name like Qwen/Qwen2.5-0.5B-Instruct.`;
function args(a) { const o = { _: [] }; for (let i = 0; i < a.length; i++) { const x = a[i]; if (x.startsWith('--')) { const k = x.slice(2), n = a[i + 1]; if (n === undefined || n.startsWith('--')) o[k] = true; else { o[k] = n; i++; } } else o._.push(x); } return o; }
const say = (...x) => console.error(...x), num = (v, d) => v === undefined ? d : +v;
// SHA-256 of a file, read in pieces so large models do not need to fit in memory twice
const fileHash = f => new Promise((ok, no) => { const h = createHash('sha256'); fs.createReadStream(f).on('data', d => h.update(d)).on('end', () => ok('0x' + h.digest('hex'))).on('error', no); });
const textHash = t => '0x' + createHash('sha256').update(t).digest('hex');
// The base model's fingerprint: SHA-256 of its weights file, or of its shards' SHA-256s joined in order
async function baseInfo(name, dir) { const idx = path.join(dir, 'model.safetensors.index.json');
  if (!fs.existsSync(idx)) return { id: name === 'nest' ? 'vramnest/nest' : name, sha256: await fileHash(path.join(dir, 'model.safetensors')) };
  const shards = [...new Set(Object.values(JSON.parse(fs.readFileSync(idx, 'utf8')).weight_map))], hs = []; for (const f of shards) hs.push(await fileHash(path.join(dir, f)));
  return { id: name, shards: hs.length, sha256: textHash(hs.join('\n')) }; }
// The training card written next to every export: fingerprints and settings, never the training text itself
async function writeCard(target, file, format, weights, name, m, adapter) {
  const run = adapter && fs.existsSync(path.join(adapter, 'vramnest.json')) ? JSON.parse(fs.readFileSync(path.join(adapter, 'vramnest.json'), 'utf8')) : null;
  const text = card({ engine: `vramnest ${VERSION}`, file: { name: path.basename(target), bytes: fs.statSync(file).size, format, weights }, base: await baseInfo(name, m.dir),
    data: run?.data_sha256 ? { sha256: run.data_sha256, tokens: run.tokens, pieces: run.pieces } : undefined,
    training: run ? { mode: run.mode, steps: run.steps, lr: run.lr, seq: run.seq, batch: run.batch, seed: run.seed, rank: run.rank, loss_before: run.held_out_before, loss_best: run.held_out_best, loss_after: run.held_out_final ?? run.held_out_best, kept: run.kept, ...(run.backend ? { backend: run.backend, gpu: run.gpu } : {}) } : undefined });
  const out = target + '.card.json'; fs.writeFileSync(out, text); return out; }
async function main() {
  const [cmd, ...rest] = process.argv.slice(2), o = args(rest);
  if (!cmd || cmd === 'help' || cmd === '--help' || o.help) return console.log(HELP);
  if (cmd === '--version' || cmd === 'version') return console.log(VERSION);
  const name = o._[0]; if (!name) throw new Error(`which model? (vramnest ${cmd} <model>)`);
  if (cmd === 'pull') { say('saved in', await pull(name)); return; }
  if (cmd === 'fingerprint') { const h = await fileHash(name), c = name + '.card.json'; console.log(`file  ${h}  ${name}`);
    if (fs.existsSync(c)) console.log(`card  ${textHash(fs.readFileSync(c))}  ${c}`); else say(`no training card next to it (${c})`);
    say(`Record it at https://vramnest.fun/registry/?file=${h}`); return; }
  if (cmd === 'verify') { const h = await fileHash(name); console.log(`file  ${h}`); if (!REGISTRY.address) throw new Error('the registry is not on mainnet yet');
    const recs = await client().find(h), local = fs.existsSync(name + '.card.json') ? textHash(fs.readFileSync(name + '.card.json')) : null;
    if (!recs.length) { console.log('not in the registry'); process.exitCode = 3; return; }
    for (const r of recs) console.log(`recorded by ${r.publisher} in block ${r.block}, as "${r.name}"${local ? (local === r.card ? ', card identical to yours' : ', card differs from yours') : ''}\n  ${CHAIN.explorer}/tx/${r.tx}\n  ${r.cardText}`);
    return; }
  if (cmd === 'plan') { const dir = /\//.test(name) && !fs.existsSync(path.join(name, 'config.json')) ? await pullConfig(name) : where(name); const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'config.json')));
    for (const bits of o.bits ? [+o.bits] : o.mode === 'full' ? [32, 16] : [32, 16, 8, 4]) { const p = plan(cfg, { bits, mode: o.mode || 'run', rank: num(o.rank, 16) }); const fit = o.card ? (p.total < +o.card ? 'fits' : 'does not fit') + ` in ${o.card} GB` : '';
      console.log(`${String(bits).padStart(2)}-bit  weights ${p.weights.toFixed(2)} GB  + ${o.mode && o.mode !== 'run' ? 'training' : 'KV cache (4k)'} ${(p.total - p.weights).toFixed(2)} GB  = ${p.total.toFixed(2)} GB  ${fit}`); }
    return; }
  if (cmd === 'serve' && o.host && !['127.0.0.1', 'localhost', '::1'].includes(o.host) && !o['api-key']) throw new Error('listening beyond this computer needs --api-key');
  const threads = num(o.threads, Math.min(8, Math.max(1, os.availableParallelism() - 1))), k = await heap.init({ threads }); if (o.verbose) say('kernels:', JSON.stringify(k));
  const m = await load(name, { adapter: o.adapter }); const { model, tok, chat } = m;
  if (cmd === 'tokens') { const ids = tok.encode(o._.slice(1).join(' ')); console.log(ids.map(i => `${i}:${JSON.stringify(tok.decode([i]))}`).join(' ')); console.log(`${ids.length} tokens`); return; }
  if (cmd === 'train') {
    const files = o._.slice(1); if (!files.length) throw new Error('give one or more files to learn from');
    const texts = files.map(f => ({ name: f, text: fs.readFileSync(f, 'utf8') })), T = num(o.seq, 256), win = prepare(tok, texts, { T, perLine: !!o['per-line'], template: chat.template, special: chat.special, eos: m.eos[0] });
    const { train, held } = split(win); if (train.length < 1) throw new Error('not enough text to train on');
    if (o.full) model.full = true; else model.addLora({ r: num(o.rank, 16), alpha: num(o.alpha, 32), targets: o.targets ? String(o.targets).split(',') : TARGETS, seed: num(o.seed, 1) });
    const steps = num(o.steps, 200), opt = { lr: num(o.lr, o.full ? 5e-5 : 2e-4), steps, batch: num(o.batch, 4), seed: num(o.seed, 1) };
    // --gpu: the card trains on copies of the weights; if it cannot start or fails, the processor starts again from the same weights
    let t = null, where = 'cpu', first, final, t0;
    if (o.gpu) { try { const { gpuForNode } = await import('./gpu.js'), api = await gpuForNode(), { fastTrainer } = await import('../engine/gpu/model.js'); t = await fastTrainer(model, opt, { api }); where = 'webgpu'; say(`fast mode: training on ${t.card} through WebGPU`); }
      catch (e) { say(`fast mode is not available: ${e.message}. Training on the processor.`); } }
    for (;;) {
      t = t || new Trainer(model, opt);
      try {
        const trained = t.p.reduce((s, q) => s + (q.n ?? q.d.length), 0); say(`${win.length} windows of up to ${T} tokens (${held.length} held out), ${trained.toLocaleString('en')} weights trained`);
        first = await t.evaluate(held); say(`held-out loss before: ${first.toFixed(4)}`); t0 = Date.now(); const every = Math.max(1, Math.round(steps / 20));
        for (let s = 1; s <= steps; s++) { const r = await t.step(train); if (s % every === 0 || s === steps) { const h = await t.evaluate(held); say(`step ${s}/${steps}  train ${r.loss.toFixed(4)}  held-out ${h.toFixed(4)}  ${((Date.now() - t0) / 1000).toFixed(0)} s`); } }
        final = await t.evaluate(held); t.restoreBest(); if (t.finish) await t.finish(); break;
      } catch (e) { if (where !== 'webgpu' || e.name !== 'GpuFailed') throw e; say(`fast mode stopped: ${e.message}. Starting again on the processor.`); t = null; where = 'cpu'; }
    }
    const out = o.out || path.join('runs', path.basename(m.dir).replace(/^.*__/, '')); fs.mkdirSync(out, { recursive: true });
    if (o.full) for (const [f, b] of Object.entries(hfModel(model))) fs.writeFileSync(path.join(out, f), b);
    else for (const [f, b] of Object.entries(peftAdapter(model, { base: name }))) fs.writeFileSync(path.join(out, f), b);
    fs.writeFileSync(path.join(out, 'vramnest.json'), JSON.stringify({ base: name, steps, mode: o.full ? 'full' : 'lora', rank: o.full ? undefined : num(o.rank, 16), lr: num(o.lr, o.full ? 5e-5 : 2e-4), seq: T, batch: num(o.batch, 4), seed: num(o.seed, 1), held_out_before: first, held_out_best: t.bestLoss, held_out_final: final, best_step: t.bestStep, kept: 'best', ...(where === 'webgpu' ? { backend: 'webgpu', gpu: t.card } : {}), data_sha256: textHash(texts.map(x => x.text).join('\n')), tokens: win.reduce((s, w) => s + w.ids.length - 1, 0), pieces: win.length, seconds: (Date.now() - t0) / 1000 }, null, 2));
    say(`best held-out loss ${t.bestLoss.toFixed(4)} at step ${t.bestStep} (from ${first.toFixed(4)}), saved in ${out}`); return; }
  if (cmd === 'eval') { const { evaluate } = await import('../engine/train.js'); const win = prepare(tok, o._.slice(1).map(f => ({ name: f, text: fs.readFileSync(f, 'utf8') })), { T: num(o.seq, 256), template: chat.template, special: chat.special, eos: m.eos[0] }); const l = evaluate(model, win); console.log(`loss ${l.toFixed(4)}  perplexity ${Math.exp(l).toFixed(2)}  (${win.length} windows)`); return; }
  if (cmd === 'generate') { let text = String(o.prompt ?? ''); if (o.chat) text = render(chat.template, [{ role: 'user', content: text }], { ...chat.special, add_generation_prompt: true });
    const ids = tok.encode(text, { bos: !o.chat }); let shown = 0, outIds = []; if (!o.chat) process.stdout.write(String(o.prompt ?? ''));
    generate(model, ids, { max: num(o.max, 120), temperature: num(o.temp, 0.8), seed: o.seed != null ? +o.seed : undefined, stop: m.eos, onToken: id => { outIds.push(id); const s = tok.decode(outIds, { skipSpecial: true }); if (!s.endsWith('\uFFFD')) { process.stdout.write(s.slice(shown)); shown = s.length; } } }); process.stdout.write('\n'); return; }
  if (cmd === 'chat') { if (!chat.template) throw new Error('this model has no chat template; use generate'); const rl = readline.createInterface({ input: process.stdin, output: process.stderr }), msgs = [];
    say('Type a message. Empty line or Ctrl+C to leave.');
    for await (const line of rl) { if (!line.trim()) break; msgs.push({ role: 'user', content: line }); const ids = tok.encode(render(chat.template, msgs, { ...chat.special, add_generation_prompt: true }));
      let outIds = [], shown = 0; generate(model, ids, { max: num(o.max, 300), temperature: num(o.temp, 0.7), stop: m.eos, onToken: id => { outIds.push(id); const s = tok.decode(outIds, { skipSpecial: true }); if (!s.endsWith('\uFFFD')) { process.stdout.write(s.slice(shown)); shown = s.length; } } });
      process.stdout.write('\n'); msgs.push({ role: 'assistant', content: tok.decode(outIds, { skipSpecial: true }) }); }
    rl.close(); return; }
  if (cmd === 'export') {
    if (o.peft) { fs.mkdirSync(o.peft, { recursive: true }); for (const [f, b] of Object.entries(peftAdapter(model, { base: name }))) fs.writeFileSync(path.join(o.peft, f), b); say('PEFT adapter saved in', o.peft, '· card:', await writeCard(path.join(o.peft, 'adapter_model.safetensors'), path.join(o.peft, 'adapter_model.safetensors'), 'peft', undefined, name, m, o.adapter)); return; }
    model.merge();
    if (o.merged) { fs.mkdirSync(o.merged, { recursive: true }); for (const [f, b] of Object.entries(hfModel(model, { dtype: o.weights === 'f16' ? 'F16' : 'F32' }))) fs.writeFileSync(path.join(o.merged, f), b);
      for (const f of ['tokenizer.json', 'tokenizer_config.json', 'chat_template.jinja', 'generation_config.json']) if (fs.existsSync(path.join(m.dir, f))) fs.copyFileSync(path.join(m.dir, f), path.join(o.merged, f)); say('merged model saved in', o.merged, '· card:', await writeCard(path.join(o.merged, 'model.safetensors'), path.join(o.merged, 'model.safetensors'), 'safetensors', o.weights === 'f16' ? 'F16' : 'F32', name, m, o.adapter)); return; }
    if (o.gguf) { const type = { f32: 'F32', f16: 'F16', q8: 'Q8_0', q4: 'Q4_0' }[o.weights || 'f16']; if (!type) throw new Error('--weights is f32, f16, q8 or q4');
      const b = writeGguf(model, tok, m.tj, { type, name: path.basename(o.gguf, '.gguf'), template: chat.template, bos: m.bos, eos: m.eos[0], ...ggufTokens(m) }); fs.writeFileSync(o.gguf, b);
      fs.writeFileSync(path.join(path.dirname(path.resolve(o.gguf)), 'Modelfile'), modelfile(path.basename(o.gguf))); const cf = await writeCard(o.gguf, o.gguf, 'gguf', type, name, m, o.adapter); say(`${o.gguf}: ${(b.length / 1e6).toFixed(1)} MB, ${type}. Next to it: Modelfile for Ollama and ${path.basename(cf)}.`); say(`Fingerprint ${await fileHash(o.gguf)}; record it at https://vramnest.fun/registry/`); return; }
    throw new Error('export needs --gguf FILE, --peft DIR or --merged DIR'); }
  if (cmd === 'serve') return serve(m, { port: num(o.port, 8080), host: o.host || '127.0.0.1', key: o['api-key'], cors: !!o.cors });
  throw new Error(`unknown command ${cmd}; run vramnest help`);
}
async function pullConfig(repo) { const dir = where(repo); fs.mkdirSync(dir, { recursive: true }); if (!fs.existsSync(path.join(dir, 'config.json'))) { const r = await fetch(`https://huggingface.co/${repo}/resolve/main/config.json`, { headers: process.env.HF_TOKEN ? { Authorization: `Bearer ${process.env.HF_TOKEN}` } : {} }); if (!r.ok) throw new Error(`${repo}: HTTP ${r.status}`); fs.writeFileSync(path.join(dir, 'config.json'), await r.text()); } return dir; }
main().catch(e => { say('error:', e.message); process.exit(1); });
