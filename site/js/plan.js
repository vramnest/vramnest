import { plan } from '/lib/engine/plan.js';
const $ = i => document.getElementById(i), models = await (await fetch('/data/models.json')).json(), f = v => v < 10 ? v.toFixed(2) : v.toFixed(1);
function draw() {
  const mode = $('mode').value, card = +$('card').value; let bits = +$('bits').value;
  [...$('bits').options].forEach(o => o.disabled = mode === 'full' && +o.value < 16); if (mode === 'full' && bits < 16) { bits = 16; $('bits').value = '16'; }
  $('ctxl').hidden = mode !== 'run'; $('seql').hidden = mode === 'run'; $('workh').textContent = mode === 'run' ? 'KV cache' : 'Activations';
  $('t').tBodies[0].innerHTML = models.map(m => { const p = plan(m.config, { bits, mode, ctx: +$('ctx').value, seq: +$('seq').value }), ok = p.total < card, pct = Math.min(100, p.total / card * 100);
    return `<tr><td>${m.name.split('/')[1]}<small>${m.name.split('/')[0]} · ${m.config.model_type}</small></td><td class="r">${(m.params / 1e9).toFixed(2)} B</td><td class="r">${f(p.weights)} GB</td><td class="r">${f(p.work)} GB</td><td class="r">${p.optimizer != null ? f(p.optimizer) + ' GB' : '·'}</td><td class="r"><b>${f(p.total)} GB</b></td><td><div class="bar${ok ? '' : ' no'}"><i><b style="width:${pct}%"></b></i><span>${ok ? `${f(card - p.total)} GB free` : `${f(p.total - card)} GB short`}</span></div></td></tr>`; }).join('');
}
$('ctl').onchange = draw; draw();
