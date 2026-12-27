// Byte-level BPE, read from a Hugging Face tokenizer.json (GPT-2, Llama 3, Qwen2, SmolLM styles).
const B2U = (() => { const bs = []; for (let i = 33; i <= 126; i++) bs.push(i); for (let i = 161; i <= 172; i++) bs.push(i); for (let i = 174; i <= 255; i++) bs.push(i); const cs = bs.slice(); let n = 0; for (let b = 0; b < 256; b++) if (!bs.includes(b)) { bs.push(b); cs.push(256 + n++); } const m = new Array(256); bs.forEach((b, i) => m[b] = String.fromCodePoint(cs[i])); return m; })();
const U2B = new Map(B2U.map((c, b) => [c, b]));
const GPT2 = "'s|'t|'re|'ve|'m|'ll|'d| ?\\p{L}+| ?\\p{N}+| ?[^\\s\\p{L}\\p{N}]+|\\s+(?!\\S)|\\s+";
const enc = new TextEncoder(), dec = new TextDecoder('utf-8', { fatal: false });
// Tokenizer patterns use inline flags such as (?i:'s|'t). Older engines (Node 20-22, older Safari) reject them,
// so each letter inside becomes a class of its case-folding forms, which matches the same text everywhere.
const FOLD_EXTRA = ['\u017F', '\u212A', '\u212B'];
function caseClass(c) {
  if (!/\p{L}/u.test(c)) return c;
  const re = new RegExp('^' + c + '$', 'iu'), set = [...new Set([c, c.toLowerCase(), c.toUpperCase(), ...FOLD_EXTRA])].filter(x => [...x].length === 1 && re.test(x));
  return set.length > 1 ? '[' + set.join('') + ']' : c;
}
export function portable(p) {
  return p.replace(/\(\?i:((?:[^()[\]\\]|\\.)*)\)/g, (_, body) => '(?:' + body.replace(/\\.|./gsu, ch => ch[0] === '\\' && ch.length > 1 ? ch : caseClass(ch)) + ')');
}

// one pre-tokenizer step: a list of [text, isFinal] pieces in, a longer list out
function splitter(cfg) {
  if (!cfg) return null;
  const t = cfg.type;
  if (t === 'Sequence') { const steps = cfg.pretokenizers.map(splitter).filter(Boolean); return s => steps.reduce((a, f) => a.flatMap(f), [s]); }
  if (t === 'ByteLevel') { const re = cfg.use_regex === false ? null : new RegExp(GPT2, 'gu'); const pre = !!cfg.add_prefix_space; return s => { if (pre && s && s[0] !== ' ') s = ' ' + s; return re ? (s.match(re) || []) : [s]; }; }
  if (t === 'Digits') return s => cfg.individual_digits ? split(s, /\p{N}/gu, 'Isolated') : split(s, /\p{N}+/gu, 'Isolated');
  if (t === 'Split') { const p = cfg.pattern.Regex ?? cfg.pattern.String.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); const re = new RegExp(portable(p), 'gu'); return s => cfg.invert ? (s.match(re) || []) : split(s, re, cfg.behavior); }
  if (t === 'Metaspace' || t === 'Whitespace') throw new Error(`pre-tokenizer ${t} is not byte-level BPE`);
  throw new Error(`unknown pre-tokenizer ${t}`);
}
function split(s, re, how) {
  const out = []; let last = 0; re.lastIndex = 0;
  for (const m of s.matchAll(re)) {
    if (!m[0].length) continue; const a = m.index, b = a + m[0].length;
    if (how === 'Removed') { if (a > last) out.push(s.slice(last, a)); }
    else if (how === 'MergedWithPrevious') { out.push(s.slice(last, b)); last = b; continue; }
    else if (how === 'MergedWithNext') { if (a > last) out.push(s.slice(last, a)); last = a; continue; }
    else { if (a > last) out.push(s.slice(last, a)); out.push(s.slice(a, b)); }
    last = b;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

export class Tokenizer {
  constructor(json) {
    const j = typeof json === 'string' ? JSON.parse(json) : json, m = j.model;
    if (m.type !== 'BPE') throw new Error(`tokenizer model ${m.type} is not supported, only byte-level BPE`);
    this.vocab = new Map(Object.entries(m.vocab)); this.size = 0;
    for (const v of this.vocab.values()) this.size = Math.max(this.size, v + 1);
    this.ranks = new Map(); m.merges.forEach((x, i) => this.ranks.set(Array.isArray(x) ? x[0] + ' ' + x[1] : x, i));
    this.ignoreMerges = !!m.ignore_merges; this.added = (j.added_tokens || []).slice().sort((a, b) => b.content.length - a.content.length);
    for (const a of this.added) { this.vocab.set(a.content, a.id); this.size = Math.max(this.size, a.id + 1); }
    this.special = new Set(this.added.filter(a => a.special).map(a => a.id));
    this.inv = new Array(this.size); for (const [k, v] of this.vocab) this.inv[v] = k;
    this.nfc = /NFC/.test(JSON.stringify(j.normalizer || ''));
    this.pre = splitter(j.pre_tokenizer) || (s => [s]); this.cache = new Map();
    const tp = j.post_processor; let first = null;
    const look = p => p?.type === 'TemplateProcessing' ? p : p?.type === 'Sequence' ? p.processors.find(x => x.type === 'TemplateProcessing') : null;
    const t = look(tp); if (t && t.single?.[0]?.SpecialToken) first = t.special_tokens[t.single[0].SpecialToken.id].ids[0];
    this.bos = first; this.addedRe = this.added.length ? new RegExp(this.added.map(a => a.content.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g') : null;
  }
  id(tok) { return this.vocab.get(tok); }
  bpe(word) {
    let c = this.cache.get(word); if (c) return c;
    const chars = Array.from(enc.encode(word), b => B2U[b]).join('');
    if (this.ignoreMerges && this.vocab.has(chars)) c = [this.vocab.get(chars)];
    else {
      let p = Array.from(chars);
      while (p.length > 1) {
        let best = Infinity, at = -1;
        for (let i = 0; i < p.length - 1; i++) { const r = this.ranks.get(p[i] + ' ' + p[i + 1]); if (r !== undefined && r < best) { best = r; at = i; } }
        if (at < 0) break;
        const a = p[at], b = p[at + 1], q = [];
        for (let i = 0; i < p.length; i++) { if (i < p.length - 1 && p[i] === a && p[i + 1] === b) { q.push(a + b); i++; } else q.push(p[i]); }
        p = q;
      }
      c = p.map(x => { const v = this.vocab.get(x); if (v === undefined) throw new Error(`no token for ${JSON.stringify(x)}`); return v; });
    }
    if (this.cache.size < 200000) this.cache.set(word, c);
    return c;
  }
  // special: true lets added tokens such as <|im_start|> in the text become their single ids
  encode(text, { special = true, bos = false } = {}) {
    const out = bos && this.bos != null ? [this.bos] : [];
    const piece = s => { if (!s) return; if (this.nfc) s = s.normalize('NFC'); for (const w of this.pre(s)) if (w) out.push(...this.bpe(w)); };
    if (special && this.addedRe) { let last = 0; for (const m of text.matchAll(this.addedRe)) { piece(text.slice(last, m.index)); out.push(this.vocab.get(m[0])); last = m.index + m[0].length; } piece(text.slice(last)); }
    else piece(text);
    return out;
  }
  decode(ids, { skipSpecial = false } = {}) {
    let s = '', bytes = [];
    const flush = () => { if (bytes.length) { s += dec.decode(new Uint8Array(bytes)); bytes = []; } };
    for (const id of ids) {
      const t = this.inv[id]; if (t === undefined) continue;
      if (this.special.has(id) || this.added.some(a => a.id === id && !a.normalized && a.special)) { if (!skipSpecial) { flush(); s += t; } continue; }
      for (const ch of t) { const b = U2B.get(ch); if (b === undefined) { flush(); s += ch; } else bytes.push(b); }
    }
    flush(); return s;
  }
}
