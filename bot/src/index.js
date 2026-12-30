// Vramnest Telegram bot, a Cloudflare Worker.
// Telegram sends every group update to POST /webhook (checked with the secret header).
// A cron trigger every 15 minutes sends the scheduled posts in src/schedule.js.
// Secrets (set with wrangler secret put): BOT_TOKEN from @BotFather, WEBHOOK_SECRET (any random string).
// Plain settings in wrangler.jsonc "vars": GROUP (the group's @username), TICKER, CA, BUY. Empty means "not yet".
import { SCHEDULE, DAILY } from './schedule.js';

const SITE = 'https://vramnest.fun';
const OFFICIAL = ['vramnest.fun', 'x.com/vramnest', 'twitter.com/vramnest', 't.me/vramnest', 'github.com/vramnest', 'huggingface.co/vramnest', 'npmjs.com/package/vramnest', 'explorer.mainnet.chain.robinhood.com'];
const SCAM = /\b(seed ?phrase|recovery ?phrase|private ?key|secret ?phrase|dm me|inbox me|pm me|wallet (?:validation|sync|rectif\w*)|claim (?:your )?airdrop|support team will|giveaway.*send)\b/i;
// contracts that pretend to be Vramnest (lowercase)
export const FAKE_CAS = ['0x2315a9408a0997439419c9213fd478e3c9af45c2'];
const ANON = 1087968824; // @GroupAnonymousBot: the sender Telegram shows for anonymous admins

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ok = v => typeof v === 'string' && v.trim() !== '';
const caLine = env => ok(env.CA) ? `<b>${ok(env.TICKER) ? esc(env.TICKER) + ' ' : ''}contract address</b>\n<code>${esc(env.CA)}</code>` : '<b>Contract address:</b> not out yet. It is posted from @Vramnest on X and on vramnest.fun/token at launch, 16:00 UTC. Ignore any address posted before that.';

export const TEXT = {
  links: () => `<b>Official Vramnest links</b>, and only these:
• Site: ${SITE}
• Playground: ${SITE}/try
• Proof: ${SITE}/proof
• Docs: ${SITE}/docs
• X: https://x.com/Vramnest
• GitHub: https://github.com/vramnest/vramnest
• Models: https://huggingface.co/vramnest
• Group: https://t.me/vramnest`,
  ca: env => caLine(env) + (ok(env.BUY) ? `\n\nBuy: ${esc(env.BUY)}` : '') + `\n\nCheck it on ${SITE}/token`,
  proof: () => `Every claim Vramnest makes has a test you can run: same inputs give the same file, GGUF byte-identical to llama.cpp, runs in Ollama, llama.cpp and LM Studio, graphics card checked against the processor.\n\n${SITE}/proof`,
  try: () => `Train a small model in your browser tab, no account, nothing uploaded:\n${SITE}/try\n\nOr in the terminal:\n<code>npm install -g vramnest</code>`,
  rules: () => `<b>Group rules</b>
1. Be kind. Beginner questions are welcome.
2. English, please.
3. No spam, no shilling, no referral links.
4. Never share a seed phrase or private key.
5. Bugs and ideas: here or github.com/vramnest/vramnest/issues
6. Security problems: report privately, see ${SITE}/.well-known/security.txt`,
  safety: () => `<b>Stay safe</b>
• Admins never DM you first.
• Nobody from Vramnest will ever ask for a seed phrase, private key or payment.
• The only contract address is the one from @Vramnest and ${SITE}/token.`,
  about: () => `<b>Vramnest</b> lets you fine-tune open language models on the computer you already own, then gives you a file that runs in llama.cpp, Ollama or LM Studio. Your files stay on your machine.\n\nTry it: ${SITE}/try`,
  help: () => `/links official links\n/ca contract address\n/try train in your browser\n/proof how to check every claim\n/rules group rules\n/safety how to stay safe`,
  welcome: name => `Welcome, ${esc(name)} 👋\n\nVramnest trains open AI models on your own computer: nothing is uploaded. Start here: ${SITE}/try\n\nAdmins never DM first and never ask for a seed phrase. /links for the official links, /rules for the rules.`,
};

// short questions that get a fixed answer, never a made-up one
const KEYWORDS = [
  [/\b(ca|contract|address|token address)\b/i, 'ca'],
  [/\b(buy|chart|dex|ticker)\b/i, 'ca'],
  [/\b(link|links|website|site|twitter)\b/i, 'links'],
  [/\b(what is|wtf is|what does) (this|vramnest|it)\b|\bhow (does it|do i) (work|use|start|train)\b/i, 'about'],
  [/\b(scam|rug|legit|safe)\b/i, 'safety'],
];
const COMMANDS = { start: 'help', help: 'help', links: 'links', ca: 'ca', contract: 'ca', proof: 'proof', try: 'try', rules: 'rules', safety: 'safety', about: 'about' };
export const COMMAND_LIST = [['links', 'Official links'], ['ca', 'Contract address'], ['try', 'Train in your browser'], ['proof', 'How to check every claim'], ['rules', 'Group rules'], ['safety', 'How to stay safe']];

const recent = new Map(); // best effort: one keyword answer per topic per 2 minutes in each Worker instance
const cool = (chat, key) => { const k = chat + ':' + key, t = recent.get(k) || 0, now = Date.now(); if (now - t < 120e3) return false; recent.set(k, now); return true; };

export async function tg(env, method, body) {
  const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ ok: false }));
  if (!j.ok) console.log('telegram', method, j.description || r.status);
  return j;
}
const send = (env, chat_id, text, extra = {}) => tg(env, 'sendMessage', { chat_id, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra });

const ourGroup = (env, chat) => chat.type === 'private' || (ok(env.GROUP) && (chat.username || '').toLowerCase() === env.GROUP.replace(/^@/, '').toLowerCase());
async function isAdmin(env, m) {
  if (m.sender_chat && m.sender_chat.id === m.chat.id) return true; // the group itself: an anonymous admin
  if (m.from?.id === ANON) return true;
  if (m.chat.type === 'private') return false;
  const r = await tg(env, 'getChatMember', { chat_id: m.chat.id, user_id: m.from.id });
  return ['creator', 'administrator'].includes(r.result?.status);
}
const urls = m => {
  const t = m.text || m.caption || '', out = [];
  for (const e of [...(m.entities || []), ...(m.caption_entities || [])]) {
    if (e.type === 'url') out.push(t.slice(e.offset, e.offset + e.length));
    if (e.type === 'text_link') out.push(e.url);
    if (e.type === 'mention') out.push('t.me/' + t.slice(e.offset + 1, e.offset + e.length));
  }
  return out.map(u => u.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, ''));
};
const official = u => OFFICIAL.some(o => u === o || u.startsWith(o + '/') || u.startsWith(o + '?')) || u === 't.me/vramnest_bot' || u.startsWith('t.me/vramnest_bot');

export async function onMessage(env, m) {
  if (!m || !m.chat) return;
  if (!ourGroup(env, m.chat)) { if (m.chat.type !== 'channel') await tg(env, 'leaveChat', { chat_id: m.chat.id }); return; }
  const group = m.chat.type !== 'private';
  // someone joined: greet them and tidy away the "joined" line
  if (m.new_chat_members) {
    const people = m.new_chat_members.filter(u => !u.is_bot);
    if (people.length) await send(env, m.chat.id, TEXT.welcome(people.map(u => u.first_name).join(', ')));
    await tg(env, 'deleteMessage', { chat_id: m.chat.id, message_id: m.message_id });
    return;
  }
  if (m.left_chat_member) { await tg(env, 'deleteMessage', { chat_id: m.chat.id, message_id: m.message_id }); return; }
  const text = m.text || m.caption || '';
  // known fake token contracts: removed from anyone who is not an admin (admins may quote them in a warning)
  const lower = (text + ' ' + urls(m).join(' ')).toLowerCase(), fake = FAKE_CAS.find(a => lower.includes(a));
  if (group && fake && !(await isAdmin(env, m))) {
    await tg(env, 'deleteMessage', { chat_id: m.chat.id, message_id: m.message_id });
    if (cool(m.chat.id, 'fake')) await send(env, m.chat.id, `⚠️ <b>Removed a fake token address.</b> <code>${fake.slice(0, 6)}…${fake.slice(-4)}</code> is not Vramnest. The real contract address comes only from @Vramnest on X and ${SITE}/token, at 16:00 UTC.`);
    return;
  }
  // spam: scam phrases, or links that are not ours, from anyone who is not an admin
  if (group && (SCAM.test(text) || urls(m).some(u => !official(u)) || m.forward_origin?.type === 'channel') && !(await isAdmin(env, m))) {
    await tg(env, 'deleteMessage', { chat_id: m.chat.id, message_id: m.message_id });
    if (cool(m.chat.id, 'spam')) await send(env, m.chat.id, 'Removed a message with an outside link or a scam phrase. Only official links are allowed here: /links');
    return;
  }
  const cmd = text.match(/^\/([a-z]+)(?:@(\w+))?/i);
  if (cmd) {
    if (cmd[2] && env.BOT_USERNAME && cmd[2].toLowerCase() !== env.BOT_USERNAME.toLowerCase()) return;
    const key = COMMANDS[cmd[1].toLowerCase()];
    if (key) await send(env, m.chat.id, TEXT[key](env), group ? { reply_parameters: { message_id: m.message_id, allow_sending_without_reply: true } } : {});
    return;
  }
  // a short question with a known answer
  if (text.length <= 120 && (!m.from?.is_bot || m.from.id === ANON)) {
    for (const [re, key] of KEYWORDS) if (re.test(text)) {
      if (!group || cool(m.chat.id, key)) await send(env, m.chat.id, TEXT[key](env), { reply_parameters: { message_id: m.message_id, allow_sending_without_reply: true } });
      return;
    }
  }
}

// which scheduled posts fall in this 15-minute cron slot
export function due(when, env) {
  const d = new Date(Math.floor(when / 900e3) * 900e3), iso = d.toISOString().slice(0, 16), hm = iso.slice(11);
  const out = SCHEDULE.filter(s => s.at === iso);
  if (iso >= '2026-12-31') { const day = Math.floor(d.getTime() / 86400e3); for (const s of DAILY) if (s.at === hm) out.push({ ...s, text: s.texts[day % s.texts.length] }); }
  return out.filter(s => !s.needs || s.needs.every(k => ok(env[k])));
}
const fill = (s, env) => s.replace(/\[(TICKER|CA|BUY)\]/g, (x, k) => esc(env[k] || (k === 'TICKER' ? 'The Vramnest token' : '')));

// launch details (ticker, contract address, buy link) live in one Supabase row, so they change without a redeploy.
// Filling only the CA is enough: an empty ticker is read from the token contract itself (symbol()). Values are used as typed.
// The row is read with the public publishable key; only the project owner can write it (RLS: select only).
let launchCache = { at: 0, row: null, sym: {} };
async function symbolOf(env, ca) {
  if (launchCache.sym[ca]) return launchCache.sym[ca];
  try {
    const r = await fetch(env.RPC_URL || 'https://rpc.mainnet.chain.robinhood.com', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: ca, data: '0x95d89b41' }, 'latest'] }) });
    const hex = ((await r.json()).result || '').slice(2);
    if (hex.length >= 192) { const len = parseInt(hex.slice(64, 128), 16), bytes = hex.slice(128, 128 + len * 2).match(/../g) || []; const sym = new TextDecoder().decode(new Uint8Array(bytes.map(h => parseInt(h, 16)))).trim(); if (sym) return (launchCache.sym[ca] = '$' + sym.replace(/^\$/, '')); }
  } catch (e) { console.log('symbol', e.message); }
  return '';
}
export async function withLaunch(env, now = Date.now()) {
  if (!ok(env.SUPABASE_URL) || !ok(env.SUPABASE_KEY)) return env;
  if (now - launchCache.at > 60e3) {
    try {
      const r = await fetch(`${env.SUPABASE_URL}/rest/v1/launch?id=eq.1&select=ticker,ca,buy`, { headers: { apikey: env.SUPABASE_KEY } });
      const rows = r.ok ? await r.json() : null;
      launchCache = { ...launchCache, at: now, row: Array.isArray(rows) && rows[0] ? rows[0] : launchCache.row };
    } catch (e) { console.log('supabase', e.message); launchCache.at = now; }
  }
  const row = launchCache.row || {}, out = { ...env };
  if (ok(row.ca)) out.CA = row.ca.trim();
  if (ok(row.ticker)) out.TICKER = row.ticker.trim();
  else if (ok(out.CA) && !ok(out.TICKER)) out.TICKER = await symbolOf(env, out.CA);
  if (ok(row.buy)) out.BUY = row.buy.trim();
  else if (ok(out.CA) && !ok(out.BUY)) out.BUY = `https://www.ponsfamily.com/launchpad/${out.CA}`; // launched on Pons: the buy page is the token's own page there
  return out;
}
export const resetLaunchCache = () => { launchCache = { at: 0, row: null, sym: {} }; };

export default {
  async fetch(req, env0) {
    const env = await withLaunch(env0);
    const url = new URL(req.url);
    if (req.method === 'POST' && url.pathname === '/webhook') {
      if (!ok(env.WEBHOOK_SECRET) || req.headers.get('x-telegram-bot-api-secret-token') !== env.WEBHOOK_SECRET) return new Response('forbidden', { status: 403 });
      const u = await req.json().catch(() => null);
      try { await onMessage(env, u?.message || u?.edited_message); } catch (e) { console.log('error', e.stack || e); }
      return new Response('ok');
    }
    // points Telegram at this Worker; safe to open more than once, it only ever sets this Worker's own address
    if (url.pathname === '/setup') {
      const hook = await tg(env, 'setWebhook', { url: `${url.origin}/webhook`, secret_token: env.WEBHOOK_SECRET, allowed_updates: ['message', 'edited_message'], drop_pending_updates: true });
      await tg(env, 'setMyCommands', { commands: COMMAND_LIST.map(([command, description]) => ({ command, description })) });
      const me = await tg(env, 'getMe', {});
      return Response.json({ webhook: hook.ok ? 'set' : hook.description, bot: me.result?.username || null, group: env.GROUP, ca_set: ok(env.CA) });
    }
    return new Response('Vramnest bot. Talk to it in https://t.me/vramnest', { headers: { 'content-type': 'text/plain' } });
  },
  async scheduled(ev, env0) {
    const env = await withLaunch(env0);
    for (const s of due(ev.scheduledTime, env)) await send(env, '@' + env.GROUP.replace(/^@/, ''), fill(s.text, env), s.preview ? { link_preview_options: { url: s.preview, prefer_large_media: true } } : {});
  },
};
