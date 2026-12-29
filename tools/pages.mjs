// Builds site/<page>/index.html from pages/*.html: each source starts with a JSON line (title, description,
// path, and optional css/js), the rest is the page body. Navigation and footer are shared.
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), src = path.join(root, 'pages'), out = path.join(root, 'site');
const NAV = [['/try/', 'Try it'], ['/plan/', 'Planner'], ['/engine/', 'Engine'], ['/docs/', 'Docs'], ['/learn/', 'Learn'], ['/proof/', 'Proof'], ['/registry/', 'Registry'], ['/roadmap/', 'Roadmap'], ['/token/', 'Token']];
const X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.8 3h3.1l-6.8 7.7L22 21h-6.2l-4.9-6.4L5.3 21H2.2l7.2-8.3L2 3h6.4l4.4 5.8zm-1.1 16.2h1.7L7.3 4.7H5.5z"/></svg>';
const TG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21.9 4.2 18.7 19.5c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.4-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.2 13.2l-4.8-1.5c-1-.3-1.1-1 .2-1.5l18.9-7.3c.9-.3 1.7.2 1.4 1.3z"/></svg>';
const GH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.3-3.4-1.3-.4-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.4 1.1 2.9.8.1-.6.4-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.7 0 0 .8-.3 2.8 1a9.6 9.6 0 0 1 5 0c1.9-1.3 2.8-1 2.8-1 .5 1.4.2 2.4.1 2.7.6.7 1 1.6 1 2.7 0 3.9-2.4 4.7-4.6 5 .4.3.7.9.7 1.9V21c0 .3.2.6.7.5A10 10 0 0 0 12 2z"/></svg>';
export const LOGO = '<img src="/img/logo-64.png" srcset="/img/logo-96.png 2x" width="38" height="38" alt="">';
const ICONS = '<link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" type="image/png" sizes="32x32" href="/img/favicon-32.png"><link rel="icon" type="image/png" sizes="16x16" href="/img/favicon-16.png"><link rel="apple-touch-icon" href="/img/apple-touch-icon.png"><link rel="manifest" href="/site.webmanifest"><meta name="theme-color" content="#121316">';
const SITE = 'https://vramnest.fun';
const { LINKS } = await import(new URL('../site/js/links.js', import.meta.url));
const PKG = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
// Structured data (schema.org JSON-LD): who makes Vramnest on every page, the software itself on the pages about it.
// Only facts the site already states: no ratings, reviews or download counts.
function ld(p, full, description) {
  const org = { '@type': 'Organization', '@id': SITE + '/#org', name: 'Vramnest', url: SITE + '/', logo: SITE + '/img/logo-512.png', sameAs: [LINKS.x, LINKS.telegram, LINKS.github, 'https://www.npmjs.com/package/vramnest', 'https://huggingface.co/vramnest'].filter(u => /^https:\/\//.test(u)) };
  const site = { '@type': 'WebSite', '@id': SITE + '/#site', name: 'Vramnest', url: SITE + '/', publisher: { '@id': SITE + '/#org' }, inLanguage: 'en' };
  const pg = { '@type': p.startsWith('/docs/') || p === '/learn/' ? 'TechArticle' : 'WebPage', '@id': SITE + p + '#page', url: SITE + p, name: full, description, isPartOf: { '@id': SITE + '/#site' }, ...(p.startsWith('/docs/') || p === '/learn/' ? { headline: full, author: { '@id': SITE + '/#org' }, publisher: { '@id': SITE + '/#org' }, image: SITE + '/og.png' } : {}) };
  const app = { '@type': 'SoftwareApplication', '@id': SITE + '/#app', name: 'Vramnest', description: PKG.description, url: SITE + '/', image: SITE + '/og.png', applicationCategory: 'DeveloperApplication', operatingSystem: 'Windows, macOS, Linux (Node.js 20 or newer); any modern browser for the playground', softwareVersion: PKG.version, license: 'https://opensource.org/licenses/' + PKG.license, isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, downloadUrl: `https://github.com/vramnest/vramnest/releases/download/v${PKG.version}/vramnest-${PKG.version}.tgz`, installUrl: SITE + '/download/', publisher: { '@id': SITE + '/#org' } };
  const code = { '@type': 'SoftwareSourceCode', '@id': SITE + '/#code', name: 'vramnest', codeRepository: LINKS.github, programmingLanguage: ['JavaScript', 'WebAssembly'], runtimePlatform: 'Node.js', license: 'https://opensource.org/licenses/' + PKG.license, targetProduct: { '@id': SITE + '/#app' } };
  const graph = [org, site, pg]; if (['/', '/download/', '/engine/', '/try/'].includes(p)) graph.push(app); if (p === '/' && LINKS.github) graph.push(code);
  if (p !== '/') { const crumbs = [['Vramnest', '/']]; if (p.startsWith('/docs/') && p !== '/docs/') crumbs.push(['Docs', '/docs/']); crumbs.push([full.replace(/ · Vramnest$/, ''), p]);
    pg.breadcrumb = { '@type': 'BreadcrumbList', itemListElement: crumbs.map(([n, u], i) => ({ '@type': 'ListItem', position: i + 1, name: n, item: SITE + u })) }; }
  return `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')}</script>`;
}
function page({ title, description, path: p, css = [], js = [], importmap = false, wide = false }, body) {
  const full = p === '/' ? title : `${title} · Vramnest`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${full}</title><meta name="description" content="${description}">${p === '/404' ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${SITE}${p}">`}
<meta property="og:title" content="${full}"><meta property="og:description" content="${description}"><meta property="og:type" content="website">${p === '/404' ? '' : `<meta property="og:url" content="${SITE}${p}">`}<meta property="og:image" content="${SITE}/og.png"><meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#121316">
${p === '/404' ? '' : ld(p, full, description)}
${ICONS}<link rel="preload" href="/fonts/instr.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/css/site.css">${css.map(c => `<link rel="stylesheet" href="${c}">`).join('')}${importmap ? '<script type="importmap">{"imports":{"three":"/lib/three.module.min.js"}}</script>' : ''}
</head><body>
<a class="skip" href="#main">Skip to content</a>
<header class="nav"><div class="wrap${wide ? ' wide' : ''}"><a class="logo" href="/" aria-label="Vramnest home">${LOGO}Vramnest</a>
<nav class="links" id="links" aria-label="Main">${NAV.map(([h, t]) => `<a href="${h}">${t}</a>`).join('')}</nav>
<div class="soc"><a data-link="x" aria-label="Vramnest on X">${X}</a><a data-link="telegram" aria-label="Vramnest on Telegram">${TG}</a><a data-link="github" href="https://github.com/vramnest/vramnest" aria-label="Vramnest source on GitHub">${GH}</a></div>
<a class="btn p dl" href="/download/">Download</a><button class="menu" type="button" aria-expanded="false" aria-controls="links" aria-label="Menu"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></div></header>
<main id="main">${body}</main>
<footer class="foot"><div class="wrap">
<div><a class="logo" href="/">${LOGO}Vramnest</a><p class="muted small" style="margin-top:14px;max-width:26em">Train and run open language models on the computer you already own. Open source, MIT licence.</p></div>
<div><h2>Use it</h2><ul><li><a href="/download/">Download</a></li><li><a href="/try/">Try in the browser</a></li><li><a href="/plan/">Memory planner</a></li><li><a href="/docs/">Docs</a></li></ul></div>
<div><h2>Understand it</h2><ul><li><a href="/engine/">Engine</a></li><li><a href="/learn/">Learn</a></li><li><a href="/proof/">Proof</a></li><li><a href="/registry/">Model registry</a></li><li><a href="/changelog/">Changelog</a></li><li><a href="/roadmap/">Roadmap</a></li></ul></div>
<div><h2>Community</h2><ul><li><a data-link="x">X</a></li><li><a data-link="telegram">Telegram</a></li><li><a data-link="github">Source code</a></li><li><a href="/token/">Token</a></li><li><a href="/community/">FAQ</a></li></ul></div>
<p class="fine"><span>Vramnest is software, not financial advice. Nothing you train leaves your computer unless you send it.</span><span>MIT licence · 2026</span></p>
</div></footer>
<script type="module" src="/js/shell.js"></script>${js.map(j => `<script type="module" src="${j}"></script>`).join('')}
</body></html>
`;
}
// Proof groups by anchor, so other pages can point at the exact check: <!--proof:model-against-pytorch--> or <!--proof:...|Label--> becomes a link with its score.
const slug = t => t.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const PROOF = new Map(JSON.parse(fs.readFileSync(path.join(out, 'data', 'proof.json'), 'utf8')).groups.map(g => [slug(g.title), g]));
const score = (s, label) => { const g = PROOF.get(s); if (!g) throw new Error('no proof group: ' + s); return `<a href="/proof/#${s}">${label ? label + ': ' : ''}${g.rows.filter(r => r.pass).length} of ${g.rows.length} checks pass</a>`; };
let n = 0;
for (const f of fs.readdirSync(src).filter(f => f.endsWith('.html')).sort()) {
  const text = fs.readFileSync(path.join(src, f), 'utf8'), nl = text.indexOf('\n'), meta = JSON.parse(text.slice(0, nl)); let body = text.slice(nl + 1).replace(/<!--proof:([a-z0-9-]+)(?:\|([^>|]+))?-->/g, (_, s, l) => score(s, l));
  if (body.includes('<!--changelog-->')) { const { html, versions } = changelog(fs.readFileSync('CHANGELOG.md', 'utf8'));
    body = body.replace('<!--changelog-->', html).replace('<!--releases-->', versions.map(v => `<a href="#v${v}">${v}</a>`).join('')); }
  if (body.includes('<!--docnav-->')) { const D = [['/docs/', 'Get started'], ['/docs/cli/', 'Command line'], ['/docs/data/', 'Your data'], ['/docs/training/', 'Training'], ['/docs/gpu/', 'Graphics card'], ['/docs/export/', 'Exports'], ['/docs/api/', 'Local API'], ['/docs/library/', 'Library'], ['/docs/faq/', 'Troubleshooting']];
    body = body.replace('<!--docnav-->', `<nav class="dnav" aria-label="Docs"><p class="muted small">Docs</p>${D.map(([h, t]) => `<a href="${h}"${h === meta.path ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`); }
  if (body.includes('<div id="groups"></div>')) { const P = JSON.parse(fs.readFileSync(path.join(out, 'data', 'proof.json'), 'utf8')), esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    body = body.replace('<p class="muted small" id="meta"></p>', `<p class="muted small" id="meta">Last run ${esc(P.date)} on ${esc(P.machine)}.</p>`).replace('<div id="groups"></div>', '<div id="groups">' + P.groups.map(g => { const ok = g.rows.filter(r => r.pass).length;
      return `<section class="grp" id="${slug(g.title)}"><header><div><h2>${esc(g.title)}</h2><p>${esc(g.what)}</p></div><span class="score${ok < g.rows.length ? ' bad' : ''}">${ok} / ${g.rows.length}</span></header>\n  <ul>${g.rows.map(r => `<li><b class="${r.pass ? 'pass' : 'fail'}">${r.pass ? 'PASS' : 'FAIL'}</b><span>${esc(r.text)}</span></li>`).join('')}</ul>${g.summary ? `<p class="sum">${esc(g.summary)}</p>` : ''}<div class="cmd run"><code>${esc(g.how)}</code></div></section>`; }).join('\n') + '</div>'); }
  const dest = meta.path === '/404' ? path.join(out, '404.html') : path.join(out, meta.path, 'index.html');
  fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, page(meta, body)); n++;
}
// sitemap
const paths = fs.readdirSync(src).filter(f => f.endsWith('.html')).map(f => JSON.parse(fs.readFileSync(path.join(src, f), 'utf8').split('\n')[0]).path).filter(p => p !== '/404');
fs.writeFileSync(path.join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map(p => `<url><loc>${SITE}${p}</loc></url>`).join('\n')}\n</urlset>\n`);
fs.writeFileSync(path.join(out, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
console.log(`${n} pages written`);

// CHANGELOG.md → HTML: "## version · date" headings, **bold** lines as subheadings, "- " lists, `code`, links
function changelog(md) {
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>').replace(/(^|[\s(])(https:\/\/[^\s<)]+)/g, '$1<a href="$2">$2</a>');
  const out = [], versions = []; let list = false; const close = () => { if (list) { out.push('</ul>'); list = false; } };
  for (const line of md.split(/\r?\n/)) {
    let m;
    if (/^# /.test(line)) continue;
    if ((m = line.match(/^## (\S+)(.*)$/))) { close(); versions.push(m[1]); out.push(`<h2 id="v${m[1]}">${esc(m[1])}<span class="muted small" style="font-weight:400;margin-left:12px">${esc(m[2].replace(/^\s*·\s*/, ''))}</span></h2>`); continue; }
    if ((m = line.match(/^\*\*(.+)\*\*(.*)$/))) { close(); out.push(`<h3>${inline(m[1])}${m[2] ? ` <span class="muted small" style="font-weight:400">${inline(m[2].trim())}</span>` : ''}</h3>`); continue; }
    if ((m = line.match(/^- (.*)$/))) { if (!list) { out.push('<ul>'); list = true; } out.push(`<li>${inline(m[1])}</li>`); continue; }
    if (line.trim()) { close(); out.push(`<p>${inline(line)}</p>`); } else close();
  }
  close(); return { html: out.join('\n'), versions };
}
