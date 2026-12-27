// Publishes the source of VramnestRegistry on Sourcify (no key) and marks them verified in deployments/4663.json.
//   node scripts/verify-sourcify.js      run after deploy.js
const fs = require("fs"), path = require("path"), at = (f) => path.join(__dirname, "..", f), rd = (f) => JSON.parse(fs.readFileSync(at(f), "utf8"));
const S = "https://sourcify.dev/server/v2", FILE = "deployments/4663.json", d = rd(FILE);
const status = async (a) => (await fetch(`${S}/contract/4663/${a}`)).json();
(async () => {
  let fail = 0;
  for (const [key, c] of Object.entries(d.contracts)) {
    const src = `contracts/${c.name}.sol`;
    const b = rd(path.join("artifacts", src, rd(`artifacts/${src}/${c.name}.dbg.json`).buildInfo));
    let s = await status(c.address);
    if (!s.match) {
      const sources = Object.fromEntries(Object.entries(b.input.sources).filter(([k]) => k === src || b.output.contracts[src]));
      const r = await fetch(`${S}/verify/4663/${c.address}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stdJsonInput: { ...b.input, sources }, compilerVersion: b.solcLongVersion, contractIdentifier: `${src}:${c.name}`, creationTransactionHash: c.tx }) });
      const j = await r.json();
      if (!j.verificationId) { console.log(c.name, r.status, JSON.stringify(j).slice(0, 300)); fail++; continue; }
      for (let i = 0; i < 40; i++) {
        await new Promise((o) => setTimeout(o, 3000));
        const v = await (await fetch(`${S}/verify/${j.verificationId}`)).json();
        if (v.isJobCompleted) { if (v.error) console.log(c.name, JSON.stringify(v.error).slice(0, 300)); break; }
      }
      s = await status(c.address);
    }
    console.log(`Sourcify ${c.name}:`, s.match);
    if (s.match === "exact_match" || s.match === "match") d.contracts[key].verified = s.match; else fail++;
  }
  fs.writeFileSync(at(FILE), JSON.stringify(d, null, 2));
  if (fail) process.exit(1);
})();
