// Packs dist/ into vramnest-site.zip for Cloudflare Pages upload: entries at the root, forward slashes.
import fs from 'fs'; import path from 'path';
const { zip } = await import('../site/js/zip.js'), list = [];
const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? walk(p) : list.push(p); } };
walk('dist');
const blob = zip(list.map(f => ({ name: path.relative('dist', f).split(path.sep).join('/'), bytes: new Uint8Array(fs.readFileSync(f)) })));
fs.writeFileSync('vramnest-site.zip', Buffer.from(await blob.arrayBuffer())); console.log('vramnest-site.zip:', list.length, 'files');
