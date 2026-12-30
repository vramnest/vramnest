// Home: the 3D card shows how much of its memory the chosen model needs, from the model's own config.
import { plan } from '/lib/engine/plan.js';
const $ = i => document.getElementById(i), models = await (await fetch('/data/models.json')).json();
const S = { model: 'Qwen/Qwen2.5-1.5B-Instruct', mode: 'lora', bits: 16, card: 8 }; let open = true, kit = null, hot = -1, need = 0;
for (const m of models) $('model').append(new Option(`${m.name.split('/')[1]} · ${(m.params / 1e9).toFixed(m.params < 1e9 ? 2 : 1)}B`, m.name, false, m.name === S.model));
$('model').onchange = e => { S.model = e.target.value; upd(); };
const opts = { mode: [['run', 'Run'], ['lora', 'LoRA'], ['full', 'Full train']], bits: [[32, '32'], [16, '16'], [8, '8'], [4, '4']], card: [4, 6, 8, 12, 16, 24].map(v => [v, String(v)]) };
for (const k in opts) for (const [v, t] of opts[k]) { const l = document.createElement('label'), i = document.createElement('input'); i.type = 'radio'; i.name = k; i.value = v; i.checked = S[k] === v; i.onchange = () => { S[k] = v; upd(); }; l.append(i, t); $(k).append(l); }
const gb = v => v.toFixed(v < 10 ? 1 : 0);
function tip() { $('tip').textContent = hot < 0 ? 'Each chip is 1 GB' : hot >= S.card ? 'Not on this card' : need > S.card ? `Chip ${hot + 1}: full, and still short` : hot < Math.floor(need) ? `Chip ${hot + 1}: full` : hot < need ? `Chip ${hot + 1}: ${Math.round((need - hot) * 100)}% used` : `Chip ${hot + 1}: free`; }
function upd() {
  const m = models.find(x => x.name === S.model); document.querySelectorAll('#bits input').forEach(i => { i.disabled = S.mode === 'full' && +i.value < 16; });
  if (S.mode === 'full' && S.bits < 16) { S.bits = 16; document.querySelector('#bits input[value="16"]').checked = true; }
  const p = plan(m.config, { bits: S.bits, mode: S.mode, ctx: 4096, seq: 512 }); need = p.total; const left = S.card - need, ok = left > 0;
  $('gb').textContent = gb(need) + ' GB'; document.querySelector('.res').classList.toggle('no', !ok);
  const what = S.mode === 'run' ? 'Running it with a 4,096-token context' : S.mode === 'lora' ? 'LoRA training on 512-token pieces' : 'Full training on 512-token pieces';
  $('say').textContent = ok ? `${what} fits, with ${gb(left)} GB to spare.` : `${what} needs ${gb(-left)} GB more than this card has.${S.mode !== 'run' && S.bits > 4 && S.mode !== 'full' ? ' Try fewer bits.' : S.mode === 'full' ? ' Try LoRA.' : ' Try a smaller model.'}`;
  kit?.chips.forEach((c, i) => { c.ton = i < S.card ? 1 : 0; c.tv = i < S.card ? Math.max(0, Math.min(1, need - i)) : 0; c.bad = !ok; }); tip();
}
$('lid').onclick = () => { open = !open; $('lid').setAttribute('aria-pressed', open); $('lid').textContent = open ? 'Close the card' : 'Open the card'; };
// The planner above works without 3D. three.js (about 690 KB) is fetched once the page has painted and is idle,
// and the scene is built in small steps so the page stays responsive while it loads.
const later = () => new Promise(r => setTimeout(r, 0));
async function scene() {
 try {
  const [{ studio, orbit, calm, T }, { card }] = await Promise.all([import('../lib/studio.js'), import('./card.js')]); await later();
  const st = studio($('c'), { fov: 24, bg: 0x191b20, boxes: [[-7, 5, 6, 3, 9, 0xffffff, 6], [7, 6, 3, 5, 5, 0xcfdcff, 5], [0, -6, 6, 10, 2, 0x9fb4e8, 2], [2, 9, -2, 9, 3, 0xffffff, 5], [8, -1, 7, 1.5, 8, 0xffffff, 4]] }), { S: sc, cam } = st; await later(); const sun = new T.DirectionalLight(0xffffff, 2.2);
  sun.position.set(-5, 8, 11); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8 }); sun.shadow.radius = 4; sun.shadow.normalBias = .02; sc.add(sun);
  kit = card(); sc.add(kit.g); sc.environmentIntensity = 1.5; const fr = new T.DirectionalLight(0xdfe8ff, 1.5); fr.position.set(6, 2, 12); sc.add(fr); upd(); await later();
  const cv = $('c'), o = orbit(cv, { yaw: .5, pitch: .22, lo: -.7, hi: 1 }), ray = new T.Raycaster(), q = new T.Vector2(), blue = new T.Color(0x6b97ff), red = new T.Color(0xff6f64);
  const hit = e => { const r = cv.getBoundingClientRect(); q.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); ray.setFromCamera(q, cam); return ray.intersectObjects([...kit.chips.map(c => c.m), kit.cool, kit.die], true)[0]?.object; };
  cv.addEventListener('pointermove', e => { if (o.held && o.moved > 6) return; const h = hit(e), i = h?.userData.i ?? -1; cv.style.cursor = h ? 'pointer' : 'grab'; if (i !== hot) { hot = i; tip(); } });
  cv.addEventListener('pointerleave', () => { hot = -1; tip(); }); cv.addEventListener('pointerup', e => { if (o.moved > 6) return; const h = hit(e); if (h && h.userData.i == null) $('lid').click(); else if (h) { hot = h.userData.i; tip(); } });
  await later(); await st.R.compileAsync(sc, cam); await later(); // shaders compile in the background where the browser can
  let k = 0, sp = 0;
  st.run((dt, t) => { o.step(dt); k += ((open ? 1 : 0) - k) * (1 - Math.exp(-dt * 3.2)); const e = k * k * (3 - 2 * k), lift = Math.sin(Math.min(1, e) * Math.PI);
    kit.cool.position.set(0, e * 4.65, lift * 1.5 + e * .25); kit.cool.rotation.x = -lift * .12; kit.g.position.y = -e * 2.32; sp += ((calm ? 0 : 2.2) - sp) * (1 - Math.exp(-dt * 1.5)); kit.fans.forEach(f => f.rotation.z -= sp * dt);
    const y = o.yaw + (calm ? 0 : Math.sin(t * .25) * .05), p = o.pitch, A = st.W / st.H, H = 5.6 + e * 4.4, W = 9.6, f = Math.tan(cam.fov * Math.PI / 360), d = Math.max(H / 2 / f, W / 2 / f / A) * 1.13;
    cam.position.set(Math.sin(y) * Math.cos(p) * d, Math.sin(p) * d, Math.cos(y) * Math.cos(p) * d); cam.lookAt(0, 0, .2); const s = 1 - Math.exp(-dt * 7);
    kit.chips.forEach((c, i) => { c.on += (c.ton - c.on) * s; c.v += (c.tv - c.v) * (1 - Math.exp(-dt * (9 - i * .2))); c.m.visible = c.on > .02; c.m.scale.setScalar(Math.max(.01, c.on)); c.m.position.z = .14 + (1 - c.on) * .8 + (i === hot ? .1 : 0); c.f.visible = c.v > .01 && c.on > .5; c.f.scale.set(.46, .58 * c.v, 1); c.f.position.set(c.x, c.y - .29 * (1 - c.v), c.m.position.z + .078); c.f.material.color.lerp(c.bad ? red : blue, s); }); });
  $('c').classList.add('on');
 } catch (e) { console.warn('3D is off:', e.message); $('tip').textContent = ''; }
}
upd();
const go = () => (window.requestIdleCallback || setTimeout)(() => scene(), { timeout: 2500 });
// On phones and tablets a picture of the card stands in until the visitor touches, scrolls or types:
// building the 3D scene costs seconds of processor time there, and the planner works without it.
if (matchMedia('(max-width: 1000px)').matches) {
  $('c').classList.add('poster'); let started = false;
  const start = () => { if (started) return; started = true; for (const e of ['pointerdown', 'touchstart', 'scroll', 'keydown', 'wheel']) removeEventListener(e, start); go(); };
  for (const e of ['pointerdown', 'touchstart', 'scroll', 'keydown', 'wheel']) addEventListener(e, start, { passive: true, once: true });
} else if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true });

// Latest registry records, read straight from Robinhood Chain once the page is idle
async function records() {
  const list = $('rh-list'); if (!list) return;
  try { const { client } = await import('/lib/engine/registry.js'), all = (await client().all()).reverse(), esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    $('rh-n').textContent = all.length.toLocaleString('en');
    list.innerHTML = all.slice(0, 4).map(r => { let c = {}; try { c = JSON.parse(r.cardText); } catch {} const t = c.training;
      return `<li><a href="/registry/?file=${r.file}">${esc(r.name)}</a><em>#${r.block.toLocaleString('en')}</em><i>${esc(c.base?.id || '')}${t ? ` · ${esc(t.mode || '')} ${esc(t.steps)} steps${t.loss_after != null ? ` · loss ${esc(t.loss_before)} → ${esc(t.loss_after)}` : ''}` : ''}</i></li>`; }).join('') || '<li class="muted">Nothing recorded yet.</li>';
  } catch { list.innerHTML = '<li class="muted">The chain could not be read just now. <a href="/registry/">Open the registry</a>.</li>'; }
}
(window.requestIdleCallback || setTimeout)(records, { timeout: 3000 });

// Hero: Nest writes in this tab. The engine and the 5 MB model load only on the first click.
{
  let W = null, ready = false, wait = null; const form = $('hask'), out = $('hout'), note = $('hnote'), go = $('hgo'), pr = $('hpr');
  const busy = b => { go.disabled = b; go.textContent = b ? '…' : 'Write'; };
  const write = () => { const start = pr.value.trim() || pr.placeholder; wait = start; out.textContent = start; W.postMessage({ type: 'write', prompt: start, chat: false, max: 70, temperature: .7, seed: (Math.random() * 1e6) | 0, id: 'hero' }); };
  form.onsubmit = e => {
    e.preventDefault(); if (go.disabled) return; busy(true);
    if (ready) return write();
    out.textContent = 'Loading Nest into this tab…';
    W = new Worker('/js/try-worker.js', { type: 'module' });
    W.onmessage = ({ data: d }) => {
      if (d.type === 'progress') out.textContent = d.total > 1 ? `Loading Nest: ${(d.got / 1e6).toFixed(1)} of ${(d.total / 1e6).toFixed(1)} MB` : 'Loading Nest…';
      else if (d.type === 'loaded') { ready = true; write(); }
      else if (d.type === 'text' && d.id === 'hero') out.textContent = wait + d.text;
      else if (d.type === 'wrote' && d.id === 'hero') { out.textContent = wait + d.text; busy(false); note.innerHTML = `${d.tokens} tokens in ${d.seconds.toFixed(1)} s, written by Nest in this tab. It only knows children's stories, so far. <a href="/try/">Teach it your own text</a>.`; }
      else if (d.type === 'error') { out.textContent = 'Something went wrong: ' + d.message; busy(false); }
    };
    W.onerror = ev => { out.textContent = 'The engine could not start in this browser: ' + (ev.message || 'unknown error'); busy(false); };
    W.postMessage({ type: 'load', source: 'nest' });
  };
}
