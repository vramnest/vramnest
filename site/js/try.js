// Playground page: talks to try-worker.js, draws the loss, keeps the before/after card.
import { zip } from './zip.js'; import { sha256 } from '/lib/engine/registry.js';
const $ = i => document.getElementById(i), W = new Worker('/js/try-worker.js', { type: 'module' });
const S = { src: 'nest', info: null, busy: false, steps: 150, mode: 'full', dev: 'cpu', curve: [], held: [], before: null, base: null, preset: null };
const PRESETS = { nest: [['recipes', 'Recipes', 'recipes.txt', 'Pancakes.'], ['lighthouse', 'Lighthouse log', 'lighthouse.txt', 'Tuesday. Fog'], ['own', 'My own text', null, 'Once upon a time']], chat: [['support', 'Help desk answers', 'support.jsonl', 'How do I reset my password?'], ['recipes', 'Recipes', 'recipes.txt', 'Pancakes.'], ['own', 'My own text', null, 'What can you do?']] };
const STEPS = { nest: [40, 80, 160], chat: [10, 30, 60] };
function seg(id, list, key) { const el = $(id); el.textContent = ''; for (const [v, t] of list) { const l = document.createElement('label'), i = document.createElement('input'); i.type = 'radio'; i.name = id; i.value = v; i.checked = S[key] == v; i.onchange = () => { S[key] = isNaN(+v) ? v : +v; eta(); }; l.append(i, t); el.append(l); } }
function setBusy(b) { S.busy = b; $('go').disabled = b || !S.info; $('write').disabled = b || !S.info; document.querySelectorAll('.dl button').forEach(x => x.disabled = b || !S.info || (x.dataset.x === 'peft' && !S.lora)); $('recgo').disabled = b || !S.info; document.querySelectorAll('.mdl input').forEach(x => x.disabled = b); }
function load(src) {
  S.src = src; S.info = null; S.lora = false; setBusy(true); $('load').textContent = src === 'nest' ? 'Loading Nest…' : 'Downloading SmolLM2 135M from Hugging Face…'; $('out').textContent = ''; $('ba').hidden = true; S.curve = []; S.held = []; draw();
  W.postMessage({ type: 'load', source: src === 'nest' ? 'nest' : 'hf', repo: src });
}
function presets() {
  const kind = S.info?.chat && S.src !== 'nest' ? 'chat' : 'nest', box = $('presets'); box.querySelectorAll('button').forEach(b => b.remove());
  for (const [k, label, file, prompt] of PRESETS[kind]) { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.setAttribute('aria-pressed', 'false');
    b.onclick = async () => { box.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); S.preset = { name: file || 'my-text.txt', prompt }; $('pr').value = prompt;
      $('txt').value = file ? await (await fetch('/data/samples/' + file)).text() : ''; if (!file) $('txt').focus(); count(); }; box.append(b); }
  box.querySelector('button').click();
  seg('steps', STEPS[kind].map(v => [v, String(v)]), 'steps'); S.steps = STEPS[kind][1]; seg('steps', STEPS[kind].map(v => [v, String(v)]), 'steps');
  S.mode = kind === 'chat' ? 'lora' : 'full'; seg('mode', [['full', 'Full'], ['lora', 'LoRA']], 'mode');
  const g = S.info?.gpu; $('where').hidden = $('devnote').hidden = !g;
  if (g) { S.dev = 'gpu'; seg('dev', [['gpu', 'Graphics card'], ['cpu', 'Processor']], 'dev'); $('devnote').textContent = `Fast mode: training runs on ${g.name} through WebGPU, then writing and the files are made on the processor. The card adds numbers in a different order, so results are very close to processor mode, not identical. If the card fails, training starts again on the processor.`; } else S.dev = 'cpu';
  $('prl').textContent = S.info?.chat && S.src !== 'nest' ? 'Ask a question' : 'Give it a start'; eta();
}
function count() { const n = $('txt').value.length; $('count').textContent = n ? `· ${n.toLocaleString('en')} characters` : ''; }
// seconds per step measured on a 2021 laptop (Ryzen 5 5600H; its integrated Radeon for fast mode)
function eta() { const per = (S.src === 'nest' ? 1.2 : 14) / (S.dev === 'gpu' ? (S.src === 'nest' ? 3 : 2) : 1); $('eta').textContent = S.info ? `about ${S.steps * per < 90 ? Math.round(S.steps * per / 10) * 10 + ' seconds' : Math.round(S.steps * per / 60) + ' min'} on a recent laptop` : ''; }
$('txt').oninput = () => { count(); S.preset = { name: /^\s*\{/.test($('txt').value) ? 'my-text.jsonl' : 'my-text.txt', prompt: $('pr').value }; document.querySelectorAll('#presets button').forEach(x => x.setAttribute('aria-pressed', 'false')); };
$('files').onchange = async e => { const fs = [...e.target.files]; if (!fs.length) return; let text = ''; for (const f of fs) text += (text ? '\n\n' : '') + await f.text(); $('txt').value = text; S.preset = { name: fs.length === 1 ? fs[0].name : 'files.txt', prompt: $('pr').value }; count(); };
document.querySelectorAll('.mdl input').forEach(i => i.onchange = () => load(i.value));
// training
$('go').onclick = () => { const text = $('txt').value.trim(); if (text.length < 200) { $('msg').textContent = 'Give it a little more text: a few paragraphs at least.'; return; }
  S.curve = []; S.held = []; draw(); setBusy(true); $('stop').hidden = false; $('msg').textContent = 'Preparing the text…';
  const prompt = $('pr').value || 'Once upon a time'; S.base = prompt; S.beforeId = 'before'; W.postMessage({ type: 'write', prompt, chat: chatMode(), max: 60, temperature: .7, seed: 3, id: 'before' });
  W.postMessage({ type: 'train', texts: [{ name: S.preset?.name || 'my-text.txt', text }], steps: S.steps, mode: S.mode, seq: S.src === 'nest' ? 64 : 96, batch: S.src === 'nest' ? 8 : 2, fast: S.dev === 'gpu' }); };
$('stop').onclick = () => { W.postMessage({ type: 'stop' }); $('msg').textContent = 'Stopping after this step…'; };
const chatMode = () => !!(S.info?.chat && S.src !== 'nest');
$('ask').onsubmit = e => { e.preventDefault(); if (S.busy) return; setBusy(true); $('out').textContent = ''; W.postMessage({ type: 'write', prompt: $('pr').value || ' ', chat: chatMode(), max: chatMode() ? 120 : 100, temperature: .7, seed: (Math.random() * 1e6) | 0, id: 'ask' }); };
document.querySelectorAll('.dl button').forEach(b => b.onclick = () => { setBusy(true); $('dlmsg').textContent = 'Writing the file…'; W.postMessage({ type: 'export', what: b.dataset.x }); });
$('recgo').onclick = () => { setBusy(true); $('dlmsg').textContent = 'Writing the file and its card…'; W.postMessage({ type: 'export', what: 'gguf-q8', record: true }); };
// Recording: the wallet module loads only when someone asks for it
async function recordPanel(name, bytes, cardText) {
  const P = $('recpanel'), fileHash = await sha256(new Uint8Array(bytes)), W8 = await import('./wallet.js'); let wallet = null, account = null;
  P.hidden = false; P.innerHTML = `<div class="fp"><small>Fingerprint of ${name}</small>${fileHash}</div><div class="row"><button class="btn" id="rc">Connect wallet</button><button class="btn p" id="rg" disabled>Record on ${W8.NET.name}</button></div><p class="muted small" id="rm" role="status">${W8.NET.address ? 'Keep the ZIP: the record is only useful to someone who has this exact file.' : 'The registry is not on mainnet yet. Keep the ZIP; you can record it on the registry page later.'}</p>`;
  const say = t => $('rm').textContent = t, sayHtml = h => $('rm').innerHTML = h; // say: plain text (error messages); sayHtml: only our own links
  $('rc').onclick = async () => { const list = W8.wallets(); if (!list.length) return sayHtml('No wallet found in this browser. You can record the file later on the <a href="/registry/">registry page</a>.');
    try { wallet = list[0].provider; account = await W8.connect(wallet); $('rc').textContent = W8.short(account); $('rg').disabled = !W8.NET.address; say('Connected.'); } catch (e) { say(e.code === 4001 ? 'You declined in the wallet.' : 'Could not connect: ' + e.message); } };
  $('rg').onclick = async () => { $('rg').disabled = true; let parent = null; try { parent = JSON.parse(cardText).base?.sha256 || null; } catch {}
    try { const r = await W8.record(wallet, account, { file: fileHash, parent, name, cardText }, say); const u = W8.txUrl(r.hash); sayHtml(`Recorded. ${u ? `<a href="${u}" target="_blank" rel="noopener">See the transaction</a> · ` : ''}<a href="/registry/?file=${fileHash}">Open in the registry</a>`); }
    catch (e) { say(e.message); $('rg').disabled = false; } };
}
function save(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
const MB = b => (b / 1e6).toFixed(b < 1e7 ? 1 : 0) + ' MB';
W.onmessage = ({ data: d }) => {
  if (d.type === 'progress') $('load').textContent = d.total > 1 ? `${d.what}: ${MB(d.got)} of ${MB(d.total)}` : d.what + '…';
  else if (d.type === 'loaded') { S.info = d; const k = d.kernels; $('load').textContent = `${d.name === 'nest' ? 'Nest' : 'SmolLM2 135M Instruct'} is ready: ${d.params.toLocaleString('en')} weights, ${d.layers} layers.`; $('kern').textContent = k.simd ? `WebAssembly SIMD · ${k.threads} thread${k.threads > 1 ? 's' : ''}` : 'Plain JavaScript (slower)'; setBusy(false); presets(); $('ask').requestSubmit(); }
  else if (d.type === 'started') $('msg').textContent = (d.fallback ? `Fast mode could not go on (${d.fallback}), so this runs on the processor. ` : '') + (d.where === 'webgpu' ? `On ${d.card}. ` : '') + `Learning from ${d.tokens.toLocaleString('en')} tokens in ${d.windows} pieces (${d.held} held back to check it), ${d.trained.toLocaleString('en')} weights changing. Held-out loss before: ${d.before.toFixed(3)}.`;
  else if (d.type === 'step') { S.curve.push([d.s, d.loss]); if (d.held != null) S.held.push([d.s, d.held]); draw(d.steps); $('eta').textContent = `step ${d.s} of ${d.steps} · ${Math.round(d.seconds)} s`; }
  else if (d.type === 'trained') { S.lora = d.mode === 'lora'; $('stop').hidden = true; $('msg').textContent = `${d.stopped ? 'Stopped. ' : ''}Held-out loss: ${d.before.toFixed(2)} before, ${d.best.toFixed(2)} at best (step ${d.bestStep}), ${d.final.toFixed(2)} at the end. The last weights are kept. ${Math.round(d.seconds)} seconds${d.where === 'webgpu' ? ' on the graphics card' : ''}.`;
    W.postMessage({ type: 'write', prompt: S.base, chat: chatMode(), max: 60, temperature: .7, seed: 3, id: 'after' }); }
  else if (d.type === 'text') { if (d.id === 'ask') $('out').textContent = (chatMode() ? '' : $('pr').value) + d.text; }
  else if (d.type === 'wrote') {
    if (d.id === 'ask') { $('out').textContent = (chatMode() ? '' : $('pr').value) + d.text; setBusy(false); $('dlmsg').textContent = `${d.tokens} tokens in ${d.seconds.toFixed(1)} s (${(d.tokens / Math.max(d.seconds, .01)).toFixed(1)} tokens per second).`; }
    if (d.id === 'before') S.before = d.text;
    if (d.id === 'after') { $('b0').textContent = (chatMode() ? '' : S.base) + S.before; $('b1').textContent = (chatMode() ? '' : S.base) + d.text; $('bainfo').textContent = `Same start, same random seed. Only the training changed.`; $('ba').hidden = false; $('out').textContent = (chatMode() ? '' : S.base) + d.text; setBusy(false); }
  }
  else if (d.type === 'file') { const files = [{ name: d.name, bytes: new Uint8Array(d.bytes) }]; if (d.extra) files.push({ name: d.extra.name, bytes: new TextEncoder().encode(d.extra.text) }); if (d.card) files.push({ name: d.name + '.card.json', bytes: new TextEncoder().encode(d.card) }); if (d.record) recordPanel(d.name, d.bytes, d.card).catch(e => { $('dlmsg').textContent = 'Could not prepare the record: ' + e.message; }); save(zip(files), d.name.replace(/\.gguf$/, '') + '.zip'); $('dlmsg').textContent = `${d.name}: ${MB(d.bytes.byteLength)}, saved as a ZIP with its Modelfile and training card.`; setBusy(false); }
  else if (d.type === 'files') { save(zip(d.files.map(f => ({ name: `${d.folder}/${f.name}`, bytes: new Uint8Array(f.bytes) }))), d.folder + '.zip'); $('dlmsg').textContent = `${d.folder}: ${d.files.length} files, ${MB(d.files.reduce((s, f) => s + f.bytes.byteLength, 0))}.`; setBusy(false); }
  else if (d.type === 'reset') setBusy(false);
  else if (d.type === 'error') { setBusy(false); $('stop').hidden = true; const t = d.during === 'load' ? 'load' : d.during === 'export' ? 'dlmsg' : 'msg'; $(t).textContent = 'Something went wrong: ' + d.message; if (d.during === 'load') { $('go').disabled = $('write').disabled = true; } }
};
W.onerror = e => { $('load').textContent = 'The engine could not start in this browser: ' + (e.message || 'unknown error'); };
function draw(total) {
  const c = $('loss'), r = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight; c.width = w * r; c.height = h * r; const x = c.getContext('2d'); x.scale(r, r); x.clearRect(0, 0, w, h);
  const all = [...S.curve, ...S.held].map(p => p[1]); x.font = '13px Ins, sans-serif'; x.fillStyle = '#a9aebb';
  if (!all.length) { x.fillText('The loss appears here while it trains. Lower is better.', 8, h / 2); return; }
  const n = total || S.curve.at(-1)[0], hi = Math.max(...all) * 1.05, lo = Math.max(0, Math.min(...all) * .9), X = s => 34 + (w - 44) * (s / n), Y = v => 8 + (h - 30) * (1 - (v - lo) / (hi - lo || 1));
  x.strokeStyle = '#31343d'; x.lineWidth = 1; for (const v of [lo, (lo + hi) / 2, hi]) { x.beginPath(); x.moveTo(34, Y(v)); x.lineTo(w - 8, Y(v)); x.stroke(); x.fillText(v.toFixed(1), 2, Y(v) + 4); }
  x.fillText('step ' + n, w - 60, h - 4);
  for (const [pts, col] of [[S.curve, '#6b97ff'], [S.held, '#f2c46d']]) { if (!pts.length) continue; x.strokeStyle = col; x.lineWidth = 2; x.beginPath(); pts.forEach(([s, v], i) => i ? x.lineTo(X(s), Y(v)) : x.moveTo(X(s), Y(v))); x.stroke(); }
}
addEventListener('resize', () => draw());
draw(); load('nest');
