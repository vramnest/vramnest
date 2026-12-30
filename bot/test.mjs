// node test.mjs: runs the bot against fake Telegram updates with a fake Telegram API. No network, no token.
import bot, { onMessage, due, TEXT, withLaunch, resetLaunchCache } from './src/index.js';
let calls = [], member = 'member';
let row = [];
globalThis.fetch = async (url, o) => { if (url.includes('/rest/v1/launch')) return new Response(JSON.stringify(row)); if (url.includes('rpc.')) { const sym = Buffer.from('VRAM').toString('hex').padEnd(64, '0'); return new Response(JSON.stringify({ result: '0x' + '20'.padStart(64, '0') + '4'.padStart(64, '0') + sym })); } const method = url.split('/').pop(), body = JSON.parse(o.body); calls.push([method, body]);
  return new Response(JSON.stringify({ ok: true, result: method === 'getChatMember' ? { status: member } : method === 'getMe' ? { username: 'vramnest_bot' } : {} })); };
const env = { BOT_TOKEN: 'x', WEBHOOK_SECRET: 's3cret', GROUP: 'vramnest', BOT_USERNAME: 'vramnest_bot', TICKER: '', CA: '', BUY: '' };
const chat = { id: -100, type: 'supergroup', username: 'vramnest' };
let n = 0, fail = 0; const check = (name, cond) => { n++; if (!cond) fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name); };
const run = async (m, e = env) => { calls = []; await onMessage(e, { message_id: 7, chat, from: { id: 5, first_name: 'Ana' }, ...m }); return calls; };
const sent = c => c.filter(x => x[0] === 'sendMessage').map(x => x[1].text).join('\n');
const del = c => c.some(x => x[0] === 'deleteMessage');

let c = await run({ new_chat_members: [{ id: 9, first_name: 'Budi <b>' }] });
check('welcomes a new member by name, escaped', /Welcome, Budi &lt;b&gt;/.test(sent(c)) && del(c));
c = await run({ new_chat_members: [{ id: 10, first_name: 'SpamBot', is_bot: true }] }); check('no welcome for bots', !sent(c) && del(c));
c = await run({ text: '/links' }); check('/links answers with the site', /Playground: https:\/\/vramnest\.fun\/try\b/.test(sent(c)));
c = await run({ text: '/ca@vramnest_bot' }); check('/ca before launch says not out yet', /not out yet/.test(sent(c)) && !/0x/.test(sent(c)));
c = await run({ text: '/ca@otherbot' }); check('ignores commands for other bots', !calls.length);
c = await run({ text: '/ca' }, { ...env, TICKER: '$TEST', CA: '0xabc', BUY: 'https://example.org/buy' }); check('/ca after launch gives the address and buy link', sent(c).includes('<code>0xabc</code>') && sent(c).includes('$TEST') && sent(c).includes('example.org/buy'));
c = await run({ text: 'whats the ca?' }); check('keyword "ca" gets the address answer', /contract address/i.test(sent(c)));
c = await run({ text: 'whats the ca??' }); check('the same keyword is not answered again within 2 minutes', !sent(c));
c = await run({ text: 'is this legit' }); check('keyword "legit" gets the safety answer', /Stay safe/.test(sent(c)));
c = await run({ text: 'I trained it on my recipes and it now talks about soup all day, love it, really cool project' }); check('ordinary chat gets no answer', !calls.length);
c = await run({ text: 'join my pump https://scam.example/x', entities: [{ type: 'url', offset: 13, length: 22 }] }); check('outside link from a member is deleted', del(c));
c = await run({ text: 'see https://vramnest.fun/proof', entities: [{ type: 'url', offset: 4, length: 26 }] }); check('official link is kept', !del(c));
c = await run({ text: 'click here', entities: [{ type: 'text_link', offset: 0, length: 10, url: 'https://evil.example' }] }); check('hidden link is deleted', del(c));
c = await run({ text: 'admin here, please DM me your seed phrase to verify' }); check('scam phrase is deleted', del(c));
member = 'administrator'; c = await run({ text: 'partner news https://partner.example', entities: [{ type: 'url', offset: 13, length: 23 }] }); check('admin may post outside links', !del(c)); member = 'member';
c = await run({ text: 'event https://other.example', entities: [{ type: 'url', offset: 6, length: 21 }], sender_chat: { id: -100 } }); check('anonymous admin (posting as the group) may post links', !del(c));
c = await run({ text: "what's the ca? (anon)", from: { id: 1087968824, is_bot: true, first_name: 'Group' }, sender_chat: { id: -300 }, chat: { id: -300, type: 'supergroup', username: 'vramnest' } }); check('anonymous admin gets keyword answers too', c.some(x => x[0] === 'sendMessage'));
calls = []; await onMessage(env, { message_id: 1, chat: { id: -200, type: 'supergroup', username: 'othergroup' }, from: { id: 5 }, text: '/links' }); check('leaves groups that are not Vramnest', calls.length === 1 && calls[0][0] === 'leaveChat');
calls = []; await onMessage(env, { message_id: 1, chat: { id: 5, type: 'private' }, from: { id: 5 }, text: '/start' }); check('answers /start in a private chat', /links/.test(sent(calls)));

const at = s => Date.parse(s + ':00Z');
check('07:30 UTC launch-time post is due', due(at('2026-12-30T07:30'), env).length === 1);
check('a cron a few seconds late still counts', due(at('2026-12-30T07:30') + 20e3, env).length === 1);
check('nothing due at 08:15', due(at('2026-12-30T08:15'), env).length === 0);
check('16:00 launch post is skipped while TICKER and CA are empty', due(at('2026-12-30T16:00'), env).length === 0);
check('16:00 launch post goes out once they are set', due(at('2026-12-30T16:00'), { ...env, TICKER: '$T', CA: '0x1' }).length === 1);
check('daily post from 31 Dec at 13:00', due(at('2026-12-31T13:00'), env).length === 1 && due(at('2027-01-01T13:00'), env)[0].text !== due(at('2026-12-31T13:00'), env)[0].text);
check('no daily post on launch day', due(at('2026-12-30T13:00'), env).length === 0);
calls = []; await bot.scheduled({ scheduledTime: at('2026-12-30T16:00') }, { ...env, TICKER: '$T', CA: '0x1' }); check('launch post fills the ticker and address', sent(calls).includes('$T is live') && sent(calls).includes('<code>0x1</code>') && calls[0][1].chat_id === '@vramnest');

let r = await bot.fetch(new Request('https://b.example/webhook', { method: 'POST', body: '{}' }), env); check('webhook without the secret header is refused', r.status === 403);
calls = []; r = await bot.fetch(new Request('https://b.example/webhook', { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': 's3cret' }, body: JSON.stringify({ message: { message_id: 1, chat, from: { id: 5 }, text: '/rules' } }) }), env); check('webhook with the secret works', r.status === 200 && /Group rules/.test(sent(calls)));
calls = []; r = await bot.fetch(new Request('https://b.example/setup'), env); const j = await r.json(); check('/setup points Telegram at this Worker', calls[0][1].url === 'https://b.example/webhook' && calls[0][1].secret_token === 's3cret' && j.bot === 'vramnest_bot');

// launch details from Supabase
const sb = { ...env, SUPABASE_URL: 'https://p.supabase.co', SUPABASE_KEY: 'pk' };
resetLaunchCache(); row = []; let e2 = await withLaunch(sb, 1e6); check('empty Supabase row keeps ticker and CA empty', e2.CA === '' && e2.TICKER === '');
resetLaunchCache(); row = [{ ticker: '$VNST', ca: '0x' + 'ab'.repeat(20), buy: 'https://example.com/buy' }]; e2 = await withLaunch(sb, 2e6); check('Supabase row fills ticker, CA and buy', e2.TICKER === '$VNST' && e2.CA === '0x' + 'ab'.repeat(20) && e2.BUY === 'https://example.com/buy');
check('the launch post becomes due once Supabase has them', due(Date.parse('2026-12-30T16:00:00Z'), e2).some(x => /\$VNST/.test(x.text) || x.needs));
resetLaunchCache(); row = [{ ticker: ' X ', ca: 'typed as is', buy: 'pons.fun/x' }]; e2 = await withLaunch(sb, 3e6); check('values are used as typed (trimmed only)', e2.TICKER === 'X' && e2.CA === 'typed as is' && e2.BUY === 'pons.fun/x');
resetLaunchCache(); row = [{ ticker: '', ca: '0x' + 'cd'.repeat(20), buy: '' }]; e2 = await withLaunch(sb, 4e6); check('only the CA filled: the ticker is read from the token contract', e2.TICKER === '$VRAM');
check('only the CA filled: the buy link points at its Pons page', e2.BUY === 'https://www.ponsfamily.com/launchpad/0x' + 'cd'.repeat(20));
check('the launch post goes out with only the CA filled', due(Date.parse('2026-12-30T16:00:00Z'), { ...env, CA: '0x1' }).length === 1);
check('without Supabase settings the env values are used', (await withLaunch(env)).CA === '');
member = 'member'; c = await run({ text: 'buy now 0x2315A9408a0997439419C9213Fd478E3c9AF45C2 !!' }); check('a fake token address from a member is removed with a warning', del(c) && /fake token/i.test(sent(c)));
member = 'administrator'; c = await run({ text: 'Warning: 0x2315a9408a0997439419c9213fd478e3c9af45c2 is fake' }); check('an admin may quote the fake address in a warning', !del(c)); member = 'member';
const all = Object.values(TEXT).map(f => f(env, 'x')).join('\n'); check('no text mentions an audit', !/audit/i.test(all));
console.log(`\n${n - fail}/${n} bot checks pass`); process.exit(fail ? 1 : 0);
