// Leaving as a file: a PEFT adapter, or a whole Hugging Face model with the adapter merged in.
import { write } from './safetensors.js';
export function peftAdapter(model, { base = '' } = {}) {
  const L = model.lora; if (!L) throw new Error('there is no adapter to export'); const t = {};
  for (const [n, m] of Object.entries(L.m)) { t[`base_model.model.${n}.lora_A.weight`] = { shape: [L.r, m.inn], data: m.A }; t[`base_model.model.${n}.lora_B.weight`] = { shape: [m.out, L.r], data: m.B }; }
  const config = { peft_type: 'LORA', task_type: 'CAUSAL_LM', base_model_name_or_path: base, r: L.r, lora_alpha: L.alpha, lora_dropout: 0, target_modules: L.targets, bias: 'none', fan_in_fan_out: false, inference_mode: true, init_lora_weights: true, use_rslora: false, use_dora: false, modules_to_save: null, layers_to_transform: null, layers_pattern: null, rank_pattern: {}, alpha_pattern: {}, revision: null };
  return { 'adapter_model.safetensors': write(t, { meta: { format: 'pt' } }), 'adapter_config.json': JSON.stringify(config, null, 2) };
}
export function hfModel(model, { dtype = 'F32' } = {}) {
  if (model.lora) throw new Error('merge the adapter before export'); const t = {};
  for (const [k, d] of Object.entries(model.w)) t[k] = { shape: model.shapes[k], data: d };
  const cfg = { ...model.raw, torch_dtype: dtype === 'F16' ? 'float16' : 'float32' };
  return { 'model.safetensors': write(t, { dtype, meta: { format: 'pt' } }), 'config.json': JSON.stringify(cfg, null, 2) };
}
