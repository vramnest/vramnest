// Navigation, community links and the ticker box, shared by every page.
import { LINKS as L } from './links.js';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const here = location.pathname.replace(/index\.html$/, ''); $$('.links a').forEach(a => { if (a.getAttribute('href') === here) a.setAttribute('aria-current', 'page'); });
const menu = $('.menu'), links = $('.links'); if (menu) menu.onclick = () => { const o = links.classList.toggle('open'); menu.setAttribute('aria-expanded', o); };
for (const k of ['x', 'telegram', 'github']) $$(`[data-link="${k}"]`).forEach(a => { if (/^https:\/\//.test(L[k])) { a.href = L[k]; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.removeAttribute('aria-disabled'); a.removeAttribute('role'); a.removeAttribute('title'); } else if (a.tagName === 'A' && a.closest('.soc')) { a.setAttribute('role', 'link'); a.setAttribute('aria-disabled', 'true'); a.title = 'Opening soon'; } });
// ticker and contract address: links.js first, then the live row in Supabase (filled by the team at launch, used as typed).
// With only the CA filled, the ticker is read from the token contract (symbol()) on Robinhood Chain.
const SB = 'https://ioavpqkpjobqbcdpeuuo.supabase.co/rest/v1/launch?id=eq.1&select=ticker,ca,buy', SBK = 'sb_publishable_h-Xr7esQ7PpnJ7P8VOGCnQ_OmJFhX1w';
function showLaunch(ticker, ca, buy) {
  if (buy) $$('[data-buy]').forEach(a => { a.href = buy; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.removeAttribute('aria-disabled'); a.removeAttribute('role'); a.removeAttribute('title'); });
  if (ticker) $$('[data-ticker]').forEach(e => { e.textContent = ticker; e.classList.remove('soon'); });
  if (!ca) return;
  $$('[data-ca]').forEach(e => { e.textContent = ca.length > 20 ? ca.slice(0, 8) + '…' + ca.slice(-6) : ca; e.title = ca; e.classList.remove('soon'); });
  $$('[data-copy-ca]').forEach(b => { b.disabled = false; b.onclick = async () => { try { await navigator.clipboard.writeText(ca); b.textContent = 'Copied'; } catch { b.textContent = 'Select it'; $$('[data-ca]').forEach(e => e.textContent = ca); } setTimeout(() => b.textContent = 'Copy', 1800); }; });
}
async function symbolOf(ca) {
  const r = await fetch('https://rpc.mainnet.chain.robinhood.com', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: ca, data: '0x95d89b41' }, 'latest'] }) });
  const hex = ((await r.json()).result || '').slice(2); if (hex.length < 192) return '';
  const len = parseInt(hex.slice(64, 128), 16), bytes = (hex.slice(128, 128 + len * 2).match(/../g) || []).map(h => parseInt(h, 16));
  const sym = new TextDecoder().decode(new Uint8Array(bytes)).trim(); return sym ? '$' + sym.replace(/^\$/, '') : '';
}
showLaunch(L.ticker, L.ca);
if (document.querySelector('[data-ticker],[data-ca]')) fetch(SB, { headers: { apikey: SBK } }).then(r => r.ok ? r.json() : []).then(async ([row]) => {
  if (!row) return; const ca = (row.ca || '').trim() || L.ca; let ticker = (row.ticker || '').trim() || L.ticker;
  const buy = (row.buy || '').trim() || (ca ? 'https://www.ponsfamily.com/launchpad/' + ca : '');
  showLaunch(ticker, ca, buy);
  if (!ticker && ca) { try { ticker = await symbolOf(ca); showLaunch(ticker, ''); } catch {} }
}).catch(() => {});
$$('[data-copy]').forEach(b => b.onclick = async () => { const t = document.getElementById(b.dataset.copy).innerText; try { await navigator.clipboard.writeText(t); b.textContent = 'Copied'; } catch { b.textContent = 'Press Ctrl+C'; } setTimeout(() => b.textContent = 'Copy', 1600); });
