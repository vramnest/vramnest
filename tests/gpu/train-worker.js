// Fast-mode training checks (plans/webgpu-0.3.0.md, steps 3 and 4): loss and every gradient against
// engine/model.js, 20 optimizer steps against engine/train.js, then the time of one step in each mode.
import * as heap from '../../engine/heap.js';
import { Model, TARGETS } from '../../engine/model.js';
import { Trainer } from '../../engine/train.js';
import { parse } from '../../engine/safetensors.js';
import { GpuModel, GpuTrainer, fastTrainer } from '../../engine/gpu/model.js';
const log = s => postMessage({ log: s }), R = { grads: [], train: [], speed: [] }, now = () => performance.now();
const only = new URL(location.href).searchParams.get('only') || 'grads,train,speed';
const rng = s => () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
const k0 = only.includes('floor') ? null : await heap.init({ threads: Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) - 1)), mb: 2000 });
R.cpu = k0 && { threads: k0.threads, simd: k0.simd, cores: navigator.hardwareConcurrency };

const tiny = (type, extra = {}) => ({ model_type: type, vocab_size: 300, hidden_size: 64, intermediate_size: 128, num_hidden_layers: 2, num_attention_heads: 4, num_key_value_heads: 2, head_dim: 16, rms_norm_eps: 1e-6, max_position_embeddings: 256, hidden_act: 'silu', initializer_range: 0.1, ...extra });
const seqOf = (n, V, s) => { const r = rng(s); return Array.from({ length: n + 1 }, () => Math.floor(r() * V)); };
const twOf = n => Float32Array.from({ length: n }, (_, i) => (i % 7 === 3 ? 0 : 1 / n));
// biases moved a little and norm weights scaled by 0.9–1.1 (not replaced: a real model's norms are learned), so those paths carry signal
function shake(m, s) { const r = rng(s); for (const [k, d] of Object.entries(m.w)) if (k.endsWith('.bias') || k.endsWith('norm.weight')) for (let i = 0; i < d.length; i++) d[i] = k.endsWith('.bias') ? d[i] + (r() - 0.5) * 0.2 : d[i] * (1 + (r() - 0.5) * 0.2);
  if (m.lora) for (const x of Object.values(m.lora.m)) for (let i = 0; i < x.B.length; i++) x.B[i] = (r() - 0.5) * 0.05; }
const nrm = (a, b) => { let d = 0, t = 0; for (let i = 0; i < a.length; i++) { d += (a[i] - b[i]) ** 2; t += b[i] * b[i]; } return t ? Math.sqrt(d / t) : Math.sqrt(d); };
const rel = (a, b) => { let d = 0, mx = 0; for (let i = 0; i < a.length; i++) { d = Math.max(d, Math.abs(a[i] - b[i])); mx = Math.max(mx, Math.abs(b[i])); } return mx ? d / mx : d; };
async function loadReal(base) { const [cfg, buf] = await Promise.all([fetch(base + 'config.json').then(r => r.json()), fetch(base + 'model.safetensors').then(r => r.arrayBuffer())]); return { cfg, w: parse(buf) }; }

// floor: how far two processor paths (plain JavaScript kernels, then WebAssembly) are apart, next to the card
if (only.includes('floor')) {
  const smol = await loadReal('/tests/real/smol/'), n = 128, ids = seqOf(n, smol.cfg.vocab_size, 5), tw = twOf(n);
  const mk = () => { const w = Object.fromEntries(Object.entries(smol.w).map(([k, t]) => [k, { shape: t.shape, data: Float32Array.from(t.data) }])), m = new Model(smol.cfg, w); m.addLora({ r: 8, alpha: 16, targets: TARGETS, seed: 3 }); shake(m, 9); return m; }; // own copy: without the heap a Model keeps the arrays it is given
  const grads = m => { const p = m.params(); for (const q of p) q.g.fill(0); const r = m.lossAndGrad(ids, tw); return { loss: r.loss, g: Object.fromEntries(p.map(q => [q.name, Float32Array.from(q.g)])) }; };
  let t0 = now(); const js = grads(mk()); postMessage({ log: `plain JavaScript kernels: ${((now() - t0) / 1000).toFixed(0)} s` });
  await heap.init({ threads: Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) - 1)), mb: 2000 });
  const m2 = mk(), wa = grads(m2), gm = await GpuModel.create(m2); gm.zeroGrad(); const gl = await gm.lossAndGrad(ids, tw), gg = await gm.gradients();
  const worst = (A) => { let w = 0, l2 = 0; for (const k of Object.keys(js.g)) { w = Math.max(w, rel(A[k], js.g[k])); l2 = Math.max(l2, nrm(A[k], js.g[k])); } return [w, l2]; };
  const [ww, wl] = worst(wa.g), [gw, gl2] = worst(gg), [cw, cl] = (() => { let w = 0, l2 = 0; for (const k of Object.keys(js.g)) { w = Math.max(w, rel(gg[k], wa.g[k])); l2 = Math.max(l2, nrm(gg[k], wa.g[k])); } return [w, l2]; })();
  const F = { loss: { js: js.loss, wasm: wa.loss, gpu: gl.loss }, wasm_vs_js: { max: ww, l2: wl }, gpu_vs_js: { max: gw, l2: gl2 }, gpu_vs_wasm: { max: cw, l2: cl } };
  postMessage({ log: `SmolLM2-135M LoRA, 128 tokens, worst over 420 gradients (max-relative / l2):\n  WebAssembly against JavaScript: ${ww.toExponential(1)} / ${wl.toExponential(1)}\n  card against JavaScript:        ${gw.toExponential(1)} / ${gl2.toExponential(1)}\n  card against WebAssembly:       ${cw.toExponential(1)} / ${cl.toExponential(1)}\nloss: JS ${js.loss.toFixed(6)}, WebAssembly ${wa.loss.toFixed(6)}, card ${gl.loss.toFixed(6)}` });
  postMessage({ done: F }); await new Promise(() => {}); // stop here without an error
}
const gm0 = await GpuModel.create(Model.fromScratch(tiny('llama'))); if (!gm0) { log('No graphics card found through WebGPU.'); postMessage({ done: { error: 'no gpu' } }); throw new Error('no gpu'); }
R.card = gm0.info; gm0.destroy();
log(`Card: ${R.card.name} · processor: ${k0.threads} threads, WebAssembly SIMD ${k0.simd}, ${navigator.hardwareConcurrency} logical cores`);

// ---- 1. loss and every gradient ----
async function compare(label, m, n, mode, { top = 0 } = {}) {
  if (mode === 'lora') m.addLora({ r: 8, alpha: 16, targets: TARGETS, seed: 3 }); else m.full = true; shake(m, 9);
  const ids = seqOf(n, m.c.V, 5), tw = twOf(n), p = m.params(); for (const q of p) q.g.fill(0);
  let t0 = now(); const cpu = m.lossAndGrad(ids, tw); const tc = now() - t0;
  const gm = await GpuModel.create(m); gm.zeroGrad(); await gm.lossAndGrad(ids, tw); t0 = now(); gm.zeroGrad(); const gpu = await gm.lossAndGrad(ids, tw); await gm.o.sync(); const tg = now() - t0;
  const G = await gm.gradients(); let worst = 0, wname = '';
  const errs = p.map(q => ({ name: q.name, max: rel(G[q.name], q.g), l2: nrm(G[q.name], q.g) })); let wl2 = 0;
  for (const e of errs) { if (!(e.max <= worst)) { worst = e.max; wname = e.name; } wl2 = Math.max(wl2, e.l2); }
  if (top) for (const e of [...errs].sort((a, b) => b.max - a.max).slice(0, top)) log(`      ${e.name}: max ${e.max.toExponential(1)}, l2 ${e.l2.toExponential(1)}`);
  log(`      worst l2 error over all tensors: ${wl2.toExponential(1)}`);
  // 1e-4 for the small models; 1e-3 for deep ones, where the processor's own two kernel paths (JavaScript and
  // WebAssembly) already differ by 2.2e-4 (see floor_result.json: the card is closer to the JavaScript path than WebAssembly is)
  const limit = m.c.L > 8 ? 1e-3 : 1e-4, le = Math.abs(gpu.loss - cpu.loss) / Math.abs(cpu.loss), ok = le < 1e-5 && worst < limit;
  R.grads.push({ label, mode, n, loss_cpu: cpu.loss, loss_gpu: gpu.loss, loss_rel: le, grad_worst: worst, limit, grad_worst_name: wname, tensors: p.length, ms_cpu: tc, ms_gpu: tg, pass: ok });
  log(`  ${ok ? 'PASS' : 'FAIL'} ${label} ${mode}, ${n} tokens: loss ${cpu.loss.toFixed(6)} / ${gpu.loss.toFixed(6)} (${le.toExponential(1)}), worst of ${p.length} gradients ${worst.toExponential(1)} < ${limit} (${wname.replace('model.layers.', 'L')})`);
  gm.destroy(); return ok;
}
if (only.includes('grads')) {
  log('\nLoss and gradients against engine/model.js (gradient error relative to its largest value):');
  for (const [label, cfg] of [['tiny llama (untied output)', tiny('llama', { tie_word_embeddings: false })], ['tiny qwen2 (biases, tied)', tiny('qwen2')], ['tiny qwen3 (q/k norms)', tiny('qwen3')], ['tiny mistral', tiny('mistral', { tie_word_embeddings: false })]])
    if (!only.includes('smolonly')) for (const mode of ['full', 'lora']) await compare(label, Model.fromScratch(cfg, 2), 40, mode);
  const nest = await loadReal('/site/models/nest/');
  if (!only.includes('smolonly')) for (const mode of ['full', 'lora']) await compare('Nest (real weights)', new Model(nest.cfg, nest.w), 128, mode);
  // SmolLM2's weights are not in the repository (tests/README.md says how to fetch them): skipped where they are missing, and on a software card
  const has = !only.includes('soft') && (await fetch('/tests/real/smol/config.json', { method: 'HEAD' })).ok;
  if (!has) log('  (SmolLM2-135M skipped: ' + (only.includes('soft') ? 'too slow on a software card' : 'its weights are not here') + ')');
  const smol = has ? await loadReal('/tests/real/smol/') : null;
  if (has) await compare('SmolLM2-135M (real weights)', new Model(smol.cfg, smol.w), 128, 'lora', { top: 6 });
}

// ---- 2. twenty optimizer steps ----
const windows = (V, count, n, s) => { const r = rng(s), base = Array.from({ length: 24 }, () => Math.floor(r() * V));
  return Array.from({ length: count }, (_, j) => { const ids = Array.from({ length: n + 1 }, (_, i) => base[(i + j) % base.length]); return { ids, w: Float32Array.from({ length: n }, (_, i) => (i < 4 ? 0 : 1)) }; }); };
if (only.includes('train')) {
  log('\n20 optimizer steps, the same windows in the same order, against engine/train.js:');
  const nest = await loadReal('/site/models/nest/');
  for (const mode of ['full', 'lora']) {
    const mk = () => { const m = new Model(nest.cfg, nest.w); if (mode === 'full') m.full = true; else m.addLora({ r: 16, alpha: 32, targets: TARGETS, seed: 1 }); return m; };
    const data = windows(nest.cfg.vocab_size, 24, 64, 11), held = windows(nest.cfg.vocab_size, 3, 64, 12), opt = { lr: mode === 'full' ? 3e-4 : 2e-3, steps: 20, batch: 4, seed: 1 };
    const mc = mk(), tc = new Trainer(mc, opt), lc = []; for (let i = 0; i < 20; i++) lc.push(tc.step(data).loss); const ec = tc.evaluate(held);
    const mg = mk(), gm = await GpuModel.create(mg), tg = new GpuTrainer(gm, opt), lg = []; for (let i = 0; i < 20; i++) lg.push((await tg.step(data)).loss); const eg = await tg.evaluate(held);
    await gm.download(); let wd = 0; for (const q of mc.params()) { const g2 = mg.params().find(x => x.name === q.name); wd = Math.max(wd, rel(g2.d, q.d)); }
    const worst = Math.max(...lc.map((l, i) => Math.abs(lg[i] - l) / Math.abs(l))), ok = worst < 1e-3 && Math.abs(eg - ec) / ec < 1e-3;
    R.train.push({ model: 'Nest', mode, loss_cpu: lc, loss_gpu: lg, worst_rel: worst, held_cpu: ec, held_gpu: eg, weights_rel: wd, pass: ok });
    log(`  ${ok ? 'PASS' : 'FAIL'} Nest ${mode}: loss ${lc[0].toFixed(4)} → ${lc[19].toFixed(4)} (processor) and ${lg[0].toFixed(4)} → ${lg[19].toFixed(4)} (card); worst step difference ${worst.toExponential(1)}; held-out ${ec.toFixed(5)} / ${eg.toFixed(5)}; weights after 20 steps differ by ${wd.toExponential(1)}`);
    gm.destroy();
  }
}

// ---- 3. time of one optimizer step ----
async function speed(label, m, mode, n, batch) {
  if (mode === 'full') m.full = true; else m.addLora({ r: 16, alpha: 32, targets: TARGETS, seed: 1 });
  const data = windows(m.c.V, 8, n, 21), opt = { lr: 1e-4, steps: 100, batch, seed: 1 };
  const tc = new Trainer(m, opt); tc.step(data); let t0 = now(), k = 0; do { tc.step(data); k++; } while (now() - t0 < 4000 && k < 5); const cpu = (now() - t0) / k;
  const gm = await GpuModel.create(m), tg = new GpuTrainer(gm, opt); await tg.step(data); t0 = now(); let j = 0; do { await tg.step(data); j++; } while (now() - t0 < 4000 && j < 20); const gpu = (now() - t0) / j;
  const tokens = batch * n, row = { label, mode, tokens_per_step: tokens, ms_cpu: cpu, ms_gpu: gpu, tok_s_cpu: tokens / cpu * 1000, tok_s_gpu: tokens / gpu * 1000, speedup: cpu / gpu };
  R.speed.push(row); gm.destroy();
  log(`  ${label} ${mode}, ${batch}×${n} tokens: processor ${cpu.toFixed(0)} ms (${row.tok_s_cpu.toFixed(0)} tokens/s), card ${gpu.toFixed(0)} ms (${row.tok_s_gpu.toFixed(0)} tokens/s), ×${row.speedup.toFixed(2)}`);
}
if (only.includes('speed')) {
  log('\nOne optimizer step, processor (WebAssembly, threads) against the card:');
  const nest = await loadReal('/site/models/nest/');
  await speed('Nest', new Model(nest.cfg, nest.w), 'full', 64, 8);
  await speed('Nest', new Model(nest.cfg, nest.w), 'lora', 64, 8);
  const smol = await loadReal('/tests/real/smol/');
  await speed('SmolLM2-135M', new Model(smol.cfg, smol.w), 'lora', 128, 4);
}
// ---- 4. the card failing in the middle of a run ----
if (only.includes('fail')) {
  log('\nThe card lost after two steps (device.destroy()):');
  const nest = await loadReal('/site/models/nest/'), m = new Model(nest.cfg, nest.w); m.addLora({ r: 16, alpha: 32, targets: TARGETS, seed: 1 });
  const data = windows(nest.cfg.vocab_size, 8, 64, 31), opt = { lr: 2e-3, steps: 10, batch: 4, seed: 1 }, B0 = Object.values(m.lora.m).map(x => Float32Array.from(x.B));
  const t = await fastTrainer(m, opt); await t.step(data); await t.step(data); t.model.device.destroy(); let err = null;
  try { await t.step(data); } catch (e) { err = e; }
  const untouched = Object.values(m.lora.m).every((x, i) => x.B.every((v, j) => v === B0[i][j]));
  const c = new Trainer(m, opt), l = c.step(data).loss; let again = null; try { const t2 = await fastTrainer(m, opt); again = (await t2.step(data)).loss; await t2.finish(); } catch (e) { again = 'failed: ' + e.message; }
  const ok = err?.name === 'GpuFailed' && untouched && Number.isFinite(l) && typeof again === 'number';
  R.fail = { error: err && `${err.name}: ${err.message}`, untouched, cpu_loss_after: l, new_device_loss: again, pass: ok };
  log(`  ${ok ? 'PASS' : 'FAIL'} error: ${err && err.name + ': ' + err.message}; processor weights untouched: ${untouched}; processor step after it: loss ${l.toFixed(4)}; a new device afterwards: ${typeof again === 'number' ? 'loss ' + again.toFixed(4) : again}`);
}
R.date = new Date().toISOString(); log('\ndone'); postMessage({ done: R });
