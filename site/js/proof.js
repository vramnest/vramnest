const P = await (await fetch('/data/proof.json')).json(), esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
document.getElementById('meta').textContent = `Last run ${P.date} on ${P.machine}.`;
document.getElementById('groups').innerHTML = P.groups.map(g => { const ok = g.rows.filter(r => r.pass).length;
  return `<section class="grp"><header><div><h2>${esc(g.title)}</h2><p>${esc(g.what)}</p></div><span class="score${ok < g.rows.length ? ' bad' : ''}">${ok} / ${g.rows.length}</span></header>
  <ul>${g.rows.map(r => `<li><b class="${r.pass ? 'pass' : 'fail'}">${r.pass ? 'PASS' : 'FAIL'}</b><span>${esc(r.text)}</span></li>`).join('')}</ul>${g.summary ? `<p class="sum">${esc(g.summary)}</p>` : ''}<div class="cmd run"><code>${esc(g.how)}</code></div></section>`; }).join('');
