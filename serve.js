// Local preview of the site. Serves site/, with /engine/ mapped to the engine source, and the two headers
// that let the playground use SharedArrayBuffer (threads) in the browser.
import http from 'http'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const root = path.dirname(fileURLToPath(import.meta.url)), port = +(process.argv[2] || process.env.PORT || 6020);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.safetensors': 'application/octet-stream', '.gguf': 'application/octet-stream', '.zip': 'application/zip', '.xml': 'application/xml', '.ico': 'image/x-icon' };
http.createServer((q, s) => {
  let u = decodeURIComponent(new URL(q.url, 'http://x').pathname); const base = u.startsWith('/lib/engine/') ? root : path.join(root, 'site'); if (u.startsWith('/lib/engine/')) u = u.slice(4);
  let f = path.normalize(path.join(base, u)); if (!f.startsWith(base)) { s.writeHead(403).end(); return; }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) { if (!u.endsWith('/')) { s.writeHead(301, { location: u + '/' }).end(); return; } f = path.join(f, 'index.html'); }
  const h = { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
  if (!fs.existsSync(f)) { const nf = path.join(root, 'site/404.html'); s.writeHead(404, { ...h, 'content-type': types['.html'] }); fs.existsSync(nf) ? fs.createReadStream(nf).pipe(s) : s.end('Not found'); return; }
  s.writeHead(200, { ...h, 'content-type': types[path.extname(f)] || 'application/octet-stream', 'content-length': fs.statSync(f).size }); fs.createReadStream(f).pipe(s);
}).listen(port, () => console.log(`Vramnest site on http://localhost:${port}`));
