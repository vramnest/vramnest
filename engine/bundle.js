// A loaded model from its files, the same way in Node and in the browser.
import { parse } from './safetensors.js'; import { Model } from './model.js'; import { Tokenizer } from './tokenizer.js'; import { chatInfo } from './chat.js';
// files: { config, tokenizer, tokenizerConfig?, chatTemplate? } as text, weights: one ArrayBuffer per safetensors file
export function fromFiles(files, weights, { name = 'model' } = {}) {
  const config = JSON.parse(files.config), tj = JSON.parse(files.tokenizer), tc = files.tokenizerConfig ? JSON.parse(files.tokenizerConfig) : null;
  let w = {}; for (const b of weights) Object.assign(w, parse(b));
  const model = new Model(config, w); w = null; const tok = new Tokenizer(tj), chat = chatInfo(tc, files.chatTemplate || null);
  const eos = [config.eos_token_id].flat().filter(x => x != null); const te = chat.special.eos_token && tok.id(chat.special.eos_token); if (te != null && !eos.includes(te)) eos.push(te);
  return { name, config, tj, tc, model, tok, chat, eos, bos: config.bos_token_id ?? null };
}
// pad and unknown tokens, and the space clean-up flag, the way llama.cpp's converter reads them
export function ggufTokens(m) { const id = t => t == null ? null : m.tok.id(typeof t === 'string' ? t : t.content) ?? null;
  return { pad: m.config.pad_token_id ?? id(m.tc?.pad_token), unk: id(m.tc?.unk_token), clean: !!m.tc?.clean_up_tokenization_spaces }; }
