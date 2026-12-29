// Serves the repository on http://localhost:6031 with the headers that allow threads (SharedArrayBuffer),
// for the graphics-card checks: open /tests/gpu/bench.html in a browser with WebGPU.
import http from 'http'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), port = +(process.argv[2] || 6031);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm' };
http.createServer((q, s) => {
  const f = path.normalize(path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404).end(); return; }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp', 'cache-control': 'no-store' });
  fs.createReadStream(f).pipe(s);
}).listen(port, '127.0.0.1', () => console.log(`gpu checks on http://localhost:${port}/tests/gpu/bench.html`));
