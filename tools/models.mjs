// Collects the configs the planner uses into site/data/models.json, and checks the parameter count we compute.
import fs from 'fs'; import path from 'path'; import { readConfig, count } from '../engine/config.js';
const dir = process.argv[2], list = [
  ['HuggingFaceTB/SmolLM2-135M-Instruct', 'tests/models/SmolLM2-135M-Instruct'], ['HuggingFaceTB/SmolLM2-360M-Instruct'], ['Qwen/Qwen2.5-0.5B-Instruct', 'tests/models/Qwen2.5-0.5B-Instruct'], ['Qwen/Qwen3-0.6B', 'tests/models/Qwen3-0.6B'],
  ['meta-llama/Llama-3.2-1B-Instruct', 'tests/models/Llama-3.2-1B-Instruct'], ['Qwen/Qwen2.5-1.5B-Instruct'], ['HuggingFaceTB/SmolLM2-1.7B-Instruct'], ['Qwen/Qwen3-1.7B'], ['meta-llama/Llama-3.2-3B-Instruct', 'unsloth/Llama-3.2-3B-Instruct'], ['Qwen/Qwen2.5-3B-Instruct'],
  ['Qwen/Qwen3-4B'], ['mistralai/Mistral-7B-Instruct-v0.3'], ['Qwen/Qwen2.5-7B-Instruct'], ['meta-llama/Llama-3.1-8B-Instruct', 'unsloth/Llama-3.1-8B-Instruct'], ['Qwen/Qwen3-8B'], ['mistralai/Mistral-Nemo-Instruct-2407'], ['Qwen/Qwen2.5-14B-Instruct'], ['Qwen/Qwen3-14B'], ['Qwen/Qwen3-32B']];
const keep = ['model_type', 'vocab_size', 'hidden_size', 'intermediate_size', 'num_hidden_layers', 'num_attention_heads', 'num_key_value_heads', 'head_dim', 'tie_word_embeddings', 'max_position_embeddings', 'rms_norm_eps', 'rope_theta', 'rope_scaling', 'rope_parameters', 'attention_bias'];
const out = list.map(([name, from]) => {
  const f = from?.startsWith('tests/') ? path.join(from, 'config.json') : path.join(dir, (from || name).replace('/', '_') + '.json');
  const raw = JSON.parse(fs.readFileSync(f)), c = {}; for (const k of keep) if (raw[k] !== undefined) c[k] = raw[k];
  if (!c.num_key_value_heads) c.num_key_value_heads = c.num_attention_heads; const params = count(readConfig(c));
  return { name, params, config: c };
});
fs.writeFileSync('site/data/models.json', JSON.stringify(out));
for (const m of out) console.log(m.name.padEnd(40), (m.params / 1e9).toFixed(3) + 'B');
