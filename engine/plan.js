// How much memory a model needs, before you load it. Estimates, from the model's own config.
import { readConfig, count } from './config.js';
export const BYTES = { 32: 4, 16: 2, 8: 34 / 32, 4: 18 / 32 }; // Q8_0 and Q4_0 carry one f16 scale per 32 weights
export function plan(config, { bits = 16, mode = 'run', ctx = 4096, seq = 512, rank = 16, targets = 7 } = {}) {
  if (mode === 'full' && bits < 16) bits = 16; // full training keeps every weight trainable: 16-bit at the least
  const c = readConfig(config), params = count(c), GB = 1024 ** 3;
  const weights = params * BYTES[bits];
  const out = { params, bits, weights: weights / GB };
  if (mode === 'run') out.work = (2 * c.L * c.KV * c.hd * ctx * 2) / GB; // the KV cache in 16-bit for ctx tokens
  else {
    const perLayer = { q_proj: [c.h, c.H * c.hd], k_proj: [c.h, c.KV * c.hd], v_proj: [c.h, c.KV * c.hd], o_proj: [c.H * c.hd, c.h], gate_proj: [c.h, c.inter], up_proj: [c.h, c.inter], down_proj: [c.inter, c.h] };
    const lora = c.L * Object.values(perLayer).slice(0, targets).reduce((s, [i, o]) => s + rank * (i + o), 0);
    const act = c.L * (seq * (8 * c.h + 3 * c.inter + 2 * c.KV * c.hd + 2 * c.H * c.hd) + c.H * seq * seq) * 4;
    out.trainable = mode === 'full' ? params : lora;
    out.optimizer = (mode === 'full' ? params * 12 : lora * 16) / GB; // gradient + two Adam moments in f32 (+ the f32 adapter itself)
    out.work = act / GB + (16 * c.V * 4) / GB;
  }
  out.total = out.weights + out.work + (out.optimizer || 0);
  return out;
}
