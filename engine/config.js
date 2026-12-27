// Reads a Hugging Face config.json for the Llama family: llama, mistral, qwen2, qwen3.
export function readConfig(c) {
  const arch = c.model_type; if (!['llama', 'mistral', 'qwen2', 'qwen3'].includes(arch)) throw new Error(`model type ${arch} is not supported yet (llama, mistral, qwen2, qwen3 are)`);
  const rp = c.rope_parameters || {}, rs = c.rope_scaling || rp;
  const H = c.num_attention_heads, h = c.hidden_size;
  const r = {
    arch, V: c.vocab_size, h, inter: c.intermediate_size, L: c.num_hidden_layers, H, KV: c.num_key_value_heads ?? H,
    hd: c.head_dim ?? h / H, eps: c.rms_norm_eps ?? 1e-6, theta: rp.rope_theta ?? c.rope_theta ?? 10000,
    rope: rs && (rs.rope_type || rs.type) || 'default', ropeScaling: rs, tied: c.tie_word_embeddings ?? (arch !== 'mistral' && arch !== 'llama' ? true : false),
    qkvBias: arch === 'qwen2' ? true : !!c.attention_bias, oBias: arch !== 'qwen2' && !!c.attention_bias, qkNorm: arch === 'qwen3', maxPos: c.max_position_embeddings, bos: c.bos_token_id, eos: c.eos_token_id, act: c.hidden_act || 'silu',
  };
  if (c.tie_word_embeddings === undefined && (arch === 'llama' || arch === 'mistral')) r.tied = false;
  if (r.act !== 'silu') throw new Error(`activation ${r.act} is not supported`);
  if (c.mlp_bias) throw new Error('mlp_bias is not supported');
  if (!['default', 'linear', 'llama3'].includes(r.rope)) throw new Error(`rope type ${r.rope} is not supported`);
  return r;
}
export function invFreq(c) {
  const f = new Float64Array(c.hd / 2);
  for (let i = 0; i < f.length; i++) f[i] = Math.fround(1 / Math.fround(c.theta ** Math.fround(2 * i / c.hd)));
  const s = c.ropeScaling;
  if (c.rope === 'linear') for (let i = 0; i < f.length; i++) f[i] = Math.fround(f[i] / s.factor);
  if (c.rope === 'llama3') {
    const { factor, low_freq_factor: lo, high_freq_factor: hi, original_max_position_embeddings: old } = s, lw = old / lo, hw = old / hi;
    for (let i = 0; i < f.length; i++) {
      const wl = 2 * Math.PI / f[i]; let v = wl > lw ? f[i] / factor : f[i];
      if (!(wl < hw) && !(wl > lw)) { const sm = (old / wl - lo) / (hi - lo); v = (1 - sm) * v / factor + sm * v; }
      f[i] = Math.fround(v);
    }
  }
  return f;
}
// weight names and shapes, Hugging Face layout ([out, in])
export function shapes(c) {
  const s = { 'model.embed_tokens.weight': [c.V, c.h], 'model.norm.weight': [c.h] };
  if (!c.tied) s['lm_head.weight'] = [c.V, c.h];
  for (let l = 0; l < c.L; l++) {
    const p = `model.layers.${l}.`;
    Object.assign(s, { [p + 'input_layernorm.weight']: [c.h], [p + 'post_attention_layernorm.weight']: [c.h],
      [p + 'self_attn.q_proj.weight']: [c.H * c.hd, c.h], [p + 'self_attn.k_proj.weight']: [c.KV * c.hd, c.h], [p + 'self_attn.v_proj.weight']: [c.KV * c.hd, c.h], [p + 'self_attn.o_proj.weight']: [c.h, c.H * c.hd],
      [p + 'mlp.gate_proj.weight']: [c.inter, c.h], [p + 'mlp.up_proj.weight']: [c.inter, c.h], [p + 'mlp.down_proj.weight']: [c.h, c.inter] });
    if (c.qkvBias) Object.assign(s, { [p + 'self_attn.q_proj.bias']: [c.H * c.hd], [p + 'self_attn.k_proj.bias']: [c.KV * c.hd], [p + 'self_attn.v_proj.bias']: [c.KV * c.hd] });
    if (c.oBias) s[p + 'self_attn.o_proj.bias'] = [c.h];
    if (c.qkNorm) Object.assign(s, { [p + 'self_attn.q_norm.weight']: [c.hd], [p + 'self_attn.k_norm.weight']: [c.hd] });
  }
  return s;
}
export const count = c => Object.values(shapes(c)).reduce((a, s) => a + s.reduce((x, y) => x * y, 1), 0);
