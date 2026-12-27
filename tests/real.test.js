// The same real model in the Vramnest engine: same prompt tokens and the same greedy text as Transformers.
import fs from 'fs'; import * as heap from '../engine/heap.js'; console.log('kernels:', JSON.stringify(await heap.init({ threads: +(process.env.VRAMNEST_THREADS || 1) }))); import { load } from '../cli/load.js'; import { render } from '../engine/chat.js'; import { generate } from '../engine/generate.js';
const ref = JSON.parse(fs.readFileSync(new URL('./real/gen_ref.json', import.meta.url))), m = await load(new URL('./real/smol', import.meta.url).pathname.replace(/^\/(\w:)/, '$1').replace(/%20/g, ' ')); let ok = 0;
for (const r of ref) { const ids = m.tok.encode(render(m.chat.template, [{ role: 'user', content: r.q }], { ...m.chat.special, add_generation_prompt: true })), t0 = Date.now();
  const g = generate(m.model, ids, { max: 40, temperature: 0, repetition: 1, stop: m.eos }), s = (Date.now() - t0) / 1000, want = r.gen.at(-1) !== undefined && m.eos.includes(r.gen.at(-1)) ? r.gen.slice(0, -1) : r.gen;
  const same = JSON.stringify(ids) === JSON.stringify(r.prompt) && JSON.stringify(g) === JSON.stringify(want); if (same) ok++;
  console.log(`${same ? 'PASS' : 'FAIL'} prompt ${JSON.stringify(ids) === JSON.stringify(r.prompt) ? 'same' : 'DIFFERENT'} · ${g.length} tokens ${JSON.stringify(g) === JSON.stringify(want) ? 'identical' : 'DIFFERENT'} · ${(g.length / s).toFixed(1)} tokens/s · ${JSON.stringify(m.tok.decode(g, { skipSpecial: true }).slice(0, 70))}`); }
process.exit(ok === ref.length ? 0 : 1);
