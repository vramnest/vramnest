// The board on the registry page: every recorded file as a chip, joined to the model it was trained from. Read from Robinhood Chain.
import { client } from '/lib/engine/registry.js';
import { NET } from './wallet.js';
const box = document.getElementById('pcb'), put = (k, v) => { document.querySelector(`#held [data-b="${k}"]`).textContent = v; };
const OURS = '0x8f247405bf2e352c2712a325db471b0a01433e4a', MAX = 60; // the wallet that deployed the registry and recorded Nest
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
let last = null;

/** Records → chips in columns (generation) and rows. Anyone can write a record, so a loop of parents must not hang the page. */
export function layout(records) {
  const files = new Map(); for (const r of records) { const f = files.get(r.file); if (f) f.by.add(r.publisher); else files.set(r.file, { ...r, by: new Set([r.publisher]), kids: [] }); }
  const all = [...files.values()].slice(-MAX), here = new Map(all.map(f => [f.file, f])), roots = [], seen = new Set(), out = []; let row = 0;
  for (const f of all) { const p = here.get(f.parent); if (p && p !== f) p.kids.push(f); else roots.push(f); }
  const place = (f, col) => { if (seen.has(f)) return null; seen.add(f); f.col = col; const rows = f.kids.map(k => place(k, col + 1)).filter(y => y !== null); f.row = rows.length ? (rows[0] + rows.at(-1)) / 2 : row++; out.push(f); return f.row; };
  for (const f of [...roots, ...all]) place(f, 0);
  return { chips: out, rows: row, cols: Math.max(0, ...out.map(f => f.col)) + 1, total: files.size };
}
function draw(records) {
  last = records; const { chips, rows, cols, total } = layout(records), small = box.clientWidth < 640, room = box.clientWidth - (small ? 32 : 52), H = 96, GX = small ? 44 : 72, GY = 34, n = Math.max(cols + 1, Math.min(4, Math.floor((room + GX) / (260 + GX)))), W = Math.max(212, Math.min(280, Math.floor((room - GX * (n - 1)) / n) - 1)), h = Math.max(rows, 2);
  const inn = el('div', 'in'), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), X = c => c * (W + GX), Y = r => r * (H + GY); inn.style.width = X(n) - GX + 'px'; inn.style.height = Y(h) - GY + 'px'; svg.setAttribute('width', X(n) - GX); svg.setAttribute('height', Y(h) - GY); svg.setAttribute('aria-hidden', 'true'); inn.append(svg);
  const add = (tag, a) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in a) e.setAttribute(k, a[k]); svg.append(e); }, spot = (e, c, r) => { Object.assign(e.style, { left: X(c) + 'px', top: Y(r) + 'px', width: W + 'px', height: H + 'px' }); inn.append(e); };
  const used = new Set();
  for (const f of chips) { let c = {}; try { c = JSON.parse(f.cardText) || {}; } catch {} const t = c.training, a = el('a', 'chip'); a.href = '?file=' + f.file + '#check'; a.append(el('b', '', String(f.name).split(' · ').pop().replace(/^vramnest\/nest model\.safetensors$/, 'Nest')), el('span', '', t ? `${t.mode === 'lora' ? 'LoRA' : t.mode === 'full' ? 'Full training' : t.mode || 'Training'} · ${Number(t.steps).toLocaleString('en')} steps` : c.base?.id || 'No training in the card'), el('span', '', t?.loss_after != null ? `Loss ${t.loss_before} → ${t.loss_after}` : `Block ${f.block.toLocaleString('en')}`), el('i')); a.title = f.name + (f.by.size > 1 ? `, recorded by ${f.by.size} wallets` : ''); spot(a, f.col, f.row); used.add(f.col + ':' + Math.floor(f.row)).add(f.col + ':' + Math.ceil(f.row));
    for (const k of f.kids) if (k.col === f.col + 1) { const x1 = X(f.col) + W, x2 = X(k.col), y1 = Y(f.row) + H / 2, y2 = Y(k.row) + H / 2, m = (x1 + x2) / 2, d = Math.min(14, Math.abs(y2 - y1) / 2) * Math.sign(y2 - y1); add('path', { d: `M${x1} ${y1}H${m - Math.abs(d)}L${m} ${y1 + d}V${y2 - d}L${m + Math.abs(d)} ${y2}H${x2}` }); add('circle', { cx: x1 + 4, cy: y1, r: 4 }); add('circle', { cx: x2 - 4, cy: y2, r: 4 }); } }
  let first = true; for (let c = cols; c < n; c++) for (let r = 0; r < Math.min(h, 3); r++) if (!used.has(c + ':' + r)) { const e = el(first ? 'a' : 'div', 'chip free'); if (first) { e.href = '#rec'; e.append(el('b', '', 'Free socket'), el('span', '', 'Record your model')); first = false; } else e.setAttribute('aria-hidden', 'true'); spot(e, c, r); }
  box.replaceChildren(inn); const ours = new Set(records.filter(r => r.publisher.toLowerCase() === OURS).map(r => r.file)).size;
  put('files', total.toLocaleString('en') + (total > MAX ? `, newest ${MAX} shown` : '')); put('ours', ours === total ? `All ${total} so far` : `${ours} of ${total}`);
}
const say = t => { document.getElementById('bsay').textContent = t; }, eth = v => put('eth', Number(BigInt(v)) / 1e18 + ' ETH');
async function read() {
  if (!NET.address) { box.replaceChildren(el('p', 'muted', 'The board fills once the registry is on mainnet.')); return; }
  const C = client({ rpc: NET.rpc, address: NET.address, fromBlock: NET.fromBlock });
  try { const [all, wei] = await Promise.all([C.all(), C.call('eth_getBalance', [NET.address, 'latest'])]); draw(all); eth(wei); say('Read from ' + NET.name + ' just now.'); }
  catch { // no answer: the dated copy that came with the site, and say so
    try { const d = await (await fetch('/data/records.json')).json(); draw(d.records); eth(d.wei); say('The chain could not be read from here, so this is our copy from ' + new Date(d.read).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) + '.'); }
    catch { box.replaceChildren(el('p', 'muted', 'The chain could not be read just now. Reload the page to try again.')); }
  }
}
read(); addEventListener('recorded', read);
let w = box.clientWidth; addEventListener('resize', () => { if (last && box.clientWidth !== w) { w = box.clientWidth; draw(last); } });
