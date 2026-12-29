// The transformer, forward and backward, written out by hand. One sequence at a time; batches are
// built by adding the gradients of several sequences.
import { mm, mmBack, mmGrad, ready, place, alloc } from './heap.js';
import { readConfig, invFreq, shapes } from './config.js';
export const TARGETS = ['q_proj', 'k_proj', 'v_proj', 'o_proj', 'gate_proj', 'up_proj', 'down_proj'];
const zeros = n => new Float32Array(n);

export class Model {
  constructor(config, weights) {
    this.raw = config; this.c = readConfig(config); this.shapes = shapes(this.c); this.w = {};
    for (const [k, s] of Object.entries(this.shapes)) {
      let t = weights[k];
      if (!t && k === 'lm_head.weight') throw new Error('lm_head.weight is missing');
      if (!t) throw new Error(`weight ${k} is missing`);
      const n = s.reduce((a, b) => a * b, 1); if (t.data.length !== n) throw new Error(`${k}: expected ${s} got ${t.shape}`);
      this.w[k] = ready() ? place(t.data) : t.data;
    }
    const extra = Object.keys(weights).filter(k => !this.shapes[k] && !(k.includes('rotary_emb') || k.endsWith('lm_head.weight')));
    if (extra.length) throw new Error(`unexpected weights: ${extra.slice(0, 3).join(', ')}${extra.length > 3 ? '…' : ''}`);
    this.inv = invFreq(this.c); this.lora = null; this.full = false; this.g = null;
  }
  static fromScratch(config, seed = 1) {
    const c = readConfig(config), std = config.initializer_range ?? 0.02, rnd = gauss(seed), w = {};
    for (const [k, s] of Object.entries(shapes(c))) { const n = s.reduce((a, b) => a * b, 1), d = zeros(n); if (k.endsWith('norm.weight')) d.fill(1); else if (!k.endsWith('.bias')) for (let i = 0; i < n; i++) d[i] = rnd() * std; w[k] = { shape: s, data: d }; }
    return new Model(config, w);
  }
  // LoRA as PEFT does it: A from kaiming-uniform(a=sqrt(5)), B zero, so training starts from the base exactly
  addLora({ r = 16, alpha = 32, targets = TARGETS, seed = 1 } = {}) {
    const rnd = uniform(seed); this.lora = { r, alpha, scale: alpha / r, targets, m: {} };
    for (let l = 0; l < this.c.L; l++) for (const t of targets) {
      const name = `model.layers.${l}.${['q_proj', 'k_proj', 'v_proj', 'o_proj'].includes(t) ? 'self_attn' : 'mlp'}.${t}`;
      const [out, inn] = this.shapes[name + '.weight'], mk = n => ready() ? alloc(n) : zeros(n), A = mk(r * inn), B = mk(out * r), b = 1 / Math.sqrt(inn);
      for (let i = 0; i < A.length; i++) A[i] = (rnd() * 2 - 1) * b;
      this.lora.m[name] = { A, B, out, inn };
    }
    return this;
  }
  loadLora(cfg, tensors) {
    const targets = cfg.target_modules, r = cfg.r; this.addLora({ r, alpha: cfg.lora_alpha, targets });
    if (cfg.use_rslora) this.lora.scale = cfg.lora_alpha / Math.sqrt(r);
    for (const [name, m] of Object.entries(this.lora.m)) {
      const a = tensors[`base_model.model.${name}.lora_A.weight`], b = tensors[`base_model.model.${name}.lora_B.weight`];
      if (!a || !b) throw new Error(`adapter has no weights for ${name}`);
      m.A.set(a.data); m.B.set(b.data);
    }
    return this;
  }
  // every number training will change, with a gradient buffer for each
  params() {
    const p = [];
    if (this.lora) for (const [n, m] of Object.entries(this.lora.m)) { p.push({ name: n + '.lora_A', d: m.A }); p.push({ name: n + '.lora_B', d: m.B }); }
    if (this.full) for (const [n, d] of Object.entries(this.w)) p.push({ name: n, d });
    if (!this.g) { this.g = new Map(); for (const q of p) this.g.set(q.d, ready() ? alloc(q.d.length) : zeros(q.d.length)); }
    for (const q of p) q.g = this.g.get(q.d);
    return p;
  }
  grad(d) { return this.g && this.g.get(d); }
  merge() { // W += scale·B·A, then drop the adapter
    if (!this.lora) return this; const s = this.lora.scale;
    for (const [n, m] of Object.entries(this.lora.m)) { const W = this.w[n + '.weight']; for (let o = 0; o < m.out; o++) for (let q = 0; q < this.lora.r; q++) { const b = m.B[o * this.lora.r + q] * s; if (!b) continue; for (let i = 0; i < m.inn; i++) W[o * m.inn + i] += b * m.A[q * m.inn + i]; } }
    this.lora = null; this.g = null; return this;
  }

  // ---- training: loss on one sequence, gradients added into this.g ----
  // ids: token ids; tw: weight of each prediction (ids[t+1] from ids[..t]), already divided by the batch's count
  lossAndGrad(ids, tw, { backward = true } = {}) {
    const c = this.c, n = ids.length - 1, tape = [], T = (d, r, cols) => ({ d, r, c: cols, g: null });
    const G = t => t.g || (t.g = zeros(t.d.length)), wantG = backward;
    const gw = d => this.grad(d), lin = (x, name) => {
      const W = this.w[name + '.weight'], b = this.w[name + '.bias'], [out, inn] = this.shapes[name + '.weight'], y = T(zeros(x.r * out), x.r, out);
      mm(x.d, x.r, inn, W, out, y.d);
      if (b) for (let i = 0; i < x.r; i++) for (let j = 0; j < out; j++) y.d[i * out + j] += b[j];
      const lo = this.lora && this.lora.m[name]; let h = null;
      if (lo) { const r = this.lora.r; h = zeros(x.r * r); mm(x.d, x.r, inn, lo.A, r, h); const t = zeros(x.r * out); mm(h, x.r, r, lo.B, out, t); const s = this.lora.scale; for (let i = 0; i < t.length; i++) y.d[i] += s * t[i]; }
      if (wantG) tape.push(() => {
        if (!y.g) return; const gy = y.g;
        mmBack(gy, x.r, out, W, inn, G(x));
        const gW = gw(W); if (gW) mmGrad(gy, x.r, out, x.d, inn, gW);
        const gb = b && gw(b); if (gb) for (let i = 0; i < x.r; i++) for (let j = 0; j < out; j++) gb[j] += gy[i * out + j];
        if (lo) {
          const r = this.lora.r, s = this.lora.scale, gs = zeros(gy.length); for (let i = 0; i < gy.length; i++) gs[i] = gy[i] * s;
          const gh = zeros(x.r * r); mmBack(gs, x.r, out, lo.B, r, gh);
          const gB = gw(lo.B), gA = gw(lo.A); if (gB) mmGrad(gs, x.r, out, h, r, gB); if (gA) mmGrad(gh, x.r, r, x.d, inn, gA);
          mmBack(gh, x.r, r, lo.A, inn, x.g);
        }
      });
      return y;
    };
    const norm = (x, wd, width = x.c) => { // RMSNorm over groups of `width`
      const rows = x.d.length / width, y = T(zeros(x.d.length), x.r, x.c), inv = zeros(rows);
      for (let i = 0; i < rows; i++) { let s = 0; const o = i * width; for (let j = 0; j < width; j++) s += x.d[o + j] * x.d[o + j]; const r = 1 / Math.sqrt(s / width + c.eps); inv[i] = r; for (let j = 0; j < width; j++) y.d[o + j] = Math.fround(x.d[o + j] * r) * wd[j]; }
      if (wantG) tape.push(() => {
        if (!y.g) return; const gx = G(x), gwd = gw(wd);
        for (let i = 0; i < rows; i++) { const o = i * width, r = inv[i]; let dot = 0; for (let j = 0; j < width; j++) dot += y.g[o + j] * wd[j] * x.d[o + j] * r; dot /= width;
          for (let j = 0; j < width; j++) { const xh = x.d[o + j] * r; gx[o + j] += r * (y.g[o + j] * wd[j] - xh * dot); if (gwd) gwd[j] += y.g[o + j] * xh; } }
      });
      return y;
    };
    const rope = (x, heads) => {
      const hd = c.hd, half = hd / 2, y = T(Float32Array.from(x.d), x.r, x.c), cs = this.cs(x.r);
      for (let p = 0; p < x.r; p++) for (let hh = 0; hh < heads; hh++) { const o = p * x.c + hh * hd; for (let i = 0; i < half; i++) { const co = cs.cos[p * half + i], si = cs.sin[p * half + i], a = x.d[o + i], b = x.d[o + i + half]; y.d[o + i] = a * co - b * si; y.d[o + i + half] = b * co + a * si; } }
      if (wantG) tape.push(() => {
        if (!y.g) return; const gx = G(x);
        for (let p = 0; p < x.r; p++) for (let hh = 0; hh < heads; hh++) { const o = p * x.c + hh * hd; for (let i = 0; i < half; i++) { const co = cs.cos[p * half + i], si = cs.sin[p * half + i], a = y.g[o + i], b = y.g[o + i + half]; gx[o + i] += a * co + b * si; gx[o + i + half] += b * co - a * si; } }
      });
      return y;
    };
    const attn = (q, k, v) => {
      const { H, KV, hd } = c, N = q.r, rep = H / KV, sc = 1 / Math.sqrt(hd), P = zeros(H * N * N), o = T(zeros(N * H * hd), N, H * hd);
      for (let hh = 0; hh < H; hh++) { const kh = Math.floor(hh / rep);
        for (let i = 0; i < N; i++) { const qo = i * H * hd + hh * hd, po = (hh * N + i) * N; let mx = -Infinity;
          for (let j = 0; j <= i; j++) { const ko = j * KV * hd + kh * hd; let s = 0; for (let t = 0; t < hd; t++) s += q.d[qo + t] * k.d[ko + t]; s *= sc; P[po + j] = s; if (s > mx) mx = s; }
          let z = 0; for (let j = 0; j <= i; j++) { const e = Math.exp(P[po + j] - mx); P[po + j] = e; z += e; }
          for (let j = 0; j <= i; j++) { const p = P[po + j] / z; P[po + j] = p; const vo = j * KV * hd + kh * hd; for (let t = 0; t < hd; t++) o.d[qo + t] += p * v.d[vo + t]; } } }
      if (wantG) tape.push(() => {
        if (!o.g) return; const gq = G(q), gk = G(k), gv = G(v), dp = zeros(N);
        for (let hh = 0; hh < H; hh++) { const kh = Math.floor(hh / rep);
          for (let i = 0; i < N; i++) { const qo = i * H * hd + hh * hd, po = (hh * N + i) * N; let sum = 0;
            for (let j = 0; j <= i; j++) { const vo = j * KV * hd + kh * hd; let s = 0; for (let t = 0; t < hd; t++) { s += o.g[qo + t] * v.d[vo + t]; gv[vo + t] += P[po + j] * o.g[qo + t]; } dp[j] = s; sum += P[po + j] * s; }
            for (let j = 0; j <= i; j++) { const ds = P[po + j] * (dp[j] - sum) * sc; if (!ds) continue; const ko = j * KV * hd + kh * hd; for (let t = 0; t < hd; t++) { gq[qo + t] += ds * k.d[ko + t]; gk[ko + t] += ds * q.d[qo + t]; } } } }
      });
      return o;
    };
    const add = (a, b) => { const y = T(zeros(a.d.length), a.r, a.c); for (let i = 0; i < y.d.length; i++) y.d[i] = a.d[i] + b.d[i]; if (wantG) tape.push(() => { if (!y.g) return; const ga = G(a), gb = G(b); for (let i = 0; i < y.g.length; i++) { ga[i] += y.g[i]; gb[i] += y.g[i]; } }); return y; };
    const swiglu = (g, u) => { const y = T(zeros(g.d.length), g.r, g.c); for (let i = 0; i < y.d.length; i++) { const s = 1 / (1 + Math.exp(-g.d[i])); y.d[i] = g.d[i] * s * u.d[i]; }
      if (wantG) tape.push(() => { if (!y.g) return; const gg = G(g), gu = G(u); for (let i = 0; i < y.g.length; i++) { const x = g.d[i], s = 1 / (1 + Math.exp(-x)); gg[i] += y.g[i] * u.d[i] * s * (1 + x * (1 - s)); gu[i] += y.g[i] * x * s; } }); return y; };

    // embedding
    const E = this.w['model.embed_tokens.weight'], x0 = T(zeros(n * c.h), n, c.h);
    for (let i = 0; i < n; i++) x0.d.set(E.subarray(ids[i] * c.h, ids[i] * c.h + c.h), i * c.h);
    if (wantG) tape.push(() => { const gE = gw(E); if (gE && x0.g) for (let i = 0; i < n; i++) for (let j = 0; j < c.h; j++) gE[ids[i] * c.h + j] += x0.g[i * c.h + j]; });
    let x = x0;
    for (let l = 0; l < c.L; l++) {
      const p = `model.layers.${l}.`, hN = norm(x, this.w[p + 'input_layernorm.weight']);
      let q = lin(hN, p + 'self_attn.q_proj'), k = lin(hN, p + 'self_attn.k_proj'); const v = lin(hN, p + 'self_attn.v_proj');
      if (c.qkNorm) { q = norm(q, this.w[p + 'self_attn.q_norm.weight'], c.hd); k = norm(k, this.w[p + 'self_attn.k_norm.weight'], c.hd); }
      q = rope(q, c.H); k = rope(k, c.KV);
      x = add(x, lin(attn(q, k, v), p + 'self_attn.o_proj'));
      const h2 = norm(x, this.w[p + 'post_attention_layernorm.weight']);
      x = add(x, lin(swiglu(lin(h2, p + 'mlp.gate_proj'), lin(h2, p + 'mlp.up_proj')), p + 'mlp.down_proj'));
    }
    const hf = norm(x, this.w['model.norm.weight']), Wo = c.tied ? E : this.w['lm_head.weight'];
    // the output layer and the loss together, a few rows at a time, so the logits never fill memory
    let loss = 0, total = 0; const CH = 16, lse = zeros(n), logits = zeros(CH * c.V);
    for (let i0 = 0; i0 < n; i0 += CH) { const r = Math.min(CH, n - i0); mm(hf.d.subarray(i0 * c.h), r, c.h, Wo, c.V, logits);
      for (let a = 0; a < r; a++) { const i = i0 + a, o = a * c.V; let mx = -Infinity; for (let j = 0; j < c.V; j++) if (logits[o + j] > mx) mx = logits[o + j]; let z = 0; for (let j = 0; j < c.V; j++) z += Math.exp(logits[o + j] - mx); lse[i] = mx + Math.log(z); if (tw[i]) { loss += tw[i] * (lse[i] - logits[o + ids[i + 1]]); total += tw[i]; } } }
    if (backward) {
      const gh = G(hf), gWo = gw(Wo);
      for (let i0 = 0; i0 < n; i0 += CH) { const r = Math.min(CH, n - i0); mm(hf.d.subarray(i0 * c.h), r, c.h, Wo, c.V, logits);
        for (let a = 0; a < r; a++) { const i = i0 + a, o = a * c.V; if (!tw[i]) { logits.fill(0, o, o + c.V); continue; } for (let j = 0; j < c.V; j++) logits[o + j] = Math.exp(logits[o + j] - lse[i]) * tw[i]; logits[o + ids[i + 1]] -= tw[i]; }
        mmBack(logits, r, c.V, Wo, c.h, gh.subarray(i0 * c.h)); if (gWo) mmGrad(logits, r, c.V, hf.d.subarray(i0 * c.h), c.h, gWo); }
      for (let i = tape.length - 1; i >= 0; i--) tape[i]();
    }
    return { loss, weight: total };
  }
  cs(n) { // cos and sin for positions 0..n-1, float32 like the reference
    if (this._cs && this._cs.n >= n) return this._cs; const half = this.c.hd / 2, cos = zeros(n * half), sin = zeros(n * half);
    for (let p = 0; p < n; p++) for (let i = 0; i < half; i++) { const a = Math.fround(p * this.inv[i]); cos[p * half + i] = Math.cos(a); sin[p * half + i] = Math.sin(a); }
    return this._cs = { n, cos, sin };
  }

  // ---- inference with a KV cache ----
  newCache() { return { n: 0, k: [], v: [] }; }
  // logits for the last position (or all with all: true), after feeding ids at the cache's end
  step(ids, cache, { all = false } = {}) {
    const c = this.c, n = ids.length, p0 = cache.n, { H, KV, hd } = c, half = hd / 2, need = p0 + n, cs = this.cs(Math.max(need, 64));
    const lin = (x, rows, name) => { const W = this.w[name + '.weight'], b = this.w[name + '.bias'], [out, inn] = this.shapes[name + '.weight'], y = zeros(rows * out); mm(x, rows, inn, W, out, y); if (b) for (let i = 0; i < rows; i++) for (let j = 0; j < out; j++) y[i * out + j] += b[j];
      const lo = this.lora && this.lora.m[name]; if (lo) { const r = this.lora.r, h = zeros(rows * r), t = zeros(rows * out); mm(x, rows, inn, lo.A, r, h); mm(h, rows, r, lo.B, out, t); for (let i = 0; i < t.length; i++) y[i] += this.lora.scale * t[i]; } return y; };
    const norm = (x, w, width) => { const y = zeros(x.length); for (let o = 0; o < x.length; o += width) { let s = 0; for (let j = 0; j < width; j++) s += x[o + j] * x[o + j]; const r = 1 / Math.sqrt(s / width + c.eps); for (let j = 0; j < width; j++) y[o + j] = Math.fround(x[o + j] * r) * w[j]; } return y; };
    const rope = (x, heads) => { const w = heads * hd; for (let i = 0; i < n; i++) { const p = p0 + i; for (let h = 0; h < heads; h++) { const o = i * w + h * hd; for (let t = 0; t < half; t++) { const co = cs.cos[p * half + t], si = cs.sin[p * half + t], a = x[o + t], b = x[o + t + half]; x[o + t] = a * co - b * si; x[o + t + half] = b * co + a * si; } } } };
    const E = this.w['model.embed_tokens.weight']; let x = zeros(n * c.h);
    for (let i = 0; i < n; i++) x.set(E.subarray(ids[i] * c.h, ids[i] * c.h + c.h), i * c.h);
    for (let l = 0; l < c.L; l++) {
      const p = `model.layers.${l}.`, hN = norm(x, this.w[p + 'input_layernorm.weight'], c.h);
      let q = lin(hN, n, p + 'self_attn.q_proj'), k = lin(hN, n, p + 'self_attn.k_proj'); const v = lin(hN, n, p + 'self_attn.v_proj');
      if (c.qkNorm) { q = norm(q, this.w[p + 'self_attn.q_norm.weight'], hd); k = norm(k, this.w[p + 'self_attn.k_norm.weight'], hd); }
      rope(q, H); rope(k, KV);
      const kw = KV * hd; let K = cache.k[l], Vc = cache.v[l];
      if (!K || K.length < need * kw) { const cap = Math.max(need, (K ? K.length / kw : 0) * 2, 64), K2 = zeros(cap * kw), V2 = zeros(cap * kw); if (K) { K2.set(K.subarray(0, p0 * kw)); V2.set(Vc.subarray(0, p0 * kw)); } cache.k[l] = K = K2; cache.v[l] = Vc = V2; }
      K.set(k, p0 * kw); Vc.set(v, p0 * kw);
      const o = zeros(n * H * hd), rep = H / KV, sc = 1 / Math.sqrt(hd), s = zeros(need);
      for (let i = 0; i < n; i++) { const upto = p0 + i; for (let h = 0; h < H; h++) { const kh = Math.floor(h / rep), qo = i * H * hd + h * hd; let mx = -Infinity;
        for (let j = 0; j <= upto; j++) { const ko = j * kw + kh * hd; let a = 0; for (let t = 0; t < hd; t++) a += q[qo + t] * K[ko + t]; a *= sc; s[j] = a; if (a > mx) mx = a; }
        let z = 0; for (let j = 0; j <= upto; j++) { s[j] = Math.exp(s[j] - mx); z += s[j]; }
        for (let j = 0; j <= upto; j++) { const pj = s[j] / z, vo = j * kw + kh * hd; for (let t = 0; t < hd; t++) o[qo + t] += pj * Vc[vo + t]; } } }
      const ao = lin(o, n, p + 'self_attn.o_proj'); for (let i = 0; i < x.length; i++) x[i] += ao[i];
      const h2 = norm(x, this.w[p + 'post_attention_layernorm.weight'], c.h), g = lin(h2, n, p + 'mlp.gate_proj'), u = lin(h2, n, p + 'mlp.up_proj');
      for (let i = 0; i < g.length; i++) g[i] = g[i] / (1 + Math.exp(-g[i])) * u[i];
      const d = lin(g, n, p + 'mlp.down_proj'); for (let i = 0; i < x.length; i++) x[i] += d[i];
    }
    cache.n = need;
    const rows = all ? n : 1, hf = norm(x.subarray((n - rows) * c.h), this.w['model.norm.weight'], c.h), out = zeros(rows * c.V);
    mm(hf, rows, c.h, c.tied ? E : this.w['lm_head.weight'], c.V, out); return out;
  }
}
// small seeded generators, so runs repeat exactly
export function uniform(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
export function gauss(seed) { const u = uniform(seed); return () => Math.sqrt(-2 * Math.log(u() || 1e-12)) * Math.cos(2 * Math.PI * u()); }
