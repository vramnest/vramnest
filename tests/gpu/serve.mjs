// Serves the repository with the headers that allow threads (SharedArrayBuffer), for the graphics-card
// checks. node tests/gpu/serve.mjs [port], then open /tests/gpu/train.html or /tests/gpu/bench.html.
import http from 'http'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm' };
export function serve(port = 6031) {
  return new Promise(ok => { const s = http.createServer((q, r) => {
    const f = path.normalize(path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)));
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404).end(); return; }
    r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp', 'cache-control': 'no-store' });
    fs.createReadStream(f).pipe(r);
  }); s.listen(port, '127.0.0.1', () => ok(s)); });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { const port = +(process.argv[2] || 6031); await serve(port); console.log(`gpu checks on http://localhost:${port}/tests/gpu/train.html`); }
