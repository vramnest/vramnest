// Writing: logits to probabilities to tokens, with a KV cache.
import { mulberry } from './train.js';
export function pick(logits, { temperature = 0.8, topK = 40, topP = 0.95, repetition = 1.1, seen = [], rand = Math.random } = {}) {
  const l = Float32Array.from(logits);
  if (repetition !== 1) for (const id of new Set(seen)) l[id] = l[id] > 0 ? l[id] / repetition : l[id] * repetition;
  if (!temperature) { let b = 0; for (let i = 1; i < l.length; i++) if (l[i] > l[b]) b = i; return b; }
  let idx = [...l.keys()].sort((a, b) => l[b] - l[a]); if (topK > 0) idx = idx.slice(0, topK);
  const mx = l[idx[0]]; let p = idx.map(i => Math.exp((l[i] - mx) / temperature)); const z = p.reduce((a, b) => a + b, 0); p = p.map(x => x / z);
  if (topP < 1) { let c = 0, k = 0; while (k < p.length && c < topP) c += p[k++]; idx = idx.slice(0, k); p = p.slice(0, k); const z2 = p.reduce((a, b) => a + b, 0); p = p.map(x => x / z2); }
  let r = rand(); for (let i = 0; i < p.length; i++) { r -= p[i]; if (r <= 0) return idx[i]; } return idx[p.length - 1];
}
// ids in, new ids out; onToken(id) may return false to stop
export function generate(model, ids, { max = 100, stop = [], seed, onToken, ...opt } = {}) {
  const cache = model.newCache(), out = [], rand = seed != null ? mulberry(seed) : Math.random; const lim = model.c.maxPos || 1e9;
  let logits = model.step(ids, cache);
  for (let i = 0; i < max && cache.n < lim; i++) {
    const id = pick(logits, { ...opt, seen: [...ids, ...out], rand });
    if (stop.includes(id)) break; out.push(id); if (onToken && onToken(id) === false) break;
    logits = model.step([id], cache);
  }
  return out;
}
