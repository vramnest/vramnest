// The model's own chat template, rendered with the same Jinja rules Transformers uses.
import { Template } from './lib/jinja.js';
const cache = new Map();
export function render(template, messages, opts = {}) {
  let t = cache.get(template); if (!t) { t = new Template(template); cache.set(template, t); }
  // the library already provides strftime_now and raise_exception, as Transformers does
  const ctx = { messages, add_generation_prompt: !!opts.add_generation_prompt, bos_token: opts.bos_token ?? '', eos_token: opts.eos_token ?? '', pad_token: opts.pad_token ?? '', unk_token: opts.unk_token ?? '' };
  if (opts.tools) ctx.tools = opts.tools; if (opts.enable_thinking !== undefined) ctx.enable_thinking = opts.enable_thinking;
  // other template variables pass through, as extra keyword arguments do in apply_chat_template (date_string, documents...)
  for (const [k, v] of Object.entries(opts)) if (!(k in ctx) && k !== 'tools' && v !== undefined) ctx[k] = v;
  return t.render(ctx);
}
// tokenizer_config.json: template text and the special tokens it refers to
export function chatInfo(tc, chatJinja) {
  if (!tc && !chatJinja) return { template: null, special: {} };
  const s = x => typeof x === 'string' ? x : x?.content;
  let tpl = chatJinja || tc?.chat_template; if (Array.isArray(tpl)) tpl = (tpl.find(t => t.name === 'default') || tpl[0]).template;
  return { template: tpl || null, special: { bos_token: s(tc?.bos_token) || '', eos_token: s(tc?.eos_token) || '', pad_token: s(tc?.pad_token) || '', unk_token: s(tc?.unk_token) || '' } };
}
