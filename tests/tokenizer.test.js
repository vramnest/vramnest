import fs from 'fs'; import { Tokenizer } from '../engine/tokenizer.js';
const ref = JSON.parse(fs.readFileSync(new URL('./tok_ref.json', import.meta.url), 'utf8')); let ok = 0, n = 0;
for (const [fam, cases] of Object.entries(ref)) { const t = new Tokenizer(fs.readFileSync(new URL(`./models/${fam}/tokenizer.json`, import.meta.url), 'utf8')); let f = 0;
  for (const c of cases) { n++; const ids = t.encode(c.text), same = JSON.stringify(ids) === JSON.stringify(c.ids) && t.decode(ids) === c.decoded; if (same) ok++; else { f++; console.log(`  ${fam}: ${JSON.stringify(c.text).slice(0, 50)}\n    ours ${ids.slice(0, 20)}\n    ref  ${c.ids.slice(0, 20)}`); } }
  console.log(`${f ? 'FAIL' : 'PASS'} ${fam}: ${cases.length - f}/${cases.length} identical ids and decoded text`); }
console.log(`${ok}/${n} texts identical`); process.exit(ok === n ? 0 : 1);
