// AdamW with warmup and a cosine schedule, gradient clipping, held-out evaluation, best checkpoint kept.
export class Trainer {
  constructor(model, { lr = 2e-4, steps = 100, warmup = null, batch = 4, clip = 1, wd = 0, b1 = 0.9, b2 = 0.999, eps = 1e-8, evalEvery = 10, seed = 1 } = {}) {
    Object.assign(this, { model, lr, steps, warmup: warmup ?? Math.max(1, Math.round(steps * 0.05)), batch, clip, wd, b1, b2, eps, evalEvery });
    this.p = model.params(); this.m = this.p.map(q => new Float32Array(q.d.length)); this.v = this.p.map(q => new Float32Array(q.d.length));
    this.t = 0; this.best = null; this.bestLoss = Infinity; this.rand = mulberry(seed); this.order = []; this.at = 0;
  }
  rate(t) { if (t < this.warmup) return this.lr * (t + 1) / this.warmup; const f = (t - this.warmup) / Math.max(1, this.steps - this.warmup); return this.lr * 0.5 * (1 + Math.cos(Math.PI * Math.min(1, f))); }
  next(train) { if (this.at >= this.order.length) { this.order = shuffle([...train.keys()], this.rand); this.at = 0; } return train[this.order[this.at++]]; }
  // one optimizer step on `batch` windows; returns the mean training loss
  step(train, windows) {
    const b = windows || Array.from({ length: Math.min(this.batch, train.length) }, () => this.next(train));
    for (const q of this.p) q.g.fill(0);
    const total = b.reduce((s, w) => s + w.w.reduce((a, x) => a + x, 0), 0); let loss = 0;
    for (const w of b) { const sc = new Float32Array(w.w.length); for (let i = 0; i < sc.length; i++) sc[i] = w.w[i] / total; loss += this.model.lossAndGrad(w.ids, sc).loss; }
    let norm = 0; for (const q of this.p) for (let i = 0; i < q.g.length; i++) norm += q.g[i] * q.g[i]; norm = Math.sqrt(norm);
    const k = this.clip && norm > this.clip ? this.clip / (norm + 1e-6) : 1, lr = this.rate(this.t); this.t++;
    const c1 = 1 - this.b1 ** this.t, c2 = 1 - this.b2 ** this.t;
    this.p.forEach((q, j) => { const m = this.m[j], v = this.v[j], d = q.d, g = q.g;
      for (let i = 0; i < d.length; i++) { const gi = g[i] * k; m[i] = this.b1 * m[i] + (1 - this.b1) * gi; v[i] = this.b2 * v[i] + (1 - this.b2) * gi * gi; if (this.wd) d[i] *= 1 - lr * this.wd; d[i] -= lr * (m[i] / c1) / (Math.sqrt(v[i] / c2) + this.eps); } });
    return { loss, norm, lr };
  }
  // mean loss per trained token on held-out windows; keeps a copy of the best weights
  evaluate(held, { keep = true } = {}) {
    let s = 0, n = 0; for (const w of held) { const r = this.model.lossAndGrad(w.ids, w.w, { backward: false }); s += r.loss; n += r.weight; }
    const l = n ? s / n : NaN; if (keep && l < this.bestLoss) { this.bestLoss = l; this.best = this.p.map(q => Float32Array.from(q.d)); this.bestStep = this.t; }
    return l;
  }
  restoreBest() { if (this.best) this.p.forEach((q, j) => q.d.set(this.best[j])); }
}
export function evaluate(model, windows) { let s = 0, n = 0; for (const w of windows) { const r = model.lossAndGrad(w.ids, w.w, { backward: false }); s += r.loss; n += r.weight; } return n ? s / n : NaN; }
export function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function shuffle(a, r) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
