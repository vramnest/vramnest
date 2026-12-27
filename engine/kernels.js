// The three matrix products a transformer needs, on plain Float32Arrays, row-major.
// y[n,m] (+)= x[n,k] · W[m,k]^T
export function mm(x, n, k, W, m, y, add = false) {
  for (let i = 0; i < n; i++) {
    const xo = i * k, yo = i * m; let j = 0;
    for (; j + 3 < m; j += 4) {
      const w0 = j * k, w1 = w0 + k, w2 = w1 + k, w3 = w2 + k; let a0 = 0, a1 = 0, a2 = 0, a3 = 0;
      for (let t = 0; t < k; t++) { const v = x[xo + t]; a0 += v * W[w0 + t]; a1 += v * W[w1 + t]; a2 += v * W[w2 + t]; a3 += v * W[w3 + t]; }
      if (add) { y[yo + j] += a0; y[yo + j + 1] += a1; y[yo + j + 2] += a2; y[yo + j + 3] += a3; } else { y[yo + j] = a0; y[yo + j + 1] = a1; y[yo + j + 2] = a2; y[yo + j + 3] = a3; }
    }
    for (; j < m; j++) { const w0 = j * k; let a = 0; for (let t = 0; t < k; t++) a += x[xo + t] * W[w0 + t]; y[yo + j] = add ? y[yo + j] + a : a; }
  }
}
// dx[n,k] += dy[n,m] · W[m,k]
export function mmBack(dy, n, m, W, k, dx) {
  for (let i = 0; i < n; i++) { const xo = i * k, yo = i * m; for (let j = 0; j < m; j++) { const a = dy[yo + j]; if (a === 0) continue; const w0 = j * k; for (let t = 0; t < k; t++) dx[xo + t] += a * W[w0 + t]; } }
}
// dW[m,k] += dy[n,m]^T · x[n,k]
export function mmGrad(dy, n, m, x, k, dW) {
  for (let j = 0; j < m; j++) { const w0 = j * k; for (let i = 0; i < n; i++) { const a = dy[i * m + j]; if (a === 0) continue; const xo = i * k; for (let t = 0; t < k; t++) dW[w0 + t] += a * x[xo + t]; } }
}
