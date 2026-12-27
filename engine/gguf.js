// GGUF files for llama.cpp, Ollama and LM Studio: F32, F16, Q8_0 or Q4_0, with the tokenizer inside.
import { f32ToF16 } from './safetensors.js';
const T = { F32: 0, F16: 1, Q4_0: 2, Q8_0: 8 }, V = { u32: 4, i32: 5, f32: 6, bool: 7, str: 8, arr: 9, u64: 10 };
const fr = Math.fround;
// gguf-py's reference quantizers, step for step in float32
export function q8_0(x) {
  const nb = x.length / 32, out = new Uint8Array(nb * 34), dv = new DataView(out.buffer);
  for (let b = 0; b < nb; b++) { let amax = 0; for (let i = 0; i < 32; i++) amax = Math.max(amax, Math.abs(x[b * 32 + i]));
    const d = fr(amax / 127), id = d === 0 ? 0 : fr(1 / d); dv.setUint16(b * 34, f32ToF16(d), true);
    for (let i = 0; i < 32; i++) { const v = fr(x[b * 32 + i] * id), a = Math.abs(v), f = Math.floor(a), q = Math.sign(v) * (f + Math.floor(fr(2 * fr(a - f)))); dv.setInt8(b * 34 + 2 + i, q); } }
  return out;
}
export function q4_0(x) {
  const nb = x.length / 32, out = new Uint8Array(nb * 18), dv = new DataView(out.buffer);
  for (let b = 0; b < nb; b++) { let mi = 0; for (let i = 1; i < 32; i++) if (Math.abs(x[b * 32 + i]) > Math.abs(x[b * 32 + mi])) mi = i;
    const d = fr(x[b * 32 + mi] / -8), id = d === 0 ? 0 : fr(1 / d), q = new Uint8Array(32);
    for (let i = 0; i < 32; i++) q[i] = Math.min(15, Math.max(0, Math.trunc(fr(fr(x[b * 32 + i] * id) + 8.5))));
    dv.setUint16(b * 18, f32ToF16(d), true); for (let i = 0; i < 16; i++) out[b * 18 + 2 + i] = q[i] | (q[i + 16] << 4); }
  return out;
}
const preOf = tj => { const s = JSON.stringify(tj.pre_tokenizer || {});
  if (s.includes('\\\\p{N}{1,3}')) return 'llama-bpe';
  if (s.includes("(?i:'s|'t|'re|'ve|'m|'ll|'d)|[^\\\\r\\\\n\\\\p{L}\\\\p{N}]?\\\\p{L}+|\\\\p{N}|")) return 'qwen2';
  if (s.includes('"Digits"') && s.includes('individual_digits":true')) return 'smollm';
  return 'gpt-2'; };
// model: a Model (adapter merged first); tok: Tokenizer; tj: tokenizer.json; info: {name, template, bos, eos}
export function writeGguf(model, tok, tj, { type = 'F16', name = 'vramnest', template, bos, eos, pad, unk, clean = false } = {}) {
  if (model.lora) throw new Error('merge the adapter before export');
  const c = model.c, arch = c.arch === 'mistral' ? 'llama' : c.arch, kv = [], tensors = [];
  const put = (k, t, v, et) => kv.push([k, t, v, et]);
  put('general.architecture', 'str', arch); put('general.name', 'str', name);
  put('general.file_type', 'u32', { F32: 0, F16: 1, Q4_0: 2, Q8_0: 7 }[type]); put('general.quantization_version', 'u32', 2);
  put(`${arch}.context_length`, 'u32', c.maxPos || 2048); put(`${arch}.embedding_length`, 'u32', c.h); put(`${arch}.block_count`, 'u32', c.L);
  put(`${arch}.feed_forward_length`, 'u32', c.inter); put(`${arch}.attention.head_count`, 'u32', c.H); put(`${arch}.attention.head_count_kv`, 'u32', c.KV);
  put(`${arch}.rope.freq_base`, 'f32', c.theta); put(`${arch}.attention.layer_norm_rms_epsilon`, 'f32', c.eps); if (arch === 'llama') put(`${arch}.vocab_size`, 'u32', c.V); // llama.cpp's converter writes it for llama only
  // as the converter: Transformers' Llama, Mistral and Qwen3 configs always carry head_dim, Qwen2's only when the file names it
  if (model.raw?.head_dim != null || c.arch !== 'qwen2') { put(`${arch}.attention.key_length`, 'u32', c.hd); put(`${arch}.attention.value_length`, 'u32', c.hd); }
  if (arch === 'llama') put(`${arch}.rope.dimension_count`, 'u32', c.hd);
  if (c.rope === 'linear') { put(`${arch}.rope.scaling.type`, 'str', 'linear'); put(`${arch}.rope.scaling.factor`, 'f32', c.ropeScaling.factor); }
  // tokenizer
  const types = []; for (let i = 0; i < c.V; i++) { const a = tok.added.find(x => x.id === i); types.push(a ? (a.special ? 3 : 4) : 1); }
  const toks = []; for (let i = 0; i < c.V; i++) toks.push(tok.inv[i] ?? `[PAD${i}]`);
  put('tokenizer.ggml.model', 'str', 'gpt2'); put('tokenizer.ggml.pre', 'str', preOf(tj));
  put('tokenizer.ggml.tokens', 'arr', toks, 'str'); put('tokenizer.ggml.token_type', 'arr', types, 'i32');
  put('tokenizer.ggml.merges', 'arr', tj.model.merges.map(m => Array.isArray(m) ? m.join(' ') : m), 'str');
  if (bos != null) put('tokenizer.ggml.bos_token_id', 'u32', bos); if (eos != null) put('tokenizer.ggml.eos_token_id', 'u32', eos);
  if (unk != null) put('tokenizer.ggml.unknown_token_id', 'u32', unk); if (pad != null) put('tokenizer.ggml.padding_token_id', 'u32', pad);
  put('tokenizer.ggml.add_bos_token', 'bool', tok.bos != null); put('tokenizer.ggml.add_space_prefix', 'bool', false); put('tokenizer.ggml.clean_spaces', 'bool', !!clean); if (template) put('tokenizer.chat_template', 'str', template);
  // tensors, in llama.cpp's names; llama's q and k rows are reordered for its rotary layout
  const perm = (w, heads, rows, cols) => { const o = new Float32Array(w.length), hd = rows / heads, half = hd / 2;
    for (let h = 0; h < heads; h++) for (let s = 0; s < 2; s++) for (let i = 0; i < half; i++) o.set(w.subarray((h * hd + s * half + i) * cols, (h * hd + s * half + i + 1) * cols), (h * hd + i * 2 + s) * cols); return o; };
  const add = (n, data, shape) => tensors.push({ n, data, shape });
  const W = k => model.w[k], S = k => model.shapes[k];
  add('token_embd.weight', W('model.embed_tokens.weight'), S('model.embed_tokens.weight'));
  for (let l = 0; l < c.L; l++) { const p = `model.layers.${l}.`, b = `blk.${l}.`;
    add(b + 'attn_norm.weight', W(p + 'input_layernorm.weight'), [c.h]); add(b + 'ffn_norm.weight', W(p + 'post_attention_layernorm.weight'), [c.h]);
    for (const [hf, g, heads] of [['q_proj', 'attn_q', c.H], ['k_proj', 'attn_k', c.KV], ['v_proj', 'attn_v', 0]]) {
      const s = S(p + `self_attn.${hf}.weight`); let w = W(p + `self_attn.${hf}.weight`), bias = W(p + `self_attn.${hf}.bias`);
      if (arch === 'llama' && heads) { w = perm(w, heads, s[0], s[1]); if (bias) bias = perm(bias, heads, s[0], 1); }
      add(b + g + '.weight', w, s); if (bias) add(b + g + '.bias', bias, [s[0]]); }
    if (c.qkNorm) { add(b + 'attn_q_norm.weight', W(p + 'self_attn.q_norm.weight'), [c.hd]); add(b + 'attn_k_norm.weight', W(p + 'self_attn.k_norm.weight'), [c.hd]); }
    add(b + 'attn_output.weight', W(p + 'self_attn.o_proj.weight'), S(p + 'self_attn.o_proj.weight'));
    if (W(p + 'self_attn.o_proj.bias')) add(b + 'attn_output.bias', W(p + 'self_attn.o_proj.bias'), [c.h]);
    for (const [hf, g] of [['gate_proj', 'ffn_gate'], ['up_proj', 'ffn_up'], ['down_proj', 'ffn_down']]) add(b + g + '.weight', W(p + `mlp.${hf}.weight`), S(p + `mlp.${hf}.weight`)); }
  add('output_norm.weight', W('model.norm.weight'), [c.h]); if (!c.tied) add('output.weight', W('lm_head.weight'), S('lm_head.weight'));
  if (c.rope === 'llama3') { const r = c.ropeScaling, f = new Float32Array(c.hd / 2), lw = r.original_max_position_embeddings / r.low_freq_factor, hw = r.original_max_position_embeddings / r.high_freq_factor;
    // step by step in 32-bit floats, as llama.cpp's converter does it with torch.float32 tensors
    const F = Math.fround, o = r.original_max_position_embeddings, lf = r.low_freq_factor, hf = r.high_freq_factor;
    for (let i = 0; i < f.length; i++) { const freq = F(1 / F(c.theta ** F(F(2 * i) / c.hd))), wl = F(2 * Math.PI / freq);
      if (wl < hw) f[i] = 1; else if (wl > lw) f[i] = r.factor; else { const sm = F(F(F(o / wl) - lf) / (hf - lf)); f[i] = F(1 / F(F(F(1 - sm) / r.factor) + sm)); } }
    add('rope_freqs.weight', f, [f.length]); }
  // encode the data
  for (const t of tensors) { const two = t.shape.length === 2, cols = t.shape.at(-1);
    let tt = !two ? 'F32' : type === 'F32' ? 'F32' : type === 'F16' || cols % 32 ? 'F16' : type;
    if (t.n === 'rope_freqs.weight') tt = 'F32';
    t.type = T[tt]; t.bytes = tt === 'F32' ? new Uint8Array(Float32Array.from(t.data).buffer) : tt === 'F16' ? new Uint8Array(Uint16Array.from(t.data, f32ToF16).buffer) : tt === 'Q8_0' ? q8_0(t.data) : q4_0(t.data); }
  // header
  const te = new TextEncoder(), parts = []; let size = 0; const push = u => { parts.push(u); size += u.length; };
  const u32 = v => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v, true); return b; }, u64 = v => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(v), true); return b; };
  const i32 = v => { const b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, v, true); return b; }, f32 = v => { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, v, true); return b; };
  const str = s => { const e = te.encode(s); push(u64(e.length)); push(e); };
  const val = (t, v) => { if (t === 'str') str(v); else if (t === 'u32') push(u32(v)); else if (t === 'i32') push(i32(v)); else if (t === 'f32') push(f32(v)); else if (t === 'bool') push(new Uint8Array([v ? 1 : 0])); else if (t === 'u64') push(u64(v)); };
  push(te.encode('GGUF')); push(u32(3)); push(u64(tensors.length)); push(u64(kv.length));
  for (const [k, t, v, et] of kv) { str(k); push(u32(V[t])); if (t === 'arr') { push(u32(V[et])); push(u64(v.length)); for (const x of v) val(et, x); } else val(t, v); }
  let off = 0; for (const t of tensors) { str(t.n); push(u32(t.shape.length)); for (const d of t.shape.slice().reverse()) push(u64(d)); push(u32(t.type)); push(u64(off)); t.off = off; off += t.bytes.length; off = Math.ceil(off / 32) * 32; }
  const head = Math.ceil(size / 32) * 32, out = new Uint8Array(head + off); let p = 0; for (const u of parts) { out.set(u, p); p += u.length; }
  for (const t of tensors) out.set(t.bytes, head + t.off);
  return out;
}
export function modelfile(file, { template } = {}) { return `# Ollama: ollama create my-model -f Modelfile\nFROM ./${file}\n`; }
