// Records a hostile card (HTML and script in every field, wrong types) on a local chain that holds the registry
// at its mainnet address, then opens the home page, the registry page and its chip board in Chrome, reading that
// chain. Passes when no script runs, no element is injected and every page still shows the record.
//
// Needs: a local node (cd chain && npx hardhat node --port 8597), the site on http://localhost:6020 (node serve.js),
// Chrome, and puppeteer-core (npm i --no-save puppeteer-core, or set PUPPETEER_DIR to a folder that has it).
// Usage: node tests/hostile_card_check.mjs        Writes tests/hostile_result.json.
import fs from 'fs'; import path from 'path'; import { createRequire } from 'module'; import { fileURLToPath } from 'url';
import { REGISTRY, CHAIN, encodePublish, sha256 } from '../engine/registry.js';
const here = path.dirname(fileURLToPath(import.meta.url));
const NODE = process.env.HOSTILE_RPC || 'http://127.0.0.1:8597', SITE = process.env.SITE || 'http://localhost:6020';
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(f => fs.existsSync(f));
const puppeteer = createRequire(path.join(process.env.PUPPETEER_DIR || path.join(here, '..'), 'x.js'))('puppeteer-core');
let id = 0; const rpc = async (method, params = []) => { const j = await (await fetch(NODE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) })).json(); if (j.error) throw new Error(method + ': ' + j.error.message); return j.result; };

// 1. The registry's own runtime code at its mainnet address, and the chain moved past the block it was deployed in
const art = JSON.parse(fs.readFileSync(path.join(here, '..', 'chain', 'artifacts', 'contracts', 'VramnestRegistry.sol', 'VramnestRegistry.json')));
await rpc('hardhat_setCode', [REGISTRY.address, art.deployedBytecode]);
const now = parseInt(await rpc('eth_blockNumber'), 16); if (now < REGISTRY.fromBlock + 5) await rpc('hardhat_mine', ['0x' + (REGISTRY.fromBlock + 5 - now).toString(16)]);

// 2. A hostile record: markup and script in every place a card's text is shown, numbers that are not numbers
const X = '<img src=x onerror="window.__pwned=(window.__pwned||0)+1">', S = '<script>window.__pwned=99</script>';
const card = JSON.stringify({ schema: 'vramnest.card/1', base: { id: X, sha256: 12345 }, file: { name: X, weights: S, bytes: X }, data: { sha256: { x: 1 }, tokens: X },
  training: { mode: X, steps: X, lr: S, rank: X, loss_before: X, loss_after: S, loss_best: X }, engine: S, note: X });
const file = await sha256('hostile card check ' + Date.now());
const [from] = await rpc('eth_accounts');
const tx = await rpc('eth_sendTransaction', [{ from, to: REGISTRY.address, data: encodePublish(file, '0x' + '0'.repeat(64), X.slice(0, 80), card), gas: '0x' + (2e6).toString(16) }]);
const rc = await rpc('eth_getTransactionReceipt', [tx]); if (rc.status !== '0x1') throw new Error('publish failed');
console.log('hostile record in block', parseInt(rc.blockNumber, 16));

// 3. The pages, with every call to the mainnet RPC answered by the local chain
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new' });
const out = { date: new Date().toISOString().slice(0, 10), rows: [] };
try {
  for (const [name, url, wait] of [['Home page, latest records', '/', '#rh-list li'], ['Registry page, latest records', '/registry/', '#latest tr'], ['Registry page, chip board', '/registry/', '#pcb .chip'], ['Registry page, file lookup', `/registry/?file=${file}#check`, '#cout .hit']]) {
    const p = await browser.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message));
    await p.setRequestInterception(true);
    p.on('request', async q => { if (q.url().startsWith(CHAIN.rpc)) { if (q.method() === 'OPTIONS') return q.respond({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST' } });
      try { const r = await fetch(NODE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: q.postData() }); q.respond({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: await r.text() }); } catch { q.abort(); } } else q.continue(); });
    await p.goto(SITE + url, { waitUntil: 'domcontentloaded' }); await p.evaluate(() => scrollTo(0, document.body.scrollHeight));
    let shown = true; try { await p.waitForSelector(wait, { timeout: 30000 }); await new Promise(r => setTimeout(r, 1500)); } catch { shown = false; }
    const r = await p.evaluate(() => ({ pwned: window.__pwned || 0, injected: document.querySelectorAll('img[src="x"], script:not([src]):not([type="application/ld+json"]):not([type="importmap"])').length, text: document.body.innerText.includes('<img src=x') }));
    const pass = shown && r.pwned === 0 && r.injected === 0 && r.text && !errors.length;
    out.rows.push({ name, pass, shown, scripts_run: r.pwned, elements_injected: r.injected, markup_shown_as_text: r.text, errors });
    console.log(`${pass ? 'PASS' : 'FAIL'} ${name}: shown ${shown}, scripts run ${r.pwned}, injected ${r.injected}, shown as text ${r.text}${errors.length ? ', errors ' + errors.join('; ') : ''}`);
    await p.close(); }
} finally { await browser.close(); }
fs.writeFileSync(path.join(here, 'hostile_result.json'), JSON.stringify(out, null, 1));
const pass = out.rows.filter(r => r.pass).length; console.log(`${pass}/${out.rows.length} pages safe with a hostile card`); process.exit(pass === out.rows.length ? 0 : 1);
