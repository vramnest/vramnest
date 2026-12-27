// Writes every export format from the reference cases; export_check.py loads them with the reference libraries.
import fs from 'fs'; import { parse } from '../engine/safetensors.js'; import { Model } from '../engine/model.js'; import { Tokenizer } from '../engine/tokenizer.js';
import { peftAdapter, hfModel } from '../engine/export.js'; import { writeGguf, q8_0, q4_0 } from '../engine/gguf.js'; import { gauss } from '../engine/model.js';
const R = new URL('./ref/', import.meta.url), O = new URL('./exp/', import.meta.url); fs.rmSync(O, { recursive: true, force: true }); fs.mkdirSync(O);
// a stand-in byte-level tokenizer with 97 tokens, so the small models can be written as GGUF
const vocab = {}; for (let i = 0; i < 97; i++) vocab[String.fromCodePoint(0x21 + i + (i > 93 ? 67 : 0))] = i;
const tj = { model: { type: 'BPE', vocab, merges: [] }, added_tokens: [], pre_tokenizer: { type: 'ByteLevel', add_prefix_space: false, use_regex: true } }, tok = new Tokenizer(tj);
for (const name of fs.readdirSync(R)) {
  const d = new URL(name + '/', R), o = new URL(name + '/', O); fs.mkdirSync(o);
  const load = () => new Model(JSON.parse(fs.readFileSync(new URL('config.json', d))), parse(fs.readFileSync(new URL('model.safetensors', d))));
  const m = load(); m.loadLora(JSON.parse(fs.readFileSync(new URL('adapter/adapter_config.json', d))), parse(fs.readFileSync(new URL('adapter/adapter_model.safetensors', d))));
  // the adapter written back out by Vramnest
  fs.mkdirSync(new URL('peft/', o)); for (const [f, b] of Object.entries(peftAdapter(m))) fs.writeFileSync(new URL('peft/' + f, o), b);
  m.merge(); fs.mkdirSync(new URL('merged/', o)); for (const [f, b] of Object.entries(hfModel(m))) fs.writeFileSync(new URL('merged/' + f, o), b);
  for (const t of ['F32', 'F16', 'Q8_0', 'Q4_0']) fs.writeFileSync(new URL(`model-${t}.gguf`, o), writeGguf(m, tok, tj, { type: t, name, bos: 1, eos: 2 }));
}
// raw quantizer output on awkward data, for a byte-for-byte comparison with gguf-py
const g = gauss(5), x = new Float32Array(32 * 64); for (let i = 0; i < x.length; i++) x[i] = g() * (i % 97 === 0 ? 40 : 1) * (i < 64 ? 0 : 1);
x[200] = 0.5; x[201] = -0.5; fs.writeFileSync(new URL('quant_in.f32', O), new Uint8Array(x.buffer)); fs.writeFileSync(new URL('q8_0.bin', O), q8_0(x)); fs.writeFileSync(new URL('q4_0.bin', O), q4_0(x));
console.log('written', fs.readdirSync(O).length, 'items');
