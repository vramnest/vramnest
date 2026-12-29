// The playground's engine thread: loads a model, trains it on the user's text, writes, and exports files.
// It runs the same engine code as the command line, from /lib/engine/.
import * as heap from '/lib/engine/heap.js'; import { fromFiles, ggufTokens } from '/lib/engine/bundle.js'; import { prepare, split } from '/lib/engine/data.js';
import { Trainer } from '/lib/engine/train.js'; import { generate } from '/lib/engine/generate.js'; import { render } from '/lib/engine/chat.js'; import { TARGETS } from '/lib/engine/model.js';
import { writeGguf, modelfile } from '/lib/engine/gguf.js'; import { peftAdapter, hfModel } from '/lib/engine/export.js'; import { count, readConfig } from '/lib/engine/config.js'; import { card, sha256 } from '/lib/engine/registry.js'; import { openGpu } from '/lib/engine/gpu/device.js'; import { fastTrainer } from '/lib/engine/gpu/model.js';
const VERSION = '0.2.0'; // kept equal to package.json by tests/registry.test.js
let files = null, buffers = null, m = null, stop = false, src = null, trained = null, adapter = null, baseHash = null, run = null;
const post = (type, o = {}, tr) => self.postMessage({ type, ...o }, tr || []);
async function fetchAll(base, list, label) { // [name, required] → text or ArrayBuffer, with progress for large files
  const out = {};
  for (const [f, need, bin] of list) {
    const r = await fetch(base + f); if (!r.ok) { if (need) throw new Error(`${label}: ${f} answered ${r.status}`); continue; }
    if (!bin) { out[f] = await r.text(); continue; }
    const total = +r.headers.get('content-length') || 0, reader = r.body.getReader(), parts = []; let got = 0, last = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; if (Date.now() - last > 150) { last = Date.now(); post('progress', { what: `Downloading ${f}`, got, total }); } }
    const b = new Uint8Array(got); let o = 0; for (const p of parts) { b.set(p, o); o += p.length; } out[f] = b.buffer;
  }
  return out;
}
function build() { m = fromFiles(files, buffers, { name: src.name }); trained = null; adapter = null; }
const bin = b => typeof b === 'string' ? new TextEncoder().encode(b).buffer : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
// GGUF and merged files need the adapter folded in: keep the adapter files first, so they can still be saved
function fold() { if (!m.model.lora) return; adapter = peftAdapter(m.model, { base: src.name === 'nest' ? 'vramnest/nest' : src.name }); m.model.merge(); }
async function load({ source, repo }) {
  const threads = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) - 1)), k = await heap.init({ threads, mb: 1400 });
  src = source === 'nest' ? { name: 'nest', base: '/models/nest/' } : { name: repo, base: `https://huggingface.co/${repo}/resolve/main/` };
  const got = await fetchAll(src.base, [['config.json', 1], ['tokenizer.json', 1], ['tokenizer_config.json', 0], ['chat_template.jinja', 0], ['model.safetensors', 1, 1]], src.name);
  files = { config: got['config.json'], tokenizer: got['tokenizer.json'], tokenizerConfig: got['tokenizer_config.json'], chatTemplate: got['chat_template.jinja'] }; buffers = [got['model.safetensors']]; baseHash = null;
  post('progress', { what: 'Placing the weights in memory', got: 1, total: 1 }); build();
  // fast mode is offered only for a real card: a software one (SwiftShader and the like) is slower than the processor
  let gpu = null; try { const g = await openGpu(); if (g && !g.info.fallback) gpu = { name: g.info.name }; } catch {}
  const c = readConfig(m.config); post('loaded', { name: src.name, params: count(c), layers: c.L, hidden: c.h, vocab: c.V, ctx: Math.min(c.maxPos || 2048, 2048), chat: !!m.chat.template, kernels: k, gpu });
}
const pause = () => new Promise(r => setTimeout(r, 0));
async function train({ texts, steps = 80, mode = 'full', lr, seq = 64, batch = 8, rank = 16, keep = 'final', fast = false }) {
  build(); stop = false; run = null; // always from the original weights
  const win = prepare(m.tok, texts, { T: seq, template: m.chat.template, special: m.chat.special, eos: m.eos[0] }), { train, held } = split(win);
  if (train.length < 2) throw new Error('That is too little text. Give it at least a few paragraphs.');
  if (mode === 'full') m.model.full = true; else m.model.addLora({ r: rank, alpha: rank * 2, targets: TARGETS, seed: 1 });
  const opt = { lr: lr ?? (mode === 'full' ? 3e-4 : 2e-3), steps, batch, seed: 1 }, tokens = win.reduce((s, w) => s + w.ids.length - 1, 0);
  // fast mode works on copies on the card: if it fails, the processor starts again from the same untouched weights
  let t = null, where = 'cpu', why = null;
  if (fast) { try { t = await fastTrainer(m.model, opt); where = 'webgpu'; } catch (e) { why = e.message; } }
  for (;;) {
    if (!t) t = new Trainer(m.model, opt);
    try { await loop(t, where, why); break; }
    catch (e) { if (where !== 'webgpu' || e.name !== 'GpuFailed') throw e; why = e.message; t = null; where = 'cpu'; }
  }
  async function loop(t, where, why) {
    const n = t.p.reduce((s, q) => s + (q.n ?? q.d.length), 0), before = await t.evaluate(held), t0 = performance.now();
    post('started', { windows: win.length, held: held.length, tokens, trained: n, before, where, card: where === 'webgpu' ? t.card : null, fallback: why });
    const every = Math.max(1, Math.round(steps / 30)); let done = 0;
    for (let s = 1; s <= steps && !stop; s++) { done = s; const r = await t.step(train), h = s % every === 0 || s === steps ? await t.evaluate(held) : null; post('step', { s, steps, loss: r.loss, held: h, seconds: (performance.now() - t0) / 1000 }); await pause(); }
    // on a few kilobytes the held-out piece is tiny, so by default the last weights are kept (the style you asked for), not the best-scoring ones
    const final = await t.evaluate(held); if (keep === 'best') t.restoreBest();
    if (t.finish) await t.finish(); // the card's numbers back into the model, which writes and exports on the processor
    // for the training card: settings and fingerprints only; the text itself never leaves this tab
    run = { data: { sha256: await sha256(texts.map(x => x.text).join('\n')), tokens, pieces: win.length }, training: { mode, steps: done, lr: opt.lr, seq, batch, seed: 1, rank: mode === 'lora' ? rank : undefined, loss_before: before, loss_best: t.bestLoss, loss_after: final, kept: keep, ...(where === 'webgpu' ? { backend: 'webgpu', gpu: t.card } : {}) } };
    trained = { mode, before, best: t.bestLoss, bestStep: t.bestStep, final, keep, seconds: (performance.now() - t0) / 1000, stopped: stop, where, card: where === 'webgpu' ? t.card : null };
    post('trained', trained);
  }
}
async function write({ prompt, chat, max = 80, temperature = .8, seed = 7, id }) {
  const text = chat && m.chat.template ? render(m.chat.template, [{ role: 'user', content: prompt }], { ...m.chat.special, add_generation_prompt: true }) : prompt;
  const ids = m.tok.encode(text, { bos: !chat }), out = []; let shown = 0, last = 0; const t0 = performance.now();
  generate(m.model, ids, { max, temperature, seed, stop: m.eos, onToken: tk => { out.push(tk); const s = m.tok.decode(out, { skipSpecial: true }); if (!s.endsWith('\uFFFD') && performance.now() - last > 60) { last = performance.now(); post('text', { id, text: s }); shown = s.length; } } });
  post('wrote', { id, text: m.tok.decode(out, { skipSpecial: true }), tokens: out.length, seconds: (performance.now() - t0) / 1000 });
}
async function cardFor(name, bytes, format, weights) {
  baseHash ??= await sha256(new Uint8Array(buffers[0]));
  return card({ engine: `vramnest ${VERSION}`, file: { name, bytes, format, weights }, base: { id: src.name === 'nest' ? 'vramnest/nest' : src.name, sha256: baseHash }, data: run?.data, training: run?.training });
}
async function exportFile({ what, record }) {
  if (what !== 'peft') fold();
  const base = src.name === 'nest' ? 'nest' : src.name.split('/')[1].toLowerCase(), tag = trained ? '-tuned' : '';
  if (what.startsWith('gguf')) { const type = what === 'gguf-q8' ? 'Q8_0' : what === 'gguf-q4' ? 'Q4_0' : 'F16', name = `${base}${tag}-${type.toLowerCase()}`;
    const b = writeGguf(m.model, m.tok, m.tj, { type, name, template: m.chat.template, bos: m.bos, eos: m.eos[0], ...ggufTokens(m) });
    const text = await cardFor(name + '.gguf', b.length, 'gguf', type), buf = bin(b);
    post('file', { name: name + '.gguf', bytes: buf, card: text, record: !!record, extra: { name: 'Modelfile', text: modelfile(name + '.gguf') } }, [buf]); return; }
  if (what === 'peft') { const f = m.model.lora ? peftAdapter(m.model, { base: src.name === 'nest' ? 'vramnest/nest' : src.name }) : adapter; if (!f) throw new Error('Train with LoRA first: the adapter is what LoRA training makes.');
    post('files', { folder: `${base}-adapter`, files: Object.entries(f).map(([n, b]) => ({ name: n, bytes: bin(b) })) }); return; }
  if (what === 'merged') { const f = hfModel(m.model, { dtype: 'F16' }); post('files', { folder: `${base}${tag}-model`, files: [...Object.entries(f).map(([n, b]) => ({ name: n, bytes: bin(b) })), { name: 'tokenizer.json', bytes: bin(files.tokenizer) }, ...(files.tokenizerConfig ? [{ name: 'tokenizer_config.json', bytes: bin(files.tokenizerConfig) }] : [])] }); }
}
self.onmessage = async ({ data: d }) => {
  if (d.type === 'stop') { stop = true; return; }
  try { if (d.type === 'load') await load(d); else if (d.type === 'train') await train(d); else if (d.type === 'write') await write(d); else if (d.type === 'export') await exportFile(d); else if (d.type === 'reset') { build(); post('reset'); } }
  catch (e) { post('error', { message: e.message, during: d.type }); }
};
