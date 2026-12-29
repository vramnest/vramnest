// The three matrix products of engine/kernels.js, on a graphics card. Same meaning, same row-major layout:
//   mm      y[n,m]  (+)= x[n,k] · W[m,k]ᵀ
//   mmBack  dx[n,k]  += dy[n,m] · W[m,k]
//   mmGrad  dW[m,k]  += dy[n,m]ᵀ · x[n,k]
// All three are one shader, C[M,N] (+)= A·B with A and B read through strides. Calls are recorded into one
// command buffer and sent together at sync(), so a whole step can run without waiting on the card.
import { openGpu } from './device.js';

const WGSL = /* wgsl */`
struct P { M: u32, N: u32, K: u32, add: u32, sai: u32, sat: u32, sbt: u32, sbj: u32 };
@group(0) @binding(0) var<storage, read> A: array<f32>;
@group(0) @binding(1) var<storage, read> B: array<f32>;
@group(0) @binding(2) var<storage, read_write> C: array<f32>;
@group(0) @binding(3) var<uniform> p: P;

// 64×64 outputs per workgroup, 4×4 per thread, 16 steps of the inner dimension per tile
var<workgroup> As: array<f32, 1024>;
var<workgroup> Bs: array<f32, 1024>;
@compute @workgroup_size(16, 16)
fn tiled(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_id) l: vec3u) {
  let i0 = wg.y * 64u; let j0 = wg.x * 64u; let tid = l.y * 16u + l.x;
  var c0 = vec4f(0.0); var c1 = vec4f(0.0); var c2 = vec4f(0.0); var c3 = vec4f(0.0);
  for (var k0 = 0u; k0 < p.K; k0 += 16u) {
    for (var q = 0u; q < 4u; q++) {
      let e = tid + q * 256u;
      // read along whichever index is contiguous in memory
      var t = e % 16u; var ii = e / 16u; if (p.sat != 1u) { ii = e % 64u; t = e / 64u; }
      var v = 0.0; if (i0 + ii < p.M && k0 + t < p.K) { v = A[(i0 + ii) * p.sai + (k0 + t) * p.sat]; }
      As[t * 64u + ii] = v;
      var tb = e % 16u; var jj = e / 16u; if (p.sbt != 1u) { jj = e % 64u; tb = e / 64u; }
      var w = 0.0; if (j0 + jj < p.N && k0 + tb < p.K) { w = B[(k0 + tb) * p.sbt + (j0 + jj) * p.sbj]; }
      Bs[tb * 64u + jj] = w;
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
      let o = i * p.N + j; var prev = 0.0; if (p.add == 1u) { prev = C[o]; }
      C[o] = prev + rows[r][c];
    }
  }
}

// few rows (writing one token): 64 threads share each output and add up their parts
var<workgroup> red: array<f32, 256>;
@compute @workgroup_size(64, 4)
fn gemv(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_id) l: vec3u) {
  let j = wg.x * 4u + l.y; let i = wg.y; var s = 0.0;
  if (j < p.N) { for (var t = l.x; t < p.K; t += 64u) { s += A[i * p.sai + t * p.sat] * B[t * p.sbt + j * p.sbj]; } }
  red[l.y * 64u + l.x] = s;
  workgroupBarrier();
  for (var w = 32u; w > 0u; w >>= 1u) { if (l.x < w) { red[l.y * 64u + l.x] += red[l.y * 64u + l.x + w]; } workgroupBarrier(); }
  if (l.x == 0u && j < p.N) { let o = i * p.N + j; var prev = 0.0; if (p.add == 1u) { prev = C[o]; } C[o] = prev + red[l.y * 64u]; }
}
`;

const SLOT = 256, SLOTS = 4096;

export class GpuMatmul {
  static async create(opts) { const g = await openGpu(opts); return g ? new GpuMatmul(g) : null; }
  constructor({ device, info }) {
    const d = this.d = device; this.info = info; const B = globalThis.GPUBufferUsage;
    const module = d.createShaderModule({ code: WGSL });
    const layout = d.createBindGroupLayout({ entries: [
      { binding: 0, visibility: 4, buffer: { type: 'read-only-storage' } }, { binding: 1, visibility: 4, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: 4, buffer: { type: 'storage' } }, { binding: 3, visibility: 4, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 32 } }] });
    const pl = d.createPipelineLayout({ bindGroupLayouts: [layout] }); this.layout = layout;
    this.tiledP = d.createComputePipeline({ layout: pl, compute: { module, entryPoint: 'tiled' } });
    this.gemvP = d.createComputePipeline({ layout: pl, compute: { module, entryPoint: 'gemv' } });
    this.uni = d.createBuffer({ size: SLOT * SLOTS, usage: B.UNIFORM | B.COPY_DST }); this.slot = 0; this.enc = null; this.pass = null;
  }
  // ---- buffers ----
  buffer(n) { const B = globalThis.GPUBufferUsage; return this.d.createBuffer({ size: Math.max(16, Math.ceil(n * 4 / 16) * 16), usage: B.STORAGE | B.COPY_SRC | B.COPY_DST }); }
  upload(a) { const b = this.buffer(a.length); this.d.queue.writeBuffer(b, 0, a.buffer, a.byteOffset, a.byteLength); return b; }
  write(b, a, at = 0) { this.d.queue.writeBuffer(b, at * 4, a.buffer, a.byteOffset, a.byteLength); }
  async read(b, n, at = 0) {
    this.end(); const B = globalThis.GPUBufferUsage, s = this.d.createBuffer({ size: Math.ceil(n * 4 / 4) * 4, usage: B.MAP_READ | B.COPY_DST });
    const e = this.d.createCommandEncoder(); e.copyBufferToBuffer(b, at * 4, s, 0, n * 4); this.d.queue.submit([e.finish()]);
    await s.mapAsync(1); const out = new Float32Array(s.getMappedRange().slice(0)); s.unmap(); s.destroy(); return out;
  }
  // ---- products ----
  mm(x, n, k, W, m, y, add = false) { this.run(n <= 8, x, W, y, n, m, k, add, k, 1, 1, k); }
  mmBack(dy, n, m, W, k, dx) { this.run(false, dy, W, dx, n, k, m, true, m, 1, k, 1); }
  mmGrad(dy, n, m, x, k, dW) { this.run(false, dy, x, dW, m, k, n, true, 1, m, k, 1); }
  run(gemv, A, B, C, M, N, K, add, sai, sat, sbt, sbj) {
    if (this.slot >= SLOTS) this.end();
    const at = this.slot++ * SLOT; this.d.queue.writeBuffer(this.uni, at, new Uint32Array([M, N, K, add ? 1 : 0, sai, sat, sbt, sbj]));
    if (!this.pass) { this.enc = this.d.createCommandEncoder(); this.pass = this.enc.beginComputePass(); }
    const bg = this.d.createBindGroup({ layout: this.layout, entries: [{ binding: 0, resource: { buffer: A } }, { binding: 1, resource: { buffer: B } }, { binding: 2, resource: { buffer: C } }, { binding: 3, resource: { buffer: this.uni, size: 32 } }] });
    this.pass.setPipeline(gemv ? this.gemvP : this.tiledP); this.pass.setBindGroup(0, bg, [at]);
    if (gemv) this.pass.dispatchWorkgroups(Math.ceil(N / 4), M); else this.pass.dispatchWorkgroups(Math.ceil(N / 64), Math.ceil(M / 64));
  }
  end() { if (!this.pass) return; this.pass.end(); this.d.queue.submit([this.enc.finish()]); this.pass = this.enc = null; this.slot = 0; }
  async sync() { this.end(); await this.d.queue.onSubmittedWorkDone(); }
}
