// Every operation a training step needs, as WebGPU compute shaders, recorded into one command stream.
// Each kernel is its own shader module with its own bindings: binding 0 is a small uniform block, then the
// storage arrays in the order given. Element offsets go in the uniforms, so a call can work on a slice.
//
// Ordering rule: queue.writeBuffer runs when it is called, before any recorded work that is not yet submitted.
// So uniforms use a fresh slot per call until end() submits, and callers write their inputs only after end().

const WG = 256;
const IDX = 'fn gi(w: vec3u, n: vec3u, l: u32) -> u32 { return (w.y * n.x + w.x) * 256u + l; }\nfn wi(w: vec3u, n: vec3u) -> u32 { return w.y * n.x + w.x; }\n';
const B = '@builtin(workgroup_id) w: vec3u, @builtin(num_workgroups) nw: vec3u, @builtin(local_invocation_index) l: u32';

// name: [uniform fields ('name:u' or 'name:f'), storage ('r x' read f32, 'ru x' read u32, 'w x' read_write f32), workgroup size, body]
const K = {
  zero: ['n:u off:u', 'w y', 256, `let i = gi(w, nw, l); if (i < p.n) { y[p.off + i] = 0.0; }`],
  acc: ['n:u ox:u oy:u', 'r x,w y', 256, `let i = gi(w, nw, l); if (i < p.n) { y[p.oy + i] += x[p.ox + i]; }`],
  add2: ['n:u', 'r a,r b,w y', 256, `let i = gi(w, nw, l); if (i < p.n) { y[i] = a[i] + b[i]; }`],
  scale: ['n:u s:f', 'r x,w y', 256, `let i = gi(w, nw, l); if (i < p.n) { y[i] = p.s * x[i]; }`],
  axpy: ['n:u s:f', 'r x,w y', 256, `let i = gi(w, nw, l); if (i < p.n) { y[i] += p.s * x[i]; }`],
  gather: ['n:u h:u', 'ru ids,r E,w x', 256, `let i = gi(w, nw, l); if (i < p.n * p.h) { let r = i / p.h; x[i] = E[ids[r] * p.h + i % p.h]; }`],
  // one thread per column, rows in order: no two threads touch the same number
  scatter: ['n:u h:u', 'ru ids,r gx,w gE', 256, `let j = gi(w, nw, l); if (j < p.h) { for (var r = 0u; r < p.n; r++) { gE[ids[r] * p.h + j] += gx[r * p.h + j]; } }`],
  addBias: ['n:u out:u', 'r b,w y', 256, `let i = gi(w, nw, l); if (i < p.n) { y[i] += b[i % p.out]; }`],
  colSum: ['rows:u out:u', 'r g,w gb', 256, `let j = gi(w, nw, l); if (j < p.out) { var s = 0.0; for (var r = 0u; r < p.rows; r++) { s += g[r * p.out + j]; } gb[j] += s; }`],
  rmsnorm: ['width:u eps:f', 'r x,r g,w y,w inv', 256, `
    let row = wi(w, nw); let o = row * p.width; var s = 0.0;
    for (var j = l; j < p.width; j += 256u) { s += x[o + j] * x[o + j]; }
    red[l] = s; workgroupBarrier();
    for (var k = 128u; k > 0u; k >>= 1u) { if (l < k) { red[l] += red[l + k]; } workgroupBarrier(); }
    let r = 1.0 / sqrt(red[0] / f32(p.width) + p.eps);
    if (l == 0u) { inv[row] = r; }
    for (var j = l; j < p.width; j += 256u) { y[o + j] = (x[o + j] * r) * g[j]; }`],
  rmsnormBack: ['width:u', 'r gy,r x,r g,r inv,w gx', 256, `
    let row = wi(w, nw); let o = row * p.width; let r = inv[row]; var s = 0.0;
    for (var j = l; j < p.width; j += 256u) { s += gy[o + j] * g[j] * x[o + j] * r; }
    red[l] = s; workgroupBarrier();
    for (var k = 128u; k > 0u; k >>= 1u) { if (l < k) { red[l] += red[l + k]; } workgroupBarrier(); }
    let dot = red[0] / f32(p.width);
    for (var j = l; j < p.width; j += 256u) { gx[o + j] += r * (gy[o + j] * g[j] - x[o + j] * r * dot); }`],
  rmsnormW: ['rows:u width:u', 'r gy,r x,r inv,w gw', 256, `
    let j = gi(w, nw, l); if (j < p.width) { var s = 0.0; for (var r = 0u; r < p.rows; r++) { let o = r * p.width + j; s += gy[o] * x[o] * inv[r]; } gw[j] += s; }`],
  // forward: y = rotate(x); back: y += rotate⁻¹(x)
  rope: ['rows:u heads:u hd:u cols:u sinOff:u back:u', 'r x,r cs,w y', 256, `
    let half = p.hd / 2u; let id = gi(w, nw, l); if (id >= p.rows * p.heads * half) { return; }
    let i = id % half; let hh = (id / half) % p.heads; let r = id / (half * p.heads);
    let o = r * p.cols + hh * p.hd; let co = cs[r * half + i]; let si = cs[p.sinOff + r * half + i];
    let a = x[o + i]; let b = x[o + i + half];
    if (p.back == 0u) { y[o + i] = a * co - b * si; y[o + i + half] = b * co + a * si; }
    else { y[o + i] += a * co + b * si; y[o + i + half] += b * co - a * si; }`],
  // one workgroup per (head, query): scores, then softmax in place
  attnP: ['N:u H:u KV:u hd:u sc:f', 'r q,r k,w P', 64, `
    let id = wi(w, nw); let hh = id / p.N; let i = id % p.N; let kh = hh / (p.H / p.KV);
    let qo = i * p.H * p.hd + hh * p.hd; let po = (hh * p.N + i) * p.N; var mx = -3.4e38;
    for (var j = l; j <= i; j += 64u) { let ko = j * p.KV * p.hd + kh * p.hd; var s = 0.0;
      for (var t = 0u; t < p.hd; t++) { s += q[qo + t] * k[ko + t]; } s *= p.sc; P[po + j] = s; mx = max(mx, s); }
    red[l] = mx; workgroupBarrier();
    for (var m = 32u; m > 0u; m >>= 1u) { if (l < m) { red[l] = max(red[l], red[l + m]); } workgroupBarrier(); }
    let top = red[0]; workgroupBarrier(); var z = 0.0;
    for (var j = l; j <= i; j += 64u) { let e = exp(P[po + j] - top); P[po + j] = e; z += e; }
    red[l] = z; workgroupBarrier();
    for (var m = 32u; m > 0u; m >>= 1u) { if (l < m) { red[l] += red[l + m]; } workgroupBarrier(); }
    let zz = red[0];
    for (var j = l; j <= i; j += 64u) { P[po + j] = P[po + j] / zz; }`],
  attnO: ['N:u H:u KV:u hd:u', 'r P,r v,w o', 256, `
    let id = gi(w, nw, l); if (id >= p.N * p.H * p.hd) { return; }
    let t = id % p.hd; let hh = (id / p.hd) % p.H; let i = id / (p.hd * p.H); let kh = hh / (p.H / p.KV);
    let po = (hh * p.N + i) * p.N; var s = 0.0;
    for (var j = 0u; j <= i; j++) { s += P[po + j] * v[j * p.KV * p.hd + kh * p.hd + t]; }
    o[id] = s;`],
  // dS = P·(dP − Σ P·dP)·sc, with dP = go·vᵀ
  attnDS: ['N:u H:u KV:u hd:u sc:f', 'r P,r go,r v,w dS', 64, `
    let id = wi(w, nw); let hh = id / p.N; let i = id % p.N; let kh = hh / (p.H / p.KV);
    let qo = i * p.H * p.hd + hh * p.hd; let po = (hh * p.N + i) * p.N; var s = 0.0;
    for (var j = l; j <= i; j += 64u) { let vo = j * p.KV * p.hd + kh * p.hd; var d = 0.0;
      for (var t = 0u; t < p.hd; t++) { d += go[qo + t] * v[vo + t]; } dS[po + j] = d; s += P[po + j] * d; }
    red[l] = s; workgroupBarrier();
    for (var m = 32u; m > 0u; m >>= 1u) { if (l < m) { red[l] += red[l + m]; } workgroupBarrier(); }
    let sum = red[0];
    for (var j = l; j <= i; j += 64u) { dS[po + j] = P[po + j] * (dS[po + j] - sum) * p.sc; }`],
  attnGQ: ['N:u H:u KV:u hd:u', 'r dS,r k,w gq', 256, `
    let id = gi(w, nw, l); if (id >= p.N * p.H * p.hd) { return; }
    let t = id % p.hd; let hh = (id / p.hd) % p.H; let i = id / (p.hd * p.H); let kh = hh / (p.H / p.KV);
    let po = (hh * p.N + i) * p.N; var s = 0.0;
    for (var j = 0u; j <= i; j++) { s += dS[po + j] * k[j * p.KV * p.hd + kh * p.hd + t]; }
    gq[id] += s;`],
  attnGKV: ['N:u H:u KV:u hd:u', 'r dS,r P,r q,r go,w gk,w gv', 256, `
    let id = gi(w, nw, l); if (id >= p.N * p.KV * p.hd) { return; }
    let t = id % p.hd; let kh = (id / p.hd) % p.KV; let j = id / (p.hd * p.KV); let rep = p.H / p.KV;
    var sk = 0.0; var sv = 0.0;
    for (var e = 0u; e < rep; e++) { let hh = kh * rep + e;
      for (var i = j; i < p.N; i++) { let pi = (hh * p.N + i) * p.N + j; let qo = i * p.H * p.hd + hh * p.hd + t;
        sk += dS[pi] * q[qo]; sv += P[pi] * go[qo]; } }
    gk[id] += sk; gv[id] += sv;`],
  swiglu: ['n:u', 'r g,r u,w y', 256, `let i = gi(w, nw, l); if (i < p.n) { let s = 1.0 / (1.0 + exp(-g[i])); y[i] = g[i] * s * u[i]; }`],
  swigluBack: ['n:u', 'r gy,r g,r u,w gg,w gu', 256, `
    let i = gi(w, nw, l); if (i < p.n) { let x = g[i]; let s = 1.0 / (1.0 + exp(-x));
      gg[i] += gy[i] * u[i] * s * (1.0 + x * (1.0 - s)); gu[i] += gy[i] * x * s; }`],
  // one workgroup per row of a chunk of logits: log-sum-exp, the row's loss, and (back) the logits' gradient in place
  xent: ['V:u i0:u back:u', 'w lg,ru ids,r tw,w rl', 256, `
    let a = wi(w, nw); let i = p.i0 + a; let o = a * p.V; var mx = -3.4e38;
    for (var j = l; j < p.V; j += 256u) { mx = max(mx, lg[o + j]); }
    red[l] = mx; workgroupBarrier();
    for (var m = 128u; m > 0u; m >>= 1u) { if (l < m) { red[l] = max(red[l], red[l + m]); } workgroupBarrier(); }
    let top = red[0]; workgroupBarrier(); var z = 0.0;
    for (var j = l; j < p.V; j += 256u) { z += exp(lg[o + j] - top); }
    red[l] = z; workgroupBarrier();
    for (var m = 128u; m > 0u; m >>= 1u) { if (l < m) { red[l] += red[l + m]; } workgroupBarrier(); }
    let lse = top + log(red[0]); let wt = tw[i]; let tg = ids[i + 1u];
    if (l == 0u) { if (wt != 0.0) { rl[2u * i] = wt * (lse - lg[o + tg]); rl[2u * i + 1u] = wt; } else { rl[2u * i] = 0.0; rl[2u * i + 1u] = 0.0; } }
    if (p.back == 1u) { workgroupBarrier();
      for (var j = l; j < p.V; j += 256u) { if (wt != 0.0) { lg[o + j] = exp(lg[o + j] - lse) * wt; } else { lg[o + j] = 0.0; } }
      workgroupBarrier(); if (l == 0u && wt != 0.0) { lg[o + tg] -= wt; } }`],
  // in order, one thread, so the sum is the same every run
  lossSum: ['n:u', 'r rl,w acc', 1, `var s = 0.0; var t = 0.0; for (var i = 0u; i < p.n; i++) { s += rl[2u * i]; t += rl[2u * i + 1u]; } acc[0] += s; acc[1] += t;`],
  sumsq: ['n:u at:u', 'r g,w part', 256, `
    let b = wi(w, nw); let start = b * 16384u; var s = 0.0;
    for (var e = 0u; e < 64u; e++) { let i = start + e * 256u + l; if (i < p.n) { s += g[i] * g[i]; } }
    red[l] = s; workgroupBarrier();
    for (var k = 128u; k > 0u; k >>= 1u) { if (l < k) { red[l] += red[l + k]; } workgroupBarrier(); }
    if (l == 0u) { part[p.at + b] = red[0]; }`],
  normOut: ['n:u', 'r part,w acc', 256, `
    var s = 0.0; for (var i = l; i < p.n; i += 256u) { s += part[i]; }
    red[l] = s; workgroupBarrier();
    for (var k = 128u; k > 0u; k >>= 1u) { if (l < k) { red[l] += red[l + k]; } workgroupBarrier(); }
    if (l == 0u) { acc[2] = sqrt(red[0]); }`],
  // AdamW as engine/train.js does it, clipping by the global norm in acc[2]
  adamw: ['n:u lr:f b1:f b2:f c1:f c2:f eps:f wd:f clip:f', 'r g,r acc,w d,w m,w v', 256, `
    let i = gi(w, nw, l); if (i >= p.n) { return; }
    let norm = acc[2]; var k = 1.0; if (p.clip > 0.0 && norm > p.clip) { k = p.clip / (norm + 1e-6); }
    let gg = g[i] * k; m[i] = p.b1 * m[i] + (1.0 - p.b1) * gg; v[i] = p.b2 * v[i] + (1.0 - p.b2) * gg * gg;
    if (p.wd != 0.0) { d[i] *= 1.0 - p.lr * p.wd; }
    d[i] -= p.lr * (m[i] / p.c1) / (sqrt(v[i] / p.c2) + p.eps);`],
};

const MATMUL = `
struct P { M: u32, N: u32, K: u32, add: u32, sai: u32, sat: u32, sbt: u32, sbj: u32, oa: u32, ob: u32, oc: u32 };
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> A: array<f32>;
@group(0) @binding(2) var<storage, read> Bm: array<f32>;
@group(0) @binding(3) var<storage, read_write> C: array<f32>;
var<workgroup> As: array<f32, 1024>;
var<workgroup> Bs: array<f32, 1024>;
@compute @workgroup_size(16, 16)
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_id) l: vec3u) {
  let i0 = wg.y * 64u; let j0 = wg.x * 64u; let tid = l.y * 16u + l.x;
  var c0 = vec4f(0.0); var c1 = vec4f(0.0); var c2 = vec4f(0.0); var c3 = vec4f(0.0);
  for (var k0 = 0u; k0 < p.K; k0 += 16u) {
    for (var q = 0u; q < 4u; q++) {
      let e = tid + q * 256u;
      var t = e % 16u; var ii = e / 16u; if (p.sat != 1u) { ii = e % 64u; t = e / 64u; }
      var v = 0.0; if (i0 + ii < p.M && k0 + t < p.K) { v = A[p.oa + (i0 + ii) * p.sai + (k0 + t) * p.sat]; }
      As[t * 64u + ii] = v;
      var tb = e % 16u; var jj = e / 16u; if (p.sbt != 1u) { jj = e % 64u; tb = e / 64u; }
      var x = 0.0; if (j0 + jj < p.N && k0 + tb < p.K) { x = Bm[p.ob + (k0 + tb) * p.sbt + (j0 + jj) * p.sbj]; }
      Bs[tb * 64u + jj] = x;
    }
    workgroupBarrier();
    for (var t = 0u; t < 16u; t++) {
      let ai = t * 64u + l.y * 4u; let bj = t * 64u + l.x * 4u;
      let b = vec4f(Bs[bj], Bs[bj + 1u], Bs[bj + 2u], Bs[bj + 3u]);
      c0 += As[ai] * b; c1 += As[ai + 1u] * b; c2 += As[ai + 2u] * b; c3 += As[ai + 3u] * b;
    }
    workgroupBarrier();
  }
  var rows = array<vec4f, 4>(c0, c1, c2, c3);
  for (var r = 0u; r < 4u; r++) {
    let i = i0 + l.y * 4u + r; if (i >= p.M) { break; }
    for (var c = 0u; c < 4u; c++) {
      let j = j0 + l.x * 4u + c; if (j >= p.N) { break; }
      let o = p.oc + i * p.N + j; var prev = 0.0; if (p.add == 1u) { prev = C[o]; }
      C[o] = prev + rows[r][c];
    }
  }
}`;

function source(name) {
  const [u, s, size, body] = K[name], fields = u.split(' ').map(f => f.split(':'));
  let src = `struct U { ${fields.map(([n, t]) => `${n}: ${t === 'f' ? 'f32' : 'u32'}`).join(', ')} };\n@group(0) @binding(0) var<uniform> p: U;\n`;
  s.split(',').forEach((d, i) => { const [kind, n] = d.split(' '); src += `@group(0) @binding(${i + 1}) var<storage, ${kind[0] === 'w' ? 'read_write' : 'read'}> ${n}: array<${kind === 'ru' ? 'u32' : 'f32'}>;\n`; });
  src += `var<workgroup> red: array<f32, ${Math.max(size, 1)}>;\n` + IDX + `@compute @workgroup_size(${size})\nfn main(${B}) {\n${body}\n}\n`;
  return { src, fields };
}

const SLOT = 256, SLOTS = 4096;
export class Ops {
  constructor(device) {
    this.d = device; this.k = {}; this.slot = 0; this.pass = null; this.enc = null;
    const U = globalThis.GPUBufferUsage; this.uni = device.createBuffer({ size: SLOT * SLOTS, usage: U.UNIFORM | U.COPY_DST });
    this.raw = new ArrayBuffer(SLOT * SLOTS); this.dirty = 0;
    for (const name of Object.keys(K)) { const { src, fields } = source(name); this.k[name] = { fields, size: K[name][2], pipe: device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: src, label: name }), entryPoint: 'main' } }) }; }
    this.k.mm = { fields: 'M N K add sai sat sbt sbj oa ob oc'.split(' ').map(n => [n, 'u']), pipe: device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: MATMUL, label: 'mm' }), entryPoint: 'main' } }) };
    this.pool = new Map(); this.live = [];
  }
  // ---- buffers ----
  buffer(n) { const U = globalThis.GPUBufferUsage; return this.d.createBuffer({ size: Math.max(16, Math.ceil(n / 4) * 16), usage: U.STORAGE | U.COPY_SRC | U.COPY_DST }); }
  upload(a, b) { b = b || this.buffer(a.length); put(this.d.queue, b, a); return b; }
  // scratch buffers for one call; free() gives them back once the call's work is submitted
  tmp(n) { const key = Math.max(4, Math.ceil(n / 4) * 4), list = this.pool.get(key); const b = list && list.length ? list.pop() : this.buffer(key); this.live.push([key, b]); return b; }
  free() { for (const [k, b] of this.live) { if (!this.pool.has(k)) this.pool.set(k, []); this.pool.get(k).push(b); } this.live = []; }
  drop() { this.free(); for (const l of this.pool.values()) for (const b of l) b.destroy(); this.pool.clear(); }
  async read(b, n, at = 0) {
    this.end(); const U = globalThis.GPUBufferUsage, s = this.d.createBuffer({ size: n * 4, usage: U.MAP_READ | U.COPY_DST });
    const e = this.d.createCommandEncoder(); e.copyBufferToBuffer(b, at * 4, s, 0, n * 4); this.d.queue.submit([e.finish()]);
    await s.mapAsync(1); const out = new Float32Array(s.getMappedRange().slice(0)); s.unmap(); s.destroy(); return out;
  }
  copy(src, dst, bytes) { this.end(); const e = this.d.createCommandEncoder(); e.copyBufferToBuffer(src, 0, dst, 0, bytes); this.d.queue.submit([e.finish()]); }
  // ---- recording ----
  run(name, u, bufs, groups) {
    const k = this.k[name]; if (this.slot >= SLOTS) this.end();
    const at = this.slot++ * SLOT, dv = new DataView(this.raw, at, SLOT);
    k.fields.forEach(([n, t], i) => { const v = u[n] ?? 0; if (t === 'f') dv.setFloat32(i * 4, v, true); else dv.setUint32(i * 4, v >>> 0, true); });
    this.dirty = this.slot;
    if (!this.pass) { this.enc = this.d.createCommandEncoder(); this.pass = this.enc.beginComputePass(); }
    const entries = [{ binding: 0, resource: { buffer: this.uni, offset: at, size: Math.max(16, Math.ceil(k.fields.length / 4) * 16) } }];
    bufs.forEach((b, i) => entries.push({ binding: i + 1, resource: { buffer: b } }));
    this.pass.setPipeline(k.pipe); this.pass.setBindGroup(0, this.d.createBindGroup({ layout: k.pipe.getBindGroupLayout(0), entries }));
    const [x, y] = typeof groups === 'number' ? grid(groups) : groups; this.pass.dispatchWorkgroups(x, y);
  }
  each(name, u, bufs, n) { this.run(name, u, bufs, Math.ceil(n / WG)); }
  end() {
    if (!this.pass) return; this.pass.end();
    this.d.queue.writeBuffer(this.uni, 0, this.raw, 0, this.dirty * SLOT); // the uniforms of this batch, before it runs
    this.d.queue.submit([this.enc.finish()]); this.pass = this.enc = null; this.slot = 0; this.dirty = 0;
  }
  async sync() { this.end(); await this.d.queue.onSubmittedWorkDone(); }
  // ---- products, as engine/kernels.js; o* are element offsets ----
  mm(x, n, k, W, m, y, { add = false, ox = 0, oy = 0 } = {}) { this.prod(x, W, y, n, m, k, add, k, 1, 1, k, ox, 0, oy); }
  mmBack(dy, n, m, W, k, dx, { ody = 0, odx = 0 } = {}) { this.prod(dy, W, dx, n, k, m, true, m, 1, k, 1, ody, 0, odx); }
  mmGrad(dy, n, m, x, k, dW, { ody = 0, ox = 0 } = {}) { this.prod(dy, x, dW, m, k, n, true, 1, m, k, 1, ody, ox, 0); }
  prod(A, Bm, C, M, N, K, add, sai, sat, sbt, sbj, oa, ob, oc) {
    this.run('mm', { M, N, K, add: add ? 1 : 0, sai, sat, sbt, sbj, oa, ob, oc }, [A, Bm, C], [Math.ceil(N / 64), Math.ceil(M / 64)]);
  }
  zero(b, n, off = 0) { this.each('zero', { n, off }, [b], n); }
}
// Weights sit in the processor's shared WebAssembly memory. Chrome takes those views as they are; Dawn in Node
// takes only unshared memory, so shared views are copied in pieces of 16 MB on the way.
function put(q, b, a) {
  if (typeof SharedArrayBuffer === 'undefined' || !(a.buffer instanceof SharedArrayBuffer)) { q.writeBuffer(b, 0, a.buffer, a.byteOffset, a.byteLength); return; }
  const C = 1 << 22, tmp = new a.constructor(Math.min(C, a.length));
  for (let i = 0; i < a.length; i += C) { const n = Math.min(C, a.length - i), t = n === tmp.length ? tmp : tmp.subarray(0, n); t.set(a.subarray(i, i + n)); q.writeBuffer(b, i * 4, t.buffer, 0, n * 4); }
}
function grid(g) { if (g <= 65535) return [Math.max(1, g), 1]; const y = Math.ceil(g / 65535); return [Math.ceil(g / y), y]; }
