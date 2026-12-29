// Runs bench-worker.js and shows what it prints; the result is kept in window.__bench.
const out = document.getElementById('out'); out.textContent = '';
const w = new Worker(new URL('./bench-worker.js', import.meta.url), { type: 'module' });
w.onmessage = e => { if (e.data.log !== undefined) out.textContent += e.data.log + '\n'; if (e.data.done) window.__bench = e.data.done; };
w.onerror = e => { out.textContent += 'error: ' + e.message + '\n'; window.__bench = { error: e.message }; };
