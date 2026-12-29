// Runs the graphics-card checks in headless Chrome, with no package to install: Chrome's DevTools protocol
// over Node's own WebSocket (Node 22+).
//   node tests/gpu/run.mjs [--soft] [--only grads,train,fail] [--out file.json]
// --soft uses SwiftShader, a graphics card made of software: right answers, no speed. CI has no real card.
// Chrome: CHROME=<path>, otherwise the usual place for this system.
import { spawn, execSync } from 'child_process'; import fs from 'fs'; import os from 'os'; import path from 'path'; import { serve } from './serve.mjs';
const a = process.argv.slice(2), soft = a.includes('--soft'), opt = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
const only = opt('--only') || 'grads,train,fail', outFile = opt('--out'), secs = +(opt('--timeout') || 1500);
if (typeof WebSocket === 'undefined') { console.error('needs Node 22 or later (WebSocket)'); process.exit(2); }
const chrome = process.env.CHROME || ({ win32: ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'], darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'] }[process.platform] || []).find(f => fs.existsSync(f)) || (() => { try { return execSync('command -v google-chrome || command -v chromium', { encoding: 'utf8', shell: '/bin/sh' }).trim(); } catch { return null; } })();
if (!chrome) { console.error('Chrome not found: set CHROME'); process.exit(2); }
const server = await serve(0), port = server.address().port, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vramnest-gpu-'));
const flags = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--enable-unsafe-webgpu',
  ...(soft ? ['--use-webgpu-adapter=swiftshader', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] : ['--enable-gpu', '--ignore-gpu-blocklist']),
  ...(process.env.CI && process.platform === 'linux' ? ['--no-sandbox'] : []), 'about:blank'];
const ch = spawn(chrome, flags, { stdio: ['ignore', 'ignore', 'pipe'] });
const ws = await new Promise((ok, no) => { let e = ''; ch.stderr.on('data', d => { e += d; const m = e.match(/DevTools listening on (ws:\S+)/); if (m) ok(m[1]); }); ch.on('exit', c => no(new Error('Chrome exited ' + c + ': ' + e.slice(-400)))); });
const sock = new WebSocket(ws); await new Promise(ok => sock.addEventListener('open', ok));
let id = 0; const wait = new Map(); sock.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } });
const send = (method, params = {}, sessionId) => new Promise(ok => { const i = ++id; wait.set(i, ok); sock.send(JSON.stringify({ id: i, method, params, sessionId })); });
const url = `http://127.0.0.1:${port}/tests/gpu/train.html?only=${only}${soft ? ',soft' : ''}`;
const { result: { targetId } } = await send('Target.createTarget', { url }), { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
let shown = 0, R = null; const t0 = Date.now();
while (Date.now() - t0 < secs * 1000) {
  const r = await send('Runtime.evaluate', { expression: 'JSON.stringify({ t: document.getElementById("out")?.textContent || "", r: window.__result || null })', returnByValue: true }, sessionId);
  const v = r.result?.result?.value ? JSON.parse(r.result.result.value) : { t: '' };
  if (v.t.length > shown) { process.stdout.write(v.t.slice(shown)); shown = v.t.length; }
  if (v.r) { R = v.r; break; } await new Promise(ok => setTimeout(ok, 1000));
}
sock.close(); ch.kill(); server.close(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
if (!R) { console.error('no result after', secs, 's'); process.exit(1); }
if (outFile) fs.writeFileSync(outFile, JSON.stringify(R, null, 1) + '\n');
const rows = [...(R.grads || []), ...(R.train || []), ...(R.fail ? [R.fail] : [])], bad = R.error || !rows.length || rows.some(x => !x.pass);
console.log(bad ? `FAIL ${R.error || rows.filter(x => !x.pass).length + ' of ' + rows.length}` : `${rows.length}/${rows.length} graphics-card checks pass`);
process.exit(bad ? 1 : 0);
