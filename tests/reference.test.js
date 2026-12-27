// Runs the engine on the cases reference.py recorded and compares loss, every gradient and generation.
import { fileURLToPath } from 'url';
import fs from 'fs'; import * as heap from '../engine/heap.js';
// VRAMNEST_THREADS=4 runs the same checks on the SIMD WebAssembly kernels with four threads
if (process.env.VRAMNEST_THREADS) console.log('kernels:', JSON.stringify(await heap.init({ threads: +process.env.VRAMNEST_THREADS }))); import { parse } from '../engine/safetensors.js'; import { Model } from '../engine/model.js'; import { generate } from '../engine/generate.js';
const dir = fileURLToPath(new URL('./ref/', import.meta.url)); let worst = 0, checks = 0, fails = 0;
const rel = (a, b) => { let d = 0, m = 0; for (let i = 0; i < b.length; i++) { d = Math.max(d, Math.abs(a[i] - b[i])); m = Math.max(m, Math.abs(b[i])); } return m ? d / m : d; };
const load = d => new Model(JSON.parse(fs.readFileSync(d + '/config.json')), parse(fs.readFileSync(d + '/model.safetensors')));
for (const name of fs.readdirSync(dir)) {
  const d = dir + name, cs = JSON.parse(fs.readFileSync(d + '/case.json')), w = Float32Array.from(cs.w), sum = w.reduce((a, b) => a + b, 0), sw = w.map(x => x / sum);
  // full fine-tune: every weight
  let m = load(d); m.full = true; m.params(); const r = m.lossAndGrad(cs.ids, sw), ref = parse(fs.readFileSync(d + '/grads.safetensors'));
  let e = Math.abs(r.loss - cs.loss) / cs.loss, ge = 0;
  for (const [k, t] of Object.entries(ref)) { const key = k === 'lm_head.weight' && m.c.tied ? 'model.embed_tokens.weight' : k; ge = Math.max(ge, rel(m.grad(m.w[key]), t.data)); }
  // LoRA: adapter loaded from PEFT's own files
  const lm = load(d), ad = JSON.parse(fs.readFileSync(d + '/adapter/adapter_config.json')); lm.loadLora(ad, parse(fs.readFileSync(d + '/adapter/adapter_model.safetensors'))); lm.params();
  const lr = lm.lossAndGrad(cs.ids, sw), lref = parse(fs.readFileSync(d + '/lora_grads.safetensors')); let le = Math.abs(lr.loss - cs.lora_loss) / cs.lora_loss, lge = 0;
  for (const [k, t] of Object.entries(lref)) { const mm = k.match(/^base_model\.model\.(.+)\.lora_([AB])\.weight$/), x = lm.lora.m[mm[1]]; lge = Math.max(lge, rel(lm.grad(mm[2] === 'A' ? x.A : x.B), t.data)); }
  // Transformers stops at the end token and keeps it; generate() stops before it
  const eos = [JSON.parse(fs.readFileSync(d + '/config.json')).eos_token_id].flat(), strip = g => g.at(-1) !== undefined && eos.includes(g.at(-1)) ? g.slice(0, -1) : g;
  cs.gen = strip(cs.gen); cs.lora_gen = strip(cs.lora_gen);
  const g1 = generate(load(d), cs.ids.slice(0, 9), { max: 14, temperature: 0, repetition: 1, stop: eos }), g2 = generate(lm, cs.ids.slice(0, 9), { max: 14, temperature: 0, repetition: 1, stop: eos });
  const sameGen = JSON.stringify(g1) === JSON.stringify(cs.gen), sameLora = JSON.stringify(g2) === JSON.stringify(cs.lora_gen);
  const err = Math.max(e, ge, le, lge); worst = Math.max(worst, err); checks += 6; const ok = err < 1e-4 && sameGen && sameLora; if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name.padEnd(24)} loss ${e.toExponential(1)} grads ${ge.toExponential(1)} lora loss ${le.toExponential(1)} lora grads ${lge.toExponential(1)} generation ${sameGen ? 'same' : 'DIFFERENT'} / ${sameLora ? 'same' : 'DIFFERENT'}`);
}
console.log(`${checks} checks, worst relative error ${worst.toExponential(2)}${fails ? `, ${fails} case(s) failed` : ''}`); process.exit(fails ? 1 : 0);
