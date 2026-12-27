// Navigation, community links and the ticker box, shared by every page.
import { LINKS as L } from './links.js';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const here = location.pathname.replace(/index\.html$/, ''); $$('.links a').forEach(a => { if (a.getAttribute('href') === here) a.setAttribute('aria-current', 'page'); });
const menu = $('.menu'), links = $('.links'); if (menu) menu.onclick = () => { const o = links.classList.toggle('open'); menu.setAttribute('aria-expanded', o); };
for (const k of ['x', 'telegram', 'github']) $$(`[data-link="${k}"]`).forEach(a => { if (/^https:\/\//.test(L[k])) { a.href = L[k]; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.removeAttribute('aria-disabled'); a.removeAttribute('role'); a.removeAttribute('title'); } else if (a.tagName === 'A' && a.closest('.soc')) { a.setAttribute('role', 'link'); a.setAttribute('aria-disabled', 'true'); a.title = 'Opening soon'; } });
$$('[data-ticker]').forEach(e => { if (L.ticker) { e.textContent = L.ticker; e.classList.remove('soon'); } });
const okCa = /^0x[0-9a-fA-F]{40}$/.test(L.ca);
$$('[data-ca]').forEach(e => { if (okCa) { e.textContent = L.ca.slice(0, 8) + '…' + L.ca.slice(-6); e.title = L.ca; e.classList.remove('soon'); } });
$$('[data-copy-ca]').forEach(b => { if (!okCa) return; b.disabled = false; b.onclick = async () => { try { await navigator.clipboard.writeText(L.ca); b.textContent = 'Copied'; } catch { b.textContent = 'Select it'; $$('[data-ca]').forEach(e => e.textContent = L.ca); } setTimeout(() => b.textContent = 'Copy', 1800); }; });
$$('[data-copy]').forEach(b => b.onclick = async () => { const t = document.getElementById(b.dataset.copy).innerText; try { await navigator.clipboard.writeText(t); b.textContent = 'Copied'; } catch { b.textContent = 'Press Ctrl+C'; } setTimeout(() => b.textContent = 'Copy', 1600); });
