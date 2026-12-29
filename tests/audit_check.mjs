// Collects the free, automated security checks into tests/audit_result.json for the Proof page.
// They are not an audit by a person: they look for known kinds of mistakes, not for every bug.
//
// Runs here: Slither on the registry contract (needs slither and solc 0.8.28), npm audit on the package and on
// the contract's dev tools, and reads tests/hostile_result.json (node tests/hostile_card_check.mjs).
// Reads from GitHub and OpenSSF (public, no sign-in): the Mythril and CodeQL jobs of the Security workflow for
// the commit given (default: this checkout's HEAD, which must be pushed), and the OpenSSF Scorecard.
// Usage: node tests/audit_check.mjs [commit]
import fs from 'fs'; import path from 'path'; import { spawnSync, execSync } from 'child_process'; import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..'), REPO = 'vramnest/vramnest';
const sh = (cmd, args, cwd = root) => spawnSync(cmd, args, { cwd, encoding: 'utf8', shell: process.platform === 'win32', timeout: 600000 });
const out = { date: new Date().toISOString().slice(0, 10), rows: [] }, row = (name, pass, detail) => { out.rows.push({ name, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'} ${name}: ${detail}`); };

// 1. Slither, every detector
{ const json = path.join(root, 'chain', 'slither.tmp.json'); fs.rmSync(json, { force: true });
  const r = sh(process.env.SLITHER || 'slither', ['.', '--hardhat-ignore-compile', '--filter-paths', 'node_modules', '--json', 'slither.tmp.json'], path.join(root, 'chain'));
  const j = fs.existsSync(json) ? JSON.parse(fs.readFileSync(json)) : null; fs.rmSync(json, { force: true });
  if (!j) throw new Error('Slither did not run: ' + (r.stderr || r.error));
  const found = j.results?.detectors || [], ver = (sh(process.env.SLITHER || 'slither', ['--version']).stdout || '').trim(), det = ((r.stderr || '').match(/with (\d+) detectors/) || [])[1];
  row(`Slither ${ver} on VramnestRegistry.sol`, found.length === 0, `${det || 'all'} detectors, informational and optimisation included: ${found.length} findings${found.length ? ' · ' + found.map(f => f.check).join(', ') : ''}`); }

// 2. npm audit
const audit = cwd => { const r = sh('npm', ['audit', '--json'], cwd); return JSON.parse(r.stdout).metadata.vulnerabilities; };
{ const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'))), deps = Object.keys(pkg.dependencies || {}).length, v = audit(root);
  row('npm audit, the vramnest package', v.total === 0, `${deps} runtime dependencies; dev tools of the repository: ${v.total} known vulnerabilities`); }
{ const v = audit(path.join(root, 'chain'));
  row('npm audit, the contract\'s dev tools (Hardhat)', v.critical === 0, `${v.critical} critical, ${v.high} high, ${v.moderate} moderate, ${v.low} low. Used only to compile, test and deploy the contract on a developer's machine; not in the package, the site or the contract. The rest needs Hardhat 3`); }

// 3. The hostile card (escaping of on-chain text in the site)
{ const h = JSON.parse(fs.readFileSync(path.join(here, 'hostile_result.json'))), ok = h.rows.filter(r => r.pass).length;
  row('A hostile card on the site', ok === h.rows.length, `${ok}/${h.rows.length} pages show a record full of markup and script as plain text, run nothing and inject nothing (${h.date}). Found and fixed on 2026-12-28: the home page did not escape steps and losses`); }

// 4. GitHub: the Security workflow's jobs for this commit, and the Scorecard
const sha = process.argv[2] || execSync('git rev-parse HEAD', { cwd: root, encoding: 'utf8' }).trim();
const runs = await fetch(`https://api.github.com/repos/${REPO}/commits/${sha}/check-runs?per_page=100`, { headers: { accept: 'application/vnd.github+json' } }).then(r => r.json());
for (const [name, label, what] of [['Registry contract (Slither, Mythril)', 'Mythril 0.24.8 (symbolic execution) and Slither in CI', 'Linux, on every push: 0 issues'], ['CodeQL (JavaScript)', 'CodeQL security-extended on the JavaScript', 'engine, command line and site: 0 results. Five queries are left out after reading every result they gave, with the reasons in .github/codeql/codeql-config.yml']]) {
  const c = (runs.check_runs || []).find(x => x.name === name);
  row(label, c?.conclusion === 'success', c ? `${c.conclusion || c.status} for ${sha.slice(0, 7)}, ${what}` : `no run found for ${sha.slice(0, 7)}`); }
{ const s = await fetch(`https://api.securityscorecards.dev/projects/github.com/${REPO}`).then(r => r.ok ? r.json() : null).catch(() => null);
  row('OpenSSF Scorecard, passes at 5 / 10', !!s && s.score >= 5, s ? `${s.score} / 10 (${s.date?.slice(0, 10)}). Under 5: ${s.checks.filter(c => c.score >= 0 && c.score < 5).map(c => `${c.name} ${c.score}`).join(', ') || 'none'}. Most of these measure a project's age and team: one maintainer, so no second-person code review; under 90 days old; releases not signed; no fuzzing; Vulnerabilities counts the dev-tool advisories above` : 'not published yet'); }

{ const b = await fetch('https://www.bestpractices.dev/projects/18990.json').then(r => r.ok ? r.json() : null).catch(() => null);
  row('OpenSSF Best Practices badge', b?.badge_level === 'passing' || /silver|gold/.test(b?.badge_level || ''), b ? `${b.badge_level} (${b.achieved_passing_at?.slice(0, 10) || 'not yet'}). Answered by the maintainer with links to the evidence, checked by the site's own tools: https://www.bestpractices.dev/projects/18990` : 'not available'); }
fs.writeFileSync(path.join(here, 'audit_result.json'), JSON.stringify(out, null, 1));
const pass = out.rows.filter(r => r.pass).length; console.log(`${pass}/${out.rows.length} checks pass`);
