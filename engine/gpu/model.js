// Fast mode for training: the same model as engine/model.js, kept on the graphics card for the whole step.
// Made from a processor Model (its weights, adapter and settings); download() puts the trained numbers back
// into that Model, which then writes, exports and checks exactly as before. Writing stays on the processor.
import { openGpu } from './device.js';
import { Ops } from './ops.js';
import { Trainer, mulberry } from '../train.js';

export class GpuModel {
  static async create(model, opts) { const g = await openGpu(opts); return g ? new GpuModel(model, g) : null; }
  constructor(model, { device, info }) {
    this.m = model; this.c = model.c; this.info = info; this.device = device; this.failed = null; const o = this.o = new Ops(device);
    this.onError = e => { this.failed ??= e.error?.message || 'graphics card error'; }; device.addEventListener('uncapturederror', this.onError);
    this.w = {}; for (const [k, d] of Object.entries(model.w)) this.w[k] = o.upload(d);
    this.lora = null;
    if (model.lora) { const L = model.lora; this.lora = { r: L.r, scale: L.scale, m: {} };
      for (const [n, x] of Object.entries(L.m)) this.lora.m[n] = { A: o.upload(x.A), B: o.upload(x.B), out: x.out, inn: x.inn, cpuA: x.A, cpuB: x.B }; }
    // what training changes: { name, n, d (card), cpu (processor copy), g (gradient on the card) }
    this.p = [];
    if (this.lora) for (const [n, x] of Object.entries(this.lora.m)) {
      x.gA = o.buffer(x.cpuA.length); x.gB = o.buffer(x.cpuB.length);
      this.p.push({ name: n + '.lora_A', n: x.cpuA.length, d: x.A, cpu: x.cpuA, g: x.gA }, { name: n + '.lora_B', n: x.cpuB.length, d: x.B, cpu: x.cpuB, g: x.gB });
    }
    this.gw = {};
    if (model.full) for (const [k, d] of Object.entries(model.w)) { const g = o.buffer(d.length); this.gw[k] = g; this.p.push({ name: k, n: d.length, d: this.w[k], cpu: d, g }); }
    this.acc = o.buffer(4); this.cs = null;
  }
  params() { return this.p; }
  rope(n) { // the processor's own cos/sin table, so both modes rotate by the same numbers
    const t = this.m.cs(Math.max(n, 64)); if (this.cs && this.cs.t === t) return this.cs;
    const half = this.c.hd / 2, both = new Float32Array(2 * t.n * half); both.set(t.cos.subarray(0, t.n * half)); both.set(t.sin.subarray(0, t.n * half), t.n * half);
    if (this.cs) this.cs.b.destroy(); return this.cs = { t, b: this.o.upload(both), sinOff: t.n * half };
  }

  // Records the loss of one sequence (added into acc[0], its weight into acc[1]) and, with backward, its
  // gradients (added into the gradient buffers). Submits at the end; nothing is read back.
  record(ids, tw, backward = true) {
    const o = this.o, c = this.c, n = ids.length - 1, tape = [], cs = this.rope(n);
    const T = (r, cols) => ({ b: o.tmp(r * cols), r, c: cols, n: r * cols, g: null });
    const G = t => { if (!t.g) { t.g = o.tmp(t.n); o.zero(t.g, t.n); } return t.g; };
    const idb = o.tmp(n + 1), twb = o.tmp(n); o.upload(Uint32Array.from(ids), idb); o.upload(Float32Array.from(tw), twb);
    const lin = (x, name) => {
      const W = this.w[name + '.weight'], b = this.w[name + '.bias'], [out, inn] = this.m.shapes[name + '.weight'], y = T(x.r, out);
      o.mm(x.b, x.r, inn, W, out, y.b);
      if (b) o.each('addBias', { n: y.n, out }, [b, y.b], y.n);
      const lo = this.lora && this.lora.m[name]; let h = null;
      if (lo) { const r = this.lora.r; h = T(x.r, r); o.mm(x.b, x.r, inn, lo.A, r, h.b); const t = T(x.r, out); o.mm(h.b, x.r, r, lo.B, out, t.b); o.each('axpy', { n: y.n, s: this.lora.scale }, [t.b, y.b], y.n); }
      if (backward) tape.push(() => {
        if (!y.g) return;
        o.mmBack(y.g, x.r, out, W, inn, G(x));
        const gW = this.gw[name + '.weight']; if (gW) o.mmGrad(y.g, x.r, out, x.b, inn, gW);
        const gb = b && this.gw[name + '.bias']; if (gb) o.each('colSum', { rows: x.r, out }, [y.g, gb], out);
        if (lo) {
          const r = this.lora.r, gs = T(x.r, out); o.each('scale', { n: y.n, s: this.lora.scale }, [y.g, gs.b], y.n);
          const gh = T(x.r, r); o.zero(gh.b, gh.n); o.mmBack(gs.b, x.r, out, lo.B, r, gh.b);
          o.mmGrad(gs.b, x.r, out, h.b, r, lo.gB); o.mmGrad(gh.b, x.r, r, x.b, inn, lo.gA);
          o.mmBack(gh.b, x.r, r, lo.A, inn, x.g);
        }
      });
      return y;
    };
    const norm = (x, wname, width = x.c) => {
      const rows = x.n / width, y = T(x.r, x.c), inv = T(rows, 1), wd = this.w[wname];
      o.run('rmsnorm', { width, eps: c.eps }, [x.b, wd, y.b, inv.b], rows);
      if (backward) tape.push(() => {
        if (!y.g) return; o.run('rmsnormBack', { width }, [y.g, x.b, wd, inv.b, G(x)], rows);
        const gwd = this.gw[wname]; if (gwd) o.each('rmsnormW', { rows, width }, [y.g, x.b, inv.b, gwd], width);
      });
      return y;
    };
    const rope = (x, heads) => {
      const y = T(x.r, x.c), u = { rows: x.r, heads, hd: c.hd, cols: x.c, sinOff: cs.sinOff }, cnt = x.r * heads * c.hd / 2;
      o.each('rope', { ...u, back: 0 }, [x.b, cs.b, y.b], cnt);
      if (backward) tape.push(() => { if (y.g) o.each('rope', { ...u, back: 1 }, [y.g, cs.b, G(x)], cnt); });
      return y;
    };
    const attn = (q, k, v) => {
      const { H, KV, hd } = c, N = q.r, u = { N, H, KV, hd, sc: 1 / Math.sqrt(hd) }, P = o.tmp(H * N * N), out = T(N, H * hd);
      o.run('attnP', u, [q.b, k.b, P], H * N); o.each('attnO', u, [P, v.b, out.b], out.n);
      if (backward) tape.push(() => {
        if (!out.g) return; const dS = o.tmp(H * N * N);
        o.run('attnDS', u, [P, out.g, v.b, dS], H * N);
        o.each('attnGQ', u, [dS, k.b, G(q)], q.n);
        o.each('attnGKV', u, [dS, P, q.b, out.g, G(k), G(v)], k.n);
      });
      return out;
    };
    const add = (a, b) => { const y = T(a.r, a.c); o.each('add2', { n: y.n }, [a.b, b.b, y.b], y.n);
      if (backward) tape.push(() => { if (!y.g) return; o.each('acc', { n: y.n }, [y.g, G(a)], y.n); o.each('acc', { n: y.n }, [y.g, G(b)], y.n); }); return y; };
    const swiglu = (g, u) => { const y = T(g.r, g.c); o.each('swiglu', { n: y.n }, [g.b, u.b, y.b], y.n);
      if (backward) tape.push(() => { if (y.g) o.each('swigluBack', { n: y.n }, [y.g, g.b, u.b, G(g), G(u)], y.n); }); return y; };

    const Ek = 'model.embed_tokens.weight', E = this.w[Ek], x0 = T(n, c.h);
    o.each('gather', { n, h: c.h }, [idb, E, x0.b], x0.n);
    if (backward) tape.push(() => { const gE = this.gw[Ek]; if (gE && x0.g) o.each('scatter', { n, h: c.h }, [idb, x0.g, gE], c.h); });
    let x = x0;
    for (let l = 0; l < c.L; l++) {
      const p = `model.layers.${l}.`, hN = norm(x, p + 'input_layernorm.weight');
      let q = lin(hN, p + 'self_attn.q_proj'), k = lin(hN, p + 'self_attn.k_proj'); const v = lin(hN, p + 'self_attn.v_proj');
      if (c.qkNorm) { q = norm(q, p + 'self_attn.q_norm.weight', c.hd); k = norm(k, p + 'self_attn.k_norm.weight', c.hd); }
      q = rope(q, c.H); k = rope(k, c.KV);
      x = add(x, lin(attn(q, k, v), p + 'self_attn.o_proj'));
      const h2 = norm(x, p + 'post_attention_layernorm.weight');
      x = add(x, lin(swiglu(lin(h2, p + 'mlp.gate_proj'), lin(h2, p + 'mlp.up_proj')), p + 'mlp.down_proj'));
    }
    const hf = norm(x, 'model.norm.weight'), Wk = c.tied ? Ek : 'lm_head.weight', Wo = this.w[Wk], gWo = this.gw[Wk];
    // the output layer, the loss and its gradient together, 64 rows at a time
    const CH = 64, lg = o.tmp(Math.min(CH, n) * c.V), rl = o.tmp(2 * n);
    for (let i0 = 0; i0 < n; i0 += CH) { const r = Math.min(CH, n - i0);
      o.mm(hf.b, r, c.h, Wo, c.V, lg, { ox: i0 * c.h });
      o.run('xent', { V: c.V, i0, back: backward ? 1 : 0 }, [lg, idb, twb, rl], r);
      if (backward) { o.mmBack(lg, r, c.V, Wo, c.h, G(hf), { odx: i0 * c.h }); if (gWo) o.mmGrad(lg, r, c.V, hf.b, c.h, gWo, { ox: i0 * c.h }); }
    }
    o.run('lossSum', { n }, [rl, this.acc], 1);
    if (backward) for (let i = tape.length - 1; i >= 0; i--) tape[i]();
    o.end(); o.free();
  }
  // the same answer as Model.lossAndGrad (gradients added on the card)
  async lossAndGrad(ids, tw, { backward = true } = {}) {
    this.o.zero(this.acc, 4); this.record(ids, tw, backward); const a = await this.o.read(this.acc, 2); return { loss: a[0], weight: a[1] };
  }
  zeroGrad() { for (const q of this.p) this.o.zero(q.g, q.n); }
  async gradients() { const out = {}; for (const q of this.p) out[q.name] = await this.o.read(q.g, q.n); return out; }
  // trained numbers back into the processor Model
  async download() { for (const q of this.p) q.cpu.set(await this.o.read(q.d, q.n)); return this.m; }
  // the reason fast mode cannot go on, or null
  problem() { return this.failed || (this.info.lost ? 'the graphics card was lost (' + this.info.lost + ')' : null); }
  destroy() { this.device.removeEventListener('uncapturederror', this.onError); this.o.drop(); for (const b of Object.values(this.w)) b.destroy(); for (const q of this.p) { q.g.destroy(); } if (this.lora) for (const x of Object.values(this.lora.m)) { x.A.destroy(); x.B.destroy(); } this.acc.destroy(); }
}

// engine/train.js's Trainer with the optimizer on the card: same schedule, same order of windows, same
// clipping. One read back per step: the loss and the gradient norm.
export class GpuTrainer {
  constructor(gm, { lr = 2e-4, steps = 100, warmup = null, batch = 4, clip = 1, wd = 0, b1 = 0.9, b2 = 0.999, eps = 1e-8, evalEvery = 10, seed = 1 } = {}) {
    Object.assign(this, { model: gm, lr, steps, warmup: warmup ?? Math.max(1, Math.round(steps * 0.05)), batch, clip, wd, b1, b2, eps, evalEvery });
    const o = this.o = gm.o; this.p = gm.params(); this.m = this.p.map(q => o.buffer(q.n)); this.v = this.p.map(q => o.buffer(q.n));
    this.parts = 0; this.at0 = this.p.map(q => { const a = this.parts; this.parts += Math.ceil(q.n / 16384); return a; }); this.part = o.buffer(this.parts);
    this.t = 0; this.best = null; this.bestLoss = Infinity; this.rand = mulberry(seed); this.order = []; this.at = 0;
  }
  rate(t) { return Trainer.prototype.rate.call(this, t); }
  next(train) { return Trainer.prototype.next.call(this, train); }
  // any failure on the card comes out as GpuFailed, so callers can tell it from a mistake in the input
  async step(train, windows) { try { return await this.step1(train, windows); } catch (e) { throw e instanceof GpuFailed ? e : new GpuFailed(this.model.problem() || e.message); } }
  async evaluate(held, opt) { try { return await this.eval1(held, opt); } catch (e) { throw e instanceof GpuFailed ? e : new GpuFailed(this.model.problem() || e.message); } }
  async step1(train, windows) {
    const b = windows || Array.from({ length: Math.min(this.batch, train.length) }, () => this.next(train)), o = this.o, gm = this.model;
    gm.zeroGrad(); o.zero(gm.acc, 4);
    const total = b.reduce((s, w) => s + w.w.reduce((a, x) => a + x, 0), 0);
    for (const w of b) { const sc = new Float32Array(w.w.length); for (let i = 0; i < sc.length; i++) sc[i] = w.w[i] / total; gm.record(w.ids, sc, true); }
    this.p.forEach((q, j) => o.run('sumsq', { n: q.n, at: this.at0[j] }, [q.g, this.part], Math.ceil(q.n / 16384)));
    o.run('normOut', { n: this.parts }, [this.part, gm.acc], 1);
    const lr = this.rate(this.t); this.t++; const c1 = 1 - this.b1 ** this.t, c2 = 1 - this.b2 ** this.t;
    this.p.forEach((q, j) => o.each('adamw', { n: q.n, lr, b1: this.b1, b2: this.b2, c1, c2, eps: this.eps, wd: this.wd, clip: this.clip || 0 }, [q.g, gm.acc, q.d, this.m[j], this.v[j]], q.n));
    const a = await o.read(gm.acc, 3), bad = gm.problem() || (!Number.isFinite(a[0]) || !Number.isFinite(a[2]) ? 'the loss is not a number' : null);
    if (bad) throw new GpuFailed(bad); return { loss: a[0], norm: a[2], lr };
  }
  async eval1(held, { keep = true } = {}) {
    const gm = this.model; this.o.zero(gm.acc, 4); for (const w of held) gm.record(w.ids, w.w, false);
    const a = await this.o.read(gm.acc, 2), l = a[1] ? a[0] / a[1] : NaN; if (gm.problem()) throw new GpuFailed(gm.problem());
    if (keep && l < this.bestLoss) { this.bestLoss = l; if (!this.best) this.best = this.p.map(q => this.o.buffer(q.n)); this.p.forEach((q, j) => this.o.copy(q.d, this.best[j], q.n * 4)); this.bestStep = this.t; }
    return l;
  }
  restoreBest() { if (this.best) this.p.forEach((q, j) => this.o.copy(this.best[j], q.d, q.n * 4)); }
}

export class GpuFailed extends Error { constructor(m) { super(m); this.name = 'GpuFailed'; } }

// Fast mode for a training run: the card's trainer, or a GpuFailed error saying why not. Asks the card for the
// memory first (weights, gradients, optimizer state) and turns its out-of-memory answer into a plain reason.
export async function fastTrainer(model, opts, gpuOpts) {
  const g = await openGpu(gpuOpts); if (!g) throw new GpuFailed('no graphics card is available through WebGPU here');
  const d = g.device; d.pushErrorScope('out-of-memory'); d.pushErrorScope('validation');
  let gm = null, t = null, why = null;
  try { gm = new GpuModel(model, g); t = new GpuTrainer(gm, opts); await d.queue.onSubmittedWorkDone(); } catch (e) { why = e.message; }
  const val = await d.popErrorScope(), mem = await d.popErrorScope();
  why = why || (mem && 'the graphics card does not have enough memory for this model') || (val && 'the graphics card refused the work: ' + val.message) || (gm && gm.problem());
  if (why) { try { gm?.destroy(); } catch {} throw new GpuFailed(why); }
  t.finish = async () => { await gm.download(); for (const b of [...t.m, ...t.v, t.part, ...(t.best || [])]) b.destroy(); gm.destroy(); };
  t.card = g.info.name; return t;
}
