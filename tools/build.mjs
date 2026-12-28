// Builds the downloads (npm package, ZIP, checksums) into site/download/, then dist/ for Cloudflare Pages:
// the site, the engine at /lib/engine/, and the headers that allow threads in the playground.
import fs from 'fs'; import path from 'path'; import crypto from 'crypto'; import { execSync } from 'child_process';
const v = JSON.parse(fs.readFileSync('package.json')).version, dl = 'site/download'; fs.mkdirSync(dl, { recursive: true });
execSync('node tools/pages.mjs', { stdio: 'inherit' });
// A released version is frozen: once v<version> is tagged, the site serves exactly the files attached to the
// GitHub release (kept in release/), never a fresh pack, so both places give the same bytes and checksums.
const tagged = execSync(`git tag -l v${v}`, { encoding: 'utf8' }).trim() !== '', frozen = ['tgz', 'zip'].map(e => `release/vramnest-${v}.${e}`);
for (const f of fs.readdirSync(dl)) if (/^vramnest-/.test(f)) fs.rmSync(path.join(dl, f));
if (tagged && !process.argv.includes('--repack')) {
  if (!frozen.every(f => fs.existsSync(f))) throw new Error(`v${v} is released: put its GitHub release files in release/ (or bump the version)`);
  for (const f of frozen) fs.copyFileSync(f, path.join(dl, path.basename(f))); console.log(`v${v} is released: using the files from release/`);
} else {
execSync(`npm pack --pack-destination ${dl}`, { stdio: 'inherit', shell: true });
const { zip } = await import('../site/js/zip.js'), list = [];
const walk = d => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); fs.statSync(p).isDirectory() ? walk(p) : list.push(p.replace(/\\/g, '/')); } };
for (const d of ['cli', 'engine', 'site/models/nest']) walk(d); list.push('README.md', 'LICENSE', 'package.json');
const blob = zip(list.map(f => ({ name: `vramnest-${v}/${f}`, bytes: new Uint8Array(fs.readFileSync(f)) })));
fs.writeFileSync(`${dl}/vramnest-${v}.zip`, Buffer.from(await blob.arrayBuffer()));
}
const sums = fs.readdirSync(dl).filter(f => /^vramnest-.*\.(zip|tgz)$/.test(f)).map(f => `${crypto.createHash('sha256').update(fs.readFileSync(path.join(dl, f))).digest('hex')}  ${f}`);
fs.writeFileSync(`${dl}/SHA256SUMS.txt`, sums.join('\n') + '\n'); console.log(sums.join('\n'));
fs.rmSync('dist', { recursive: true, force: true }); fs.cpSync('site', 'dist', { recursive: true }); fs.cpSync('engine', 'dist/lib/engine', { recursive: true, filter: s => !/\.ts$/.test(s) });
// Content Security Policy: scripts only from this site (plus the hashes of the inline import maps and Cloudflare's
// analytics beacon), WebAssembly allowed, no inline event handlers. Records on the chain are written by anyone, so a
// slip in escaping them must not be able to run code. connect-src stays open to https: for model downloads, whose
// Hugging Face redirects land on changing hosts, and to localhost for rehearsals against a local chain.
const inline = []; const html = d => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) html(p); else if (p.endsWith('.html')) for (const m of fs.readFileSync(p, 'utf8').matchAll(/<script(?![^>]*\bsrc=)(?![^>]*application\/ld\+json)[^>]*>([\s\S]*?)<\/script>/g)) inline.push(m[1]); } }; html('dist');
const hashes = [...new Set(inline.map(t => `'sha256-${crypto.createHash('sha256').update(t).digest('base64')}'`))].join(' ');
const CSP = `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' ${hashes} https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https: http://127.0.0.1:* http://localhost:*; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`;
fs.writeFileSync('dist/_headers', `/*\n  Content-Security-Policy: ${CSP}\n  Cross-Origin-Opener-Policy: same-origin\n  Cross-Origin-Embedder-Policy: require-corp\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  Permissions-Policy: camera=(), microphone=(), geolocation=()\n\n/models/*\n  Cache-Control: public, max-age=86400\n/download/*\n  Cache-Control: public, max-age=3600\n`);
let n = 0, bytes = 0; const count = d => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) count(p); else { n++; bytes += fs.statSync(p).size; if (fs.statSync(p).size > 25e6) console.warn('too big for Pages:', p); } } }; count('dist');
console.log(`dist: ${n} files, ${(bytes / 1e6).toFixed(1)} MB`);
