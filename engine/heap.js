// Weights live in WebAssembly memory so the SIMD kernels read them in place. Activations are copied in
// and out around each call. With shared memory, worker threads split the rows of each product.
import * as JS from './kernels.js';
import { SHARED, SOLO } from './wasm/bytes.js';
const PAGE = 65536, BASE = 1 << 20; // the first megabyte is left to the compiled module
let H = null; const ptr = new WeakMap();
const b64 = s => typeof Buffer !== 'undefined' ? new Uint8Array(Buffer.from(s, 'base64')) : Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const ready = () => !!H;
export function info() { return H ? { simd: true, shared: H.shared, threads: H.workers.length + 1, mb: Math.round(H.mem.buffer.byteLength / 1e6) } : { simd: false, threads: 1 }; }
// shared: grow as needed and allow threads; otherwise a fixed size (`mb`) chosen up front
export async function init({ threads = 1, mb = 1024, workerUrl } = {}) {
  if (H) return info();
  const canShare = typeof SharedArrayBuffer !== 'undefined' && (typeof crossOriginIsolated === 'undefined' || crossOriginIsolated);
  const mem = canShare ? new WebAssembly.Memory({ initial: 64, maximum: 65536, shared: true }) : new WebAssembly.Memory({ initial: Math.ceil(mb * 1e6 / PAGE) });
  const module = await WebAssembly.compile(b64(canShare ? SHARED : SOLO)), inst = await WebAssembly.instantiate(module, { env: { memory: mem, abort() { throw new Error('kernel abort'); } } });
  H = { mem, x: inst.exports, shared: canShare, top: BASE, free: new Map(), scratch: null, workers: [], module };
  H.ctl = alloc(16 * 64); // one control row of 16 words per thread
  if (canShare && threads > 1) await startThreads(threads - 1, workerUrl);
  return info();
}
export function alloc(n) {
  const bytes = Math.ceil(n * 4 / 64) * 64, list = H.free.get(bytes);
  if (list && list.length) { const a = list.pop(); a.fill(0); return a; }
  const at = H.top; H.top += bytes;
  if (H.top > H.mem.buffer.byteLength) { if (!H.shared) throw new Error('out of memory for the model: try a smaller one'); H.mem.grow(Math.ceil((H.top - H.mem.buffer.byteLength) / PAGE) + 64); }
  const a = new Float32Array(H.mem.buffer, at, n); ptr.set(a, at); return a;
}
export function release(a) { const at = ptr.get(a); if (at === undefined) return; const bytes = Math.ceil(a.length * 4 / 64) * 64; if (!H.free.has(bytes)) H.free.set(bytes, []); H.free.get(bytes).push(a); }
export function place(src) { const a = alloc(src.length); a.set(src); return a; }
export const inHeap = a => H && ptr.has(a);
// scratch space for activations, reused call after call
function scratch(bytes) { if (!H.scratch || H.scratch.length * 4 < bytes) { if (H.scratch) release(H.scratch); H.scratch = alloc(Math.ceil(bytes / 4) + 1024); } return ptr.get(H.scratch); }
const view = () => H.view && H.view.buffer === H.mem.buffer ? H.view : (H.view = new Float32Array(H.mem.buffer));
function args(list) { // [array, length, needIn, needOut] → pointers, copying what is not in the heap
  let need = 0; for (const [a, n] of list) if (!ptr.has(a)) need += Math.ceil(n * 4 / 64) * 64;
  let s = need ? scratch(need) : 0; const v = view(), out = [];
  const ps = list.map(([a, n, cin, cout]) => { const p = ptr.get(a); if (p !== undefined) return p; const at = s; s += Math.ceil(n * 4 / 64) * 64; if (cin) v.set(a.subarray(0, n), at / 4); if (cout) out.push([a, n, at]); return at; });
  return [ps, () => { const v2 = view(); for (const [a, n, at] of out) a.set(v2.subarray(at / 4, at / 4 + n)); }];
}
const BIG = 1 << 18;
export function mm(x, n, k, W, m, y, add = false) {
  if (!H) return JS.mm(x, n, k, W, m, y, add);
  const [[px, pw, py], done] = args([[x, n * k, true, false], [W, m * k, true, false], [y, n * m, add, true]]);
  // one row (writing one token): threads split the rows of W instead, since that read is the whole cost
  if (n === 1) run('mm', m, k * m, ([j0, j1]) => [px, k, pw + j0 * k * 4, j1 - j0, py + j0 * 4, add ? 1 : 0, 0, j1 > j0 ? 1 : 0]) || H.x.mm(px, k, pw, m, py, add ? 1 : 0, 0, 1);
  else run('mm', n, n * k * m, i => [px, k, pw, m, py, add ? 1 : 0, ...i]) || H.x.mm(px, k, pw, m, py, add ? 1 : 0, 0, n);
  done();
}
export function mmBack(dy, n, m, W, k, dx) {
  if (!H) return JS.mmBack(dy, n, m, W, k, dx);
  const [[pg, pw, pd], done] = args([[dy, n * m, true, false], [W, m * k, true, false], [dx, n * k, true, true]]);
  run('mmBack', n, n * k * m, i => [pg, m, pw, k, pd, ...i]) || H.x.mmBack(pg, m, pw, k, pd, 0, n); done();
}
export function mmGrad(dy, n, m, x, k, dW) {
  if (!H) return JS.mmGrad(dy, n, m, x, k, dW);
  const [[pg, px, pd], done] = args([[dy, n * m, true, false], [x, n * k, true, false], [dW, m * k, true, true]]);
  (n >= 4 && run('mmGrad', m, n * k * m, i => [pg, n, m, px, k, pd, ...i])) || H.x.mmGrad(pg, n, m, px, k, pd, 0, m); done();
}

// ---- threads: each runs the same module on the same memory; a control row per thread ----
const FN = { mm: 1, mmBack: 2, mmGrad: 3 };
function run(fn, rows, work, argsOf) {
  const W = H.workers.length; if (!W || work < BIG || rows < 2) return false;
  const parts = Math.min(W + 1, rows), step = Math.ceil(rows / parts), c = new Int32Array(H.mem.buffer, ptr.get(H.ctl), 16 * 64);
  for (let t = 1; t < parts; t++) { const a = argsOf([t * step, Math.min(rows, (t + 1) * step)]); if (a.at(-2) >= a.at(-1)) continue; const o = t * 16; for (let q = 0; q < a.length; q++) c[o + 2 + q] = a[q]; c[o + 1] = FN[fn]; Atomics.add(c, o, 1); Atomics.notify(c, o); }
  H.x[fn](...argsOf([0, Math.min(rows, step)]));
  for (let t = 1; t < parts; t++) { const o = t * 16; while (Atomics.load(c, o + 1) !== 0) Atomics.wait(c, o + 1, Atomics.load(c, o + 1), 50); }
  return true;
}
async function startThreads(n, workerUrl) {
  const url = workerUrl || new URL('./thread.js', import.meta.url), ctl = ptr.get(H.ctl);
  for (let t = 1; t <= n; t++) {
    let w; if (typeof Worker !== 'undefined') { w = new Worker(url, { type: 'module' }); }
    else { const { Worker: NW } = await import('node:worker_threads'); w = new NW(url); }
    await new Promise((ok, bad) => { const on = e => { const d = e.data ?? e; if (d === 'ready') ok(); else if (d?.error) bad(new Error(d.error)); }; w.onmessage !== undefined && typeof w.addEventListener === 'function' ? w.addEventListener('message', on) : w.on('message', on); w.postMessage({ module: H.module, memory: H.mem, ctl, slot: t }); });
    if (w.unref) w.unref(); H.workers.push(w);
  }
}
