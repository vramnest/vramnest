// Step 1 of plans/webgpu-0.3.0.md, in a worker (the processor's threads wait with Atomics.wait, which a page's main thread may not do).
import * as JS from '../../engine/kernels.js';
import * as heap from '../../engine/heap.js';
import { GpuMatmul } from '../../engine/gpu/matmul.js';
const log = s => postMessage({ log: s }), R = { checks: [], speed: [] };
const rnd = (n, s = 1) => { const a = new Float32Array(n); let x = s * 2654435761 >>> 0; for (let i = 0; i < n; i++) { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; a[i] = x / 4294967296 - 0.5; } return a; };
const relErr = (a, b) => { let d = 0, m = 0; for (let i = 0; i < a.length; i++) { d = Math.max(d, Math.abs(a[i] - b[i])); m = Math.max(m, Math.abs(b[i])); } return d / (m || 1); };
const now = () => performance.now();

const g = await GpuMatmul.create();
if (!g) { log('No graphics card found through WebGPU.'); postMessage({ done: { error: 'no gpu' } }); throw new Error('no gpu'); }
R.card = g.info; log(`Card: ${g.info.name} (fallback ${g.info.fallback}, f16 ${g.info.f16}, largest buffer ${(g.info.maxBuffer / 1e6) | 0} MB)`);
const k0 = await heap.init({ threads: Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) - 1)), mb: 1400 });
R.cpu = { threads: k0.threads, simd: k0.simd, cores: navigator.hardwareConcurrency }; log(`Processor: ${k0.threads} threads, WebAssembly SIMD ${k0.simd}, ${navigator.hardwareConcurrency} logical cores\n`);

// ---- 1. the same numbers as the processor ----
log('Correctness against engine/kernels.js (relative to the largest value):');
for (const [n, k, m] of [[1, 37, 53], [3, 64, 100], [5, 70, 129], [33, 96, 200], [64, 130, 67], [130, 192, 480]]) {
  const x = rnd(n * k, 1), W = rnd(m * k, 2), dy = rnd(n * m, 3), y0 = rnd(n * m, 4);
  const bx = g.upload(x), bW = g.upload(W), bdy = g.upload(dy);
  const yr = Float32Array.from(y0); JS.mm(x, n, k, W, m, yr, true); const by = g.upload(y0); g.mm(bx, n, k, bW, m, by, true);
  const dxr = rnd(n * k, 5), bdx = g.upload(dxr); JS.mmBack(dy, n, m, W, k, dxr); g.mmBack(bdy, n, m, bW, k, bdx);
  const dWr = rnd(m * k, 6), bdW = g.upload(dWr); JS.mmGrad(dy, n, m, x, k, dWr); g.mmGrad(bdy, n, m, bx, k, bdW);
  const e = [relErr(await g.read(by, n * m), yr), relErr(await g.read(bdx, n * k), dxr), relErr(await g.read(bdW, m * k), dWr)];
  const ok = e.every(v => v < 1e-5); R.checks.push({ n, k, m, mm: e[0], mmBack: e[1], mmGrad: e[2], pass: ok });
  log(`  ${ok ? 'PASS' : 'FAIL'} n=${n} k=${k} m=${m}: mm ${e[0].toExponential(1)}, mmBack ${e[1].toExponential(1)}, mmGrad ${e[2].toExponential(1)}`);
  [bx, bW, bdy, by, bdx, bdW].forEach(b => b.destroy());
}

// ---- 2. speed ----
const cases = [
  ['Nest, 256 tokens, MLP', 256, 192, 480, 'all'],
  ['SmolLM2-135M, 256 tokens, MLP', 256, 576, 1536, 'all'],
  ['Qwen2.5-0.5B, 256 tokens, MLP', 256, 896, 4864, 'all'],
  ['SmolLM2-135M, 16 rows, output layer', 16, 576, 49152, 'all'],
  ['Qwen2.5-0.5B, writing one token, MLP', 1, 896, 4864, 'mm'],
  ['Qwen2.5-0.5B, writing one token, output layer', 1, 896, 151936, 'mm'],
];
async function timeCpu(f) { f(); let n = 0; const t0 = now(); do { f(); n++; } while (now() - t0 < 400 && n < 200); return (now() - t0) / n; }
async function timeGpu(f) { f(); await g.sync(); let reps = 1, t;
  for (;;) { const t0 = now(); for (let i = 0; i < reps; i++) f(); await g.sync(); t = (now() - t0) / reps; if (t * reps > 300 || reps >= 512) return t; reps *= 4; } }
log('\nSpeed (milliseconds per product; GFLOP/s in brackets). Card: weights and activations already on the card.');
log('Card + copy: x sent to the card and y read back each time, as a step would if it left the card.');
for (const [name, n, k, m, which] of cases) {
  const fl = 2 * n * k * m, gf = t => (fl / t / 1e6).toFixed(1);
  const W = heap.place(rnd(m * k, 2)), x = rnd(n * k, 1), y = new Float32Array(n * m), dy = rnd(n * m, 3), dx = new Float32Array(n * k), dW = heap.alloc(m * k);
  const bW = g.upload(W), bx = g.upload(x), by = g.buffer(n * m), bdy = g.upload(dy), bdx = g.buffer(n * k), bdW = g.buffer(m * k);
  const row = { name, n, k, m };
  row.cpu_mm = await timeCpu(() => heap.mm(x, n, k, W, m, y)); row.gpu_mm = await timeGpu(() => g.mm(bx, n, k, bW, m, by));
  { const t0 = now(); let r = 0; do { g.write(bx, x); g.mm(bx, n, k, bW, m, by); await g.read(by, n * m); r++; } while (now() - t0 < 300 && r < 100); row.gpu_mm_copy = (now() - t0) / r; }
  if (which === 'all') {
    row.cpu_back = await timeCpu(() => heap.mmBack(dy, n, m, W, k, dx)); row.gpu_back = await timeGpu(() => g.mmBack(bdy, n, m, bW, k, bdx));
    row.cpu_grad = await timeCpu(() => heap.mmGrad(dy, n, m, x, k, dW)); row.gpu_grad = await timeGpu(() => g.mmGrad(bdy, n, m, bx, k, bdW));
  }
  R.speed.push(row);
  const f = (c, gg) => `processor ${c.toFixed(2)} (${gf(c)})  card ${gg.toFixed(2)} (${gf(gg)})  ×${(c / gg).toFixed(1)}`;
  log(`\n${name}  [n=${n} k=${k} m=${m}]`);
  log(`  mm      ${f(row.cpu_mm, row.gpu_mm)}   card + copy ${row.gpu_mm_copy.toFixed(2)} ×${(row.cpu_mm / row.gpu_mm_copy).toFixed(1)}`);
  if (which === 'all') { log(`  mmBack  ${f(row.cpu_back, row.gpu_back)}`); log(`  mmGrad  ${f(row.cpu_grad, row.gpu_grad)}`); }
  [bW, bx, by, bdy, bdx, bdW].forEach(b => b.destroy()); heap.release(W); heap.release(dW);
}
R.date = new Date().toISOString(); log('\ndone'); postMessage({ done: R });
