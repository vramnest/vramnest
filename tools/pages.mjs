// Builds site/<page>/index.html from pages/*.html: each source starts with a JSON line (title, description,
// path, and optional css/js), the rest is the page body. Navigation and footer are shared.
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), src = path.join(root, 'pages'), out = path.join(root, 'site');
const NAV = [['/try/', 'Try it'], ['/plan/', 'Planner'], ['/engine/', 'Engine'], ['/docs/', 'Docs'], ['/learn/', 'Learn'], ['/proof/', 'Proof'], ['/roadmap/', 'Roadmap'], ['/token/', 'Token']];
const X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.8 3h3.1l-6.8 7.7L22 21h-6.2l-4.9-6.4L5.3 21H2.2l7.2-8.3L2 3h6.4l4.4 5.8zm-1.1 16.2h1.7L7.3 4.7H5.5z"/></svg>';
const TG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21.9 4.2 18.7 19.5c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.4-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.2 13.2l-4.8-1.5c-1-.3-1.1-1 .2-1.5l18.9-7.3c.9-.3 1.7.2 1.4 1.3z"/></svg>';
const GH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.3-3.4-1.3-.4-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.4 1.1 2.9.8.1-.6.4-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.7 0 0 .8-.3 2.8 1a9.6 9.6 0 0 1 5 0c1.9-1.3 2.8-1 2.8-1 .5 1.4.2 2.4.1 2.7.6.7 1 1.6 1 2.7 0 3.9-2.4 4.7-4.6 5 .4.3.7.9.7 1.9V21c0 .3.2.6.7.5A10 10 0 0 0 12 2z"/></svg>';
export const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="1.5" y="6.5" width="29" height="19" rx="4" fill="none" stroke="#e9ebf0" stroke-width="2.4"/><rect x="11" y="11" width="10" height="10" rx="1.6" fill="#6b97ff"/><path d="M6 25.5v3M10 25.5v3M22 25.5v3M26 25.5v3" stroke="#e9ebf0" stroke-width="2.4"/></svg>';
const ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%23121316'/%3E%3Crect x='4' y='8' width='24' height='16' rx='3' fill='none' stroke='%23e9ebf0' stroke-width='2.2'/%3E%3Crect x='12' y='12' width='8' height='8' rx='1' fill='%236b97ff'/%3E%3C/svg%3E";
const SITE = 'https://vramnest.xyz';
function page({ title, description, path: p, css = [], js = [], importmap = false, wide = false }, body) {
  const full = p === '/' ? title : `${title} · Vramnest`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${full}</title><meta name="description" content="${description}"><link rel="canonical" href="${SITE}${p}">
<meta property="og:title" content="${full}"><meta property="og:description" content="${description}"><meta property="og:type" content="website"><meta property="og:url" content="${SITE}${p}"><meta property="og:image" content="${SITE}/og.png"><meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#121316">
<link rel="icon" href="${ICON}"><link rel="preload" href="/fonts/instr.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/css/site.css">${css.map(c => `<link rel="stylesheet" href="${c}">`).join('')}${importmap ? '<script type="importmap">{"imports":{"three":"/lib/three.module.min.js"}}</script>' : ''}
</head><body>
<a class="skip" href="#main">Skip to content</a>
<header class="nav"><div class="wrap${wide ? ' wide' : ''}"><a class="logo" href="/" aria-label="Vramnest home">${LOGO}Vramnest</a>
<nav class="links" id="links" aria-label="Main">${NAV.map(([h, t]) => `<a href="${h}">${t}</a>`).join('')}</nav>
<div class="soc"><a data-link="x" aria-label="Vramnest on X">${X}</a><a data-link="telegram" aria-label="Vramnest on Telegram">${TG}</a></div>
<a class="btn p dl" href="/download/">Download</a><button class="menu" type="button" aria-expanded="false" aria-controls="links" aria-label="Menu"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></div></header>
<main id="main">${body}</main>
<footer class="foot"><div class="wrap">
<div><a class="logo" href="/">${LOGO}Vramnest</a><p class="muted small" style="margin-top:14px;max-width:26em">Train and run open language models on the computer you already own. Open source, MIT licence.</p></div>
<div><h4>Use it</h4><ul><li><a href="/download/">Download</a></li><li><a href="/try/">Try in the browser</a></li><li><a href="/plan/">Memory planner</a></li><li><a href="/docs/">Docs</a></li></ul></div>
<div><h4>Understand it</h4><ul><li><a href="/engine/">Engine</a></li><li><a href="/learn/">Learn</a></li><li><a href="/proof/">Proof</a></li><li><a href="/roadmap/">Roadmap</a></li></ul></div>
<div><h4>Community</h4><ul><li><a data-link="x">X</a></li><li><a data-link="telegram">Telegram</a></li><li><a data-link="github">Source code</a></li><li><a href="/token/">Token</a></li><li><a href="/community/">FAQ</a></li></ul></div>
<p class="fine"><span>Vramnest is software, not financial advice. Nothing you train leaves your computer unless you send it.</span><span>MIT licence · 2026</span></p>
</div></footer>
<script type="module" src="/js/shell.js"></script>${js.map(j => `<script type="module" src="${j}"></script>`).join('')}
</body></html>
`;
}
let n = 0;
for (const f of fs.readdirSync(src).filter(f => f.endsWith('.html')).sort()) {
  const text = fs.readFileSync(path.join(src, f), 'utf8'), nl = text.indexOf('\n'), meta = JSON.parse(text.slice(0, nl)); let body = text.slice(nl + 1);
  if (body.includes('<!--docnav-->')) { const D = [['/docs/', 'Get started'], ['/docs/cli/', 'Command line'], ['/docs/data/', 'Your data'], ['/docs/training/', 'Training'], ['/docs/export/', 'Exports'], ['/docs/api/', 'Local API'], ['/docs/library/', 'Library'], ['/docs/faq/', 'Troubleshooting']];
    body = body.replace('<!--docnav-->', `<nav class="dnav" aria-label="Docs"><p class="muted small">Docs</p>${D.map(([h, t]) => `<a href="${h}"${h === meta.path ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`); }
  const dest = meta.path === '/404' ? path.join(out, '404.html') : path.join(out, meta.path, 'index.html');
  fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, page(meta, body)); n++;
}
// sitemap
const paths = fs.readdirSync(src).filter(f => f.endsWith('.html')).map(f => JSON.parse(fs.readFileSync(path.join(src, f), 'utf8').split('\n')[0]).path).filter(p => p !== '/404');
fs.writeFileSync(path.join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map(p => `<url><loc>${SITE}${p}</loc></url>`).join('\n')}\n</urlset>\n`);
fs.writeFileSync(path.join(out, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
console.log(`${n} pages written`);
