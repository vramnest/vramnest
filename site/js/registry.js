// Registry page: fingerprint files in the tab, look them up on Robinhood Chain, record them with a wallet.
import { client, sha256, SCHEMA } from '/lib/engine/registry.js';
import { NET, wallets, connect, record, rpc, short, txUrl, addrUrl } from './wallet.js';
const $ = i => document.getElementById(i), esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const C = NET.address ? client({ rpc: NET.rpc, address: NET.address, fromBlock: NET.fromBlock }) : null;
const link = (url, text) => url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text);
const S = { file: null, fileHash: null, card: null, cardHash: null, wallet: null, account: null };

// state line
if (C) { $('state').textContent = `Live on ${NET.local ? 'a local test chain' : NET.name} · contract ${short(NET.address)}`; $('state').classList.add('live');
  if (!NET.local) $('cinfo').innerHTML += ` Address ${link(addrUrl(NET.address), NET.address)}, <a href="https://github.com/vramnest/vramnest/blob/main/chain/contracts/VramnestRegistry.sol">source</a>.`; }
else $('state').textContent = 'The registry contract is not on mainnet yet. Fingerprints and cards work already.';

async function hashFile(f, out) {
  out.innerHTML = `<p class="muted small">Reading ${esc(f.name)} (${(f.size / 1e6).toFixed(1)} MB)…</p>`;
  if (f.size > 2.5e9) throw new Error('This file is too large to fingerprint in a browser tab. Use vramnest fingerprint on your computer.');
  return sha256(new Uint8Array(await f.arrayBuffer()));
}
function cardView(text) {
  let c; try { c = JSON.parse(text); } catch { return `<p class="muted small">The card is not JSON.</p>`; }
  const t = c.training, rows = [
    ['File', c.file && `${c.file.name ?? ''}${c.file.weights ? ' · ' + c.file.weights : ''}${Number(c.file.bytes) ? ' · ' + (Number(c.file.bytes) / 1e6).toFixed(1) + ' MB' : ''}`],
    ['Made from', c.base && `${c.base.id ?? ''}${c.base.sha256 ? ' · ' + short(c.base.sha256) : ''}`],
    ['Training', t && `${t.mode ?? ''}${t.rank ? ' rank ' + t.rank : ''}, ${t.steps} steps, learning rate ${t.lr}`],
    ['Held-out loss', t && t.loss_before != null && `${t.loss_before} before, ${t.loss_after} after${t.loss_best != null ? ', ' + t.loss_best + ' at best' : ''}`],
    ['Training text', c.data && `${Number(c.data.tokens) ? Number(c.data.tokens).toLocaleString('en') + ' tokens · ' : ''}SHA-256 ${short(c.data.sha256)}`],
    ['Engine', c.engine], ['Note', c.note]].filter(r => r[1]);
  return `<dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>${c.schema !== SCHEMA ? `<p class="muted small">Not a Vramnest card (${esc(c.schema || 'no schema')}).</p>` : ''}`;
}

// ---- check ------------------------------------------------------------------------------------------
async function lookup(hash, localCard) {
  const out = $('cout'); out.innerHTML = `<div class="fp"><small>Fingerprint (SHA-256)</small>${hash}</div>`;
  if (!C) { out.innerHTML += `<p class="muted small">Lookups start once the registry is on mainnet.</p>`; return; }
  out.innerHTML += `<p class="muted small">Looking it up on ${esc(NET.name)}…</p>`;
  try {
    const recs = await C.find(hash); out.querySelector('p:last-child').remove();
    if (!recs.length) { out.innerHTML += `<div class="hit"><h3><span class="tag">Not recorded</span></h3><p>Nobody has recorded this exact file. A file changed by even one byte has a different fingerprint.</p></div>`; return; }
    for (const r of recs) { const ok = (await sha256(r.cardText)) === r.card, same = localCard && localCard === r.card;
      out.innerHTML += `<div class="hit ok"><h3>${esc(r.name)} <span class="tag ok">Recorded</span>${same ? ' <span class="tag ok">Same card as yours</span>' : ''}${!ok ? ' <span class="tag no">Card hash mismatch</span>' : ''}</h3>
        <p>By ${link(addrUrl(r.publisher), short(r.publisher))} in block ${r.block.toLocaleString('en')} · ${link(txUrl(r.tx), 'transaction')}</p>${cardView(r.cardText)}</div>`; }
  } catch (e) { out.innerHTML += `<p class="muted small">Could not read the chain: ${esc(e.message)}</p>`; }
}
$('cfile').onchange = async e => { const f = e.target.files[0]; if (!f) return; $('cdrop').classList.add('has'); $('cdrop').querySelector('span').innerHTML = `<b>${esc(f.name)}</b>`;
  try { lookup(await hashFile(f, $('cout'))); } catch (er) { $('cout').innerHTML = `<p class="muted small">${esc(er.message)}</p>`; } };
$('hform').onsubmit = e => { e.preventDefault(); const h = $('hash').value.trim().toLowerCase(); if (!/^0x[0-9a-f]{64}$/.test(h)) { $('cout').innerHTML = '<p class="muted small">A fingerprint is 0x and 64 hex digits.</p>'; return; } lookup(h); };

// ---- record -----------------------------------------------------------------------------------------
function ready() {
  const parts = [];
  if (S.fileHash) parts.push(`<div class="fp"><small>File · ${esc(S.file.name)}</small>${S.fileHash}</div>`);
  if (S.card) parts.push(`<div class="fp"><small>Card · SHA-256 ${S.cardHash}</small></div>${cardView(S.card)}`);
  if (S.card && S.file) { try { const c = JSON.parse(S.card); if (c.file?.bytes && Number(c.file.bytes) !== S.file.size) parts.push(`<p class="muted small">Careful: the card says ${esc(Number(c.file.bytes).toLocaleString('en'))} bytes, this file has ${S.file.size.toLocaleString('en')}. Is it the card of another file?</p>`); } catch {} }
  $('rinfo').innerHTML = parts.join('');
  $('go').disabled = !(C && S.fileHash && S.card && S.account);
  $('conn').textContent = S.account ? short(S.account) : 'Connect wallet';
}
$('rfile').onchange = async e => { const f = e.target.files[0]; if (!f) return; S.file = f; S.fileHash = null; $('rdrop').classList.add('has'); $('rdrop').querySelector('span').innerHTML = `<b>${esc(f.name)}</b>`;
  try { S.fileHash = await hashFile(f, $('rinfo')); } catch (er) { $('rmsg').textContent = er.message; } ready(); };
$('rcard').onchange = async e => { const f = e.target.files[0]; if (!f) return; const text = await f.text(); if (text.length > 8192) { $('rmsg').textContent = 'A card can be at most 8,192 bytes.'; return; }
  S.card = text.replace(/\s+$/, ''); S.cardHash = await sha256(S.card); $('kdrop').classList.add('has'); $('kdrop').querySelector('span').innerHTML = `<b>${esc(f.name)}</b>`; ready(); };
$('conn').onclick = async () => { const list = wallets(); if (!list.length) { $('rmsg').innerHTML = 'No wallet found in this browser. Install one (Rabby, MetaMask, Coinbase Wallet), or record from a browser that has one.'; return; }
  try { S.wallet = list[0].provider; $('rmsg').textContent = `Connecting ${list[0].name}…`; S.account = await connect(S.wallet); $('rmsg').textContent = `Connected on ${NET.name}.`; ready(); }
  catch (e) { $('rmsg').textContent = e.code === 4001 ? 'You declined in the wallet.' : 'Could not connect: ' + (e.message || e); } };
$('go').onclick = async () => { $('go').disabled = true;
  try { let parent = null; try { const c = JSON.parse(S.card); if (/^0x[0-9a-f]{64}$/.test(c.base?.sha256 || '') && c.base.sha256 !== S.fileHash) parent = c.base.sha256; } catch {}
    const r = await record(S.wallet, S.account, { file: S.fileHash, parent, name: S.file.name.slice(0, 80), cardText: S.card }, t => $('rmsg').textContent = t);
    $('rmsg').innerHTML = `Recorded${r.block ? ' in block ' + r.block.toLocaleString('en') : ''}. ${link(txUrl(r.hash), 'See the transaction')}.`; latest(); dispatchEvent(new Event('recorded')); lookup(S.fileHash, S.cardHash);
  } catch (e) { $('rmsg').textContent = e.message; } finally { ready(); } };
// drag and drop highlight
for (const d of document.querySelectorAll('.drop')) { d.addEventListener('dragover', () => d.classList.add('over')); for (const ev of ['dragleave', 'drop']) d.addEventListener(ev, () => d.classList.remove('over')); }

// ---- latest -----------------------------------------------------------------------------------------
async function latest() {
  const body = $('latest');
  if (!C) { body.innerHTML = '<tr><td colspan="5" class="muted">The list fills once the registry is on mainnet.</td></tr>'; return; }
  try { const all = (await C.all()).reverse(), n = all.length; $('lmeta').textContent = `${n.toLocaleString('en')} record${n === 1 ? '' : 's'} so far`;
    if (!n) { body.innerHTML = '<tr><td colspan="5" class="muted">Nothing recorded yet. Be the first.</td></tr>'; return; }
    body.innerHTML = all.slice(0, 25).map(r => { let c = {}; try { c = JSON.parse(r.cardText); } catch {} const t = c.training;
      return `<tr><td><a href="?file=${r.file}">${esc(r.name)}</a><small><code>${short(r.file)}</code></small></td><td>${esc(c.base?.id || '·')}</td><td>${t ? esc(`${t.mode || ''} · ${t.steps} steps`) + (t.loss_after != null ? `<small>loss ${esc(t.loss_before)} → ${esc(t.loss_after)}</small>` : '') : '·'}</td><td>${link(addrUrl(r.publisher), short(r.publisher))}</td><td class="r">${link(txUrl(r.tx), r.block.toLocaleString('en'))}</td></tr>`; }).join('');
  } catch (e) { body.innerHTML = `<tr><td colspan="5" class="muted">Could not read the chain: ${esc(e.message)}</td></tr>`; }
}
latest();
const pre = (q => q && /^0x[0-9a-fA-F]{64}$/.test(q) ? q.toLowerCase() : null)(new URLSearchParams(location.search).get('file'));
if (pre) { $('hash').value = pre; lookup(pre); }
