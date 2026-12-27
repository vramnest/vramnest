import fs from 'fs'; import { render, chatInfo } from '../engine/chat.js'; import { Tokenizer } from '../engine/tokenizer.js'; import { fromChats } from '../engine/data.js';
const ref = JSON.parse(fs.readFileSync(new URL('./chat_ref.json', import.meta.url), 'utf8')); let ok = 0, n = 0, mk = 0, mn = 0;
for (const [fam, { rows }] of Object.entries(ref)) { const dir = new URL(`./models/${fam}/`, import.meta.url), tc = JSON.parse(fs.readFileSync(new URL('tokenizer_config.json', dir), 'utf8'));
  const jf = new URL('chat_template.jinja', dir), info = chatInfo(tc, fs.existsSync(jf) ? fs.readFileSync(jf, 'utf8') : null), tok = new Tokenizer(fs.readFileSync(new URL('tokenizer.json', dir), 'utf8')); let f = 0;
  for (const r of rows) { n++; let s; try { s = render(info.template, r.messages, { ...info.special, date_string: '26 Jul 2024', tools: r.tools || undefined, add_generation_prompt: r.gp }); } catch (e) { s = 'ERROR ' + e.message; }
    if (s === r.text || (s.startsWith('ERROR') && r.text.startsWith('ERROR'))) ok++; else { f++; console.log(`  ${fam} tools=${!!r.tools} gp=${r.gp}\n    ours ${JSON.stringify(s).slice(0, 300)}\n    ref  ${JSON.stringify(r.text).slice(0, 300)}`); } }
  // training mask: the trained tokens decode to exactly the assistant replies and their end marker
  for (const r of rows.filter(x => x.messages.at(-1).role === 'assistant' && !x.gp && !x.tools)) { mn++; const ws = fromChats(tok, [{ messages: r.messages }], { T: 4096, template: info.template, special: info.special }), want = r.messages.filter(m => m.role === 'assistant').map(m => m.content);
    const trained = ws.map(w => tok.decode(w.ids.slice(1).filter((_, i) => w.w[i])));
    if (ws.length === want.length && trained.every((s, i) => s.replace(/^(<think>\s*<\/think>\s*)/, '').startsWith(want[i]) && s.length - want[i].length < 40)) mk++; else console.log(`  mask ${fam}: ${JSON.stringify(trained)}`); }
  console.log(`${f ? 'FAIL' : 'PASS'} ${fam}: ${rows.length - f}/${rows.length} renders identical`); }
console.log(`${ok}/${n} identical renders, ${mk}/${mn} training masks cover exactly the replies`); process.exit(ok === n && mk === mn ? 0 : 1);
