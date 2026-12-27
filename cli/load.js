// Finds a model on disk (or downloads it from Hugging Face) and loads it.
import { fileURLToPath } from 'url';
import fs from 'fs'; import path from 'path'; import os from 'os';
import { parse } from '../engine/safetensors.js'; import { fromFiles } from '../engine/bundle.js';
export const HOME = process.env.VRAMNEST_HOME || path.join(os.homedir(), '.vramnest');
const BUILTIN = { nest: new URL('../site/models/nest/', import.meta.url) };
export function where(name) {
  if (BUILTIN[name]) return fileURLToPath(BUILTIN[name]);
  if (fs.existsSync(path.join(name, 'config.json'))) return name;
  if (/^[\w.-]+\/[\w.-]+$/.test(name)) return path.join(HOME, 'models', name.replace('/', '__'));
  throw new Error(`no model at ${name}: give a folder with config.json, a Hugging Face name like Qwen/Qwen2.5-0.5B, or "nest"`);
}
export async function pull(repo, { log = console.error } = {}) {
  const dir = where(repo); if (fs.existsSync(path.join(dir, '.complete'))) return dir;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return dir; fs.mkdirSync(dir, { recursive: true });
  const h = process.env.HF_TOKEN ? { Authorization: `Bearer ${process.env.HF_TOKEN}` } : {};
  const get = async (f, need = true) => { const r = await fetch(`https://huggingface.co/${repo}/resolve/main/${f}`, { headers: h });
    if (!r.ok) { if (need) throw new Error(`${repo}/${f}: HTTP ${r.status}${r.status === 401 || r.status === 403 ? ' (gated model: set HF_TOKEN)' : ''}`); return null; }
    const total = +r.headers.get('content-length') || 0, out = fs.createWriteStream(path.join(dir, f + '.part')); let got = 0, last = 0;
    for await (const chunk of r.body) { out.write(chunk); got += chunk.length; if (total > 5e6 && Date.now() - last > 1000) { last = Date.now(); log(`  ${f} ${(got / 1e6).toFixed(0)} of ${(total / 1e6).toFixed(0)} MB`); } }
    await new Promise(r => out.end(r)); fs.renameSync(path.join(dir, f + '.part'), path.join(dir, f)); return true; };
  log(`downloading ${repo}`); await get('config.json'); await get('tokenizer.json'); await get('tokenizer_config.json', false); await get('chat_template.jinja', false);
  if (await get('model.safetensors.index.json', false)) { const idx = JSON.parse(fs.readFileSync(path.join(dir, 'model.safetensors.index.json'))); for (const f of new Set(Object.values(idx.weight_map))) await get(f); }
  else await get('model.safetensors');
  fs.writeFileSync(path.join(dir, '.complete'), new Date().toISOString()); return dir;
}
const read = (d, f) => { const p = path.join(d, f); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null; };
export async function load(name, { adapter } = {}) {
  const dir = /^[\w.-]+\/[\w.-]+$/.test(name) && !fs.existsSync(path.join(name, 'config.json')) ? await pull(name) : where(name);
  const idx = read(dir, 'model.safetensors.index.json'), shards = idx ? [...new Set(Object.values(JSON.parse(idx).weight_map))] : ['model.safetensors'];
  const m = fromFiles({ config: read(dir, 'config.json'), tokenizer: read(dir, 'tokenizer.json'), tokenizerConfig: read(dir, 'tokenizer_config.json'), chatTemplate: read(dir, 'chat_template.jinja') }, shards.map(f => fs.readFileSync(path.join(dir, f))), { name });
  if (adapter) { const ac = JSON.parse(read(adapter, 'adapter_config.json')); m.model.loadLora(ac, parse(fs.readFileSync(path.join(adapter, 'adapter_model.safetensors')))); }
  return { dir, ...m };
}
