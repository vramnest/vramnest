// SIMD matrix kernels for Vramnest (AssemblyScript, compiled to WebAssembly with 128-bit SIMD).
// Pointers are byte offsets into the shared heap; all matrices are row-major f32.
// Rows [i0, i1) of the output are computed, so several threads can share one call.

// y[n,m] (+)= x[n,k] · W[m,k]^T, for rows i0..i1 of x
export function mm(x: usize, k: i32, W: usize, m: i32, y: usize, add: i32, i0: i32, i1: i32): void {
  const k4 = k & ~3, kb = <usize>k << 2;
  let i = i0;
  for (; i + 1 < i1; i += 2) { // two rows of x against four rows of W: eight running sums
    const xa = x + <usize>i * kb, xb = xa + kb, ya = y + <usize>i * (<usize>m << 2), yb = ya + (<usize>m << 2);
    let j = 0;
    for (; j + 3 < m; j += 4) {
      const w0 = W + <usize>j * kb, w1 = w0 + kb, w2 = w1 + kb, w3 = w2 + kb;
      let a0 = f32x4.splat(0), a1 = f32x4.splat(0), a2 = f32x4.splat(0), a3 = f32x4.splat(0);
      let b0 = f32x4.splat(0), b1 = f32x4.splat(0), b2 = f32x4.splat(0), b3 = f32x4.splat(0);
      for (let t = 0; t < k4; t += 4) {
        const o = <usize>t << 2, va = v128.load(xa + o), vb = v128.load(xb + o);
        const q0 = v128.load(w0 + o), q1 = v128.load(w1 + o), q2 = v128.load(w2 + o), q3 = v128.load(w3 + o);
        a0 = f32x4.add(a0, f32x4.mul(va, q0)); a1 = f32x4.add(a1, f32x4.mul(va, q1)); a2 = f32x4.add(a2, f32x4.mul(va, q2)); a3 = f32x4.add(a3, f32x4.mul(va, q3));
        b0 = f32x4.add(b0, f32x4.mul(vb, q0)); b1 = f32x4.add(b1, f32x4.mul(vb, q1)); b2 = f32x4.add(b2, f32x4.mul(vb, q2)); b3 = f32x4.add(b3, f32x4.mul(vb, q3));
      }
      let s0 = hsum(a0), s1 = hsum(a1), s2 = hsum(a2), s3 = hsum(a3), r0 = hsum(b0), r1 = hsum(b1), r2 = hsum(b2), r3 = hsum(b3);
      for (let t = k4; t < k; t++) { const o = <usize>t << 2, va = load<f32>(xa + o), vb = load<f32>(xb + o);
        s0 += va * load<f32>(w0 + o); s1 += va * load<f32>(w1 + o); s2 += va * load<f32>(w2 + o); s3 += va * load<f32>(w3 + o);
        r0 += vb * load<f32>(w0 + o); r1 += vb * load<f32>(w1 + o); r2 += vb * load<f32>(w2 + o); r3 += vb * load<f32>(w3 + o); }
      put4(ya + (<usize>j << 2), s0, s1, s2, s3, add); put4(yb + (<usize>j << 2), r0, r1, r2, r3, add);
    }
    for (; j < m; j++) { const w0 = W + <usize>j * kb; put1(ya + (<usize>j << 2), dot(xa, w0, k), add); put1(yb + (<usize>j << 2), dot(xb, w0, k), add); }
  }
  for (; i < i1; i++) {
    const xa = x + <usize>i * kb, ya = y + <usize>i * (<usize>m << 2);
    let j = 0;
    for (; j + 3 < m; j += 4) {
      const w0 = W + <usize>j * kb, w1 = w0 + kb, w2 = w1 + kb, w3 = w2 + kb;
      let a0 = f32x4.splat(0), a1 = f32x4.splat(0), a2 = f32x4.splat(0), a3 = f32x4.splat(0);
      for (let t = 0; t < k4; t += 4) { const o = <usize>t << 2, va = v128.load(xa + o);
        a0 = f32x4.add(a0, f32x4.mul(va, v128.load(w0 + o))); a1 = f32x4.add(a1, f32x4.mul(va, v128.load(w1 + o)));
        a2 = f32x4.add(a2, f32x4.mul(va, v128.load(w2 + o))); a3 = f32x4.add(a3, f32x4.mul(va, v128.load(w3 + o))); }
      let s0 = hsum(a0), s1 = hsum(a1), s2 = hsum(a2), s3 = hsum(a3);
      for (let t = k4; t < k; t++) { const o = <usize>t << 2, va = load<f32>(xa + o); s0 += va * load<f32>(w0 + o); s1 += va * load<f32>(w1 + o); s2 += va * load<f32>(w2 + o); s3 += va * load<f32>(w3 + o); }
      put4(ya + (<usize>j << 2), s0, s1, s2, s3, add);
    }
    for (; j < m; j++) put1(ya + (<usize>j << 2), dot(xa, W + <usize>j * kb, k), add);
  }
}
// dx[n,k] += dy[n,m] · W[m,k], rows i0..i1
export function mmBack(dy: usize, m: i32, W: usize, k: i32, dx: usize, i0: i32, i1: i32): void {
  const kb = <usize>k << 2, k4 = k & ~3;
  for (let i = i0; i < i1; i++) {
    const g = dy + <usize>i * (<usize>m << 2), d = dx + <usize>i * kb; let j = 0;
    for (; j + 3 < m; j += 4) {
      const a0 = load<f32>(g + (<usize>j << 2)), a1 = load<f32>(g + (<usize>j << 2) + 4), a2 = load<f32>(g + (<usize>j << 2) + 8), a3 = load<f32>(g + (<usize>j << 2) + 12);
      if (a0 == 0 && a1 == 0 && a2 == 0 && a3 == 0) continue;
      const w0 = W + <usize>j * kb, w1 = w0 + kb, w2 = w1 + kb, w3 = w2 + kb, v0 = f32x4.splat(a0), v1 = f32x4.splat(a1), v2 = f32x4.splat(a2), v3 = f32x4.splat(a3);
      for (let t = 0; t < k4; t += 4) { const o = <usize>t << 2;
        let s = f32x4.add(f32x4.mul(v0, v128.load(w0 + o)), f32x4.mul(v1, v128.load(w1 + o)));
        s = f32x4.add(s, f32x4.add(f32x4.mul(v2, v128.load(w2 + o)), f32x4.mul(v3, v128.load(w3 + o))));
        v128.store(d + o, f32x4.add(v128.load(d + o), s)); }
      for (let t = k4; t < k; t++) { const o = <usize>t << 2; store<f32>(d + o, load<f32>(d + o) + a0 * load<f32>(w0 + o) + a1 * load<f32>(w1 + o) + a2 * load<f32>(w2 + o) + a3 * load<f32>(w3 + o)); }
    }
    for (; j < m; j++) { const a = load<f32>(g + (<usize>j << 2)); if (a == 0) continue; axpy(d, W + <usize>j * kb, a, k); }
  }
}
// dW[m,k] += dy[n,m]^T · x[n,k], rows j0..j1 of dW
export function mmGrad(dy: usize, n: i32, m: i32, x: usize, k: i32, dW: usize, j0: i32, j1: i32): void {
  const kb = <usize>k << 2, k4 = k & ~3, mb = <usize>m << 2;
  for (let j = j0; j < j1; j++) {
    const d = dW + <usize>j * kb; let i = 0;
    for (; i + 3 < n; i += 4) {
      const a0 = load<f32>(dy + <usize>i * mb + (<usize>j << 2)), a1 = load<f32>(dy + <usize>(i + 1) * mb + (<usize>j << 2)), a2 = load<f32>(dy + <usize>(i + 2) * mb + (<usize>j << 2)), a3 = load<f32>(dy + <usize>(i + 3) * mb + (<usize>j << 2));
      if (a0 == 0 && a1 == 0 && a2 == 0 && a3 == 0) continue;
      const x0 = x + <usize>i * kb, x1 = x0 + kb, x2 = x1 + kb, x3 = x2 + kb, v0 = f32x4.splat(a0), v1 = f32x4.splat(a1), v2 = f32x4.splat(a2), v3 = f32x4.splat(a3);
      for (let t = 0; t < k4; t += 4) { const o = <usize>t << 2;
        let s = f32x4.add(f32x4.mul(v0, v128.load(x0 + o)), f32x4.mul(v1, v128.load(x1 + o)));
        s = f32x4.add(s, f32x4.add(f32x4.mul(v2, v128.load(x2 + o)), f32x4.mul(v3, v128.load(x3 + o))));
        v128.store(d + o, f32x4.add(v128.load(d + o), s)); }
      for (let t = k4; t < k; t++) { const o = <usize>t << 2; store<f32>(d + o, load<f32>(d + o) + a0 * load<f32>(x0 + o) + a1 * load<f32>(x1 + o) + a2 * load<f32>(x2 + o) + a3 * load<f32>(x3 + o)); }
    }
    for (; i < n; i++) { const a = load<f32>(dy + <usize>i * mb + (<usize>j << 2)); if (a == 0) continue; axpy(d, x + <usize>i * kb, a, k); }
  }
}
@inline function hsum(v: v128): f32 { return f32x4.extract_lane(v, 0) + f32x4.extract_lane(v, 1) + f32x4.extract_lane(v, 2) + f32x4.extract_lane(v, 3); }
@inline function put1(p: usize, v: f32, add: i32): void { store<f32>(p, add ? load<f32>(p) + v : v); }
@inline function put4(p: usize, a: f32, b: f32, c: f32, d: f32, add: i32): void {
  if (add) { store<f32>(p, load<f32>(p) + a); store<f32>(p + 4, load<f32>(p + 4) + b); store<f32>(p + 8, load<f32>(p + 8) + c); store<f32>(p + 12, load<f32>(p + 12) + d); }
  else { store<f32>(p, a); store<f32>(p + 4, b); store<f32>(p + 8, c); store<f32>(p + 12, d); }
}
function dot(a: usize, b: usize, k: i32): f32 { let s = f32x4.splat(0); const k4 = k & ~3; for (let t = 0; t < k4; t += 4) s = f32x4.add(s, f32x4.mul(v128.load(a + (<usize>t << 2)), v128.load(b + (<usize>t << 2)))); let r = hsum(s); for (let t = k4; t < k; t++) r += load<f32>(a + (<usize>t << 2)) * load<f32>(b + (<usize>t << 2)); return r; }
function axpy(d: usize, w: usize, a: f32, k: i32): void { const v = f32x4.splat(a), k4 = k & ~3; for (let t = 0; t < k4; t += 4) { const o = <usize>t << 2; v128.store(d + o, f32x4.add(v128.load(d + o), f32x4.mul(v, v128.load(w + o)))); } for (let t = k4; t < k; t++) { const o = <usize>t << 2; store<f32>(d + o, load<f32>(d + o) + a * load<f32>(w + o)); } }
