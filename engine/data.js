// Turns text, prompt/completion pairs or conversations into training windows.
// Each window: ids (T+1 tokens) and w (T weights: 1 where the next token is trained, 0 where it is not).
import { render } from './chat.js';

export function documents(text, { perLine = false } = {}) {
  const t = text.replace(/\r\n?/g, '\n');
  return (perLine ? t.split('\n') : t.split(/\n\s*\n/)).map(s => s.trim()).filter(Boolean);
}
// plain text: documents joined with the end token, cut into windows; every token is trained
export function fromText(tok, docs, { T = 128, eos }) {
  const ids = []; for (const d of docs) { ids.push(...tok.encode(d, { special: false })); if (eos != null) ids.push(eos); }
  const out = []; for (let i = 0; i + 1 < ids.length; i += T) { const s = ids.slice(i, i + T + 1); if (s.length < 8) break; out.push({ ids: s, w: new Float32Array(s.length - 1).fill(1) }); }
  return out;
}
// pieces: [{text, train}] → one window per example, cut to T+1 from the start
function windowOf(tok, pieces, T, eos) {
  const ids = [], train = [];
  for (const p of pieces) { const e = tok.encode(p.text, { special: true }); for (const id of e) { ids.push(id); train.push(p.train ? 1 : 0); } }
  if (eos != null && pieces.at(-1).train && ids.at(-1) !== eos) { ids.push(eos); train.push(1); }
  const s = ids.slice(0, T + 1), w = new Float32Array(s.length - 1); for (let i = 0; i < w.length; i++) w[i] = train[i + 1];
  return w.some(x => x) ? { ids: s, w } : null;
}
export function fromPairs(tok, rows, { T = 256, eos }) { return rows.map(r => windowOf(tok, [{ text: r.prompt, train: false }, { text: r.completion, train: true }], T, eos)).filter(Boolean); }
// conversations: one window per assistant turn, ending just after it and reaching back to the start of
// the conversation; only that reply and its end-of-turn marker are trained. Rendering each turn on its own
// keeps templates that change earlier turns (Qwen3's thinking blocks) exactly as the model will see them.
export function fromChats(tok, rows, { T = 512, template, special = {} }) {
  const out = [];
  for (const r of rows) {
    const msgs = r.messages;
    for (let i = 0; i < msgs.length; i++) {
      if (msgs[i].role !== 'assistant') continue;
      const before = render(template, msgs.slice(0, i), { ...special, tools: r.tools, add_generation_prompt: true });
      const upto = render(template, msgs.slice(0, i + 1), { ...special, tools: r.tools });
      if (!upto.startsWith(before)) throw new Error('this chat template does not start the reply where the generation prompt ends');
      let reply = upto.slice(before.length); const tail = reply.match(/\n+$/)?.[0] || ''; reply = reply.slice(0, reply.length - tail.length);
      // keep the end of the conversation when it is longer than the window
      const ctx = tok.encode(before, { special: true }), rep = tok.encode(reply, { special: true }), ids = [...ctx, ...rep], tw = [...ctx.map(() => 0), ...rep.map(() => 1)];
      const s = ids.length > T + 1 ? ids.slice(-(T + 1)) : ids, t = ids.length > T + 1 ? tw.slice(-(T + 1)) : tw, w = new Float32Array(s.length - 1);
      for (let k = 0; k < w.length; k++) w[k] = t[k + 1];
      if (w.some(x => x)) out.push({ ids: s, w });
    }
  }
  return out;
}
// every tenth window is held out, so the curve shows what was learned, not memorised
export function split(windows) { const train = [], held = []; windows.forEach((w, i) => (i % 10 === 9 ? held : train).push(w)); if (!held.length && train.length > 1) held.push(train.pop()); return { train, held }; }
// reads .txt / .md / .jsonl / X archive post files and picks the right path
export function prepare(tok, files, { T = 128, perLine = false, template, special = {}, eos }) {
  const texts = [], pairs = [], chats = [];
  for (const f of files) {
    const s = f.text.replace(/^\uFEFF/, '');
    if (/\.jsonl$/i.test(f.name)) for (const line of s.split('\n')) { if (!line.trim()) continue; const j = JSON.parse(line); if (j.messages) chats.push(j); else if ('prompt' in j && 'completion' in j) pairs.push(j); else throw new Error(`${f.name}: each line needs "messages" or "prompt" and "completion"`); }
    else if (/^\s*window\.YTD\./.test(s)) texts.push(...xPosts([s]));
    else texts.push(...documents(s, { perLine }));
  }
  if (chats.length && !template) throw new Error('this model has no chat template, so conversations cannot be trained');
  return [...fromText(tok, texts, { T, eos }), ...fromPairs(tok, pairs, { T, eos }), ...(chats.length ? fromChats(tok, chats, { T, template, special }) : [])];
}
// your own posts from the X archive's tweets.js / note-tweet.js: no reposts, links, leading @names or repeats
export function xPosts(files) {
  const found = [], seen = new Set();
  for (const f of files) {
    const v = JSON.parse(f.slice(f.indexOf('=') + 1).trim().replace(/;$/, ''));
    for (const it of v) {
      if (it.noteTweet) { found.push([BigInt(it.noteTweet.noteTweetId || 0), it.noteTweet.core?.text || '']); continue; }
      const t = it.tweet || it, s = t.full_text ?? t.text; if (!s || t.retweeted || s.startsWith('RT @')) continue;
      found.push([BigInt(t.id_str || 0), s]);
    }
  }
  const clean = s => { const w = s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').split(/\s+/).filter(x => x && !/https?:\/\/t\.co\//.test(x)); while (w.length && w[0].length > 1 && w[0][0] === '@') w.shift(); return w.join(' '); };
  return found.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(p => clean(p[1])).filter(s => s.split(' ').length >= 3 && !seen.has(s) && seen.add(s));
}
