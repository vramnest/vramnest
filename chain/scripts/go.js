// One command for mainnet: deploy VramnestRegistry, record Nest, read it back, publish the source on Sourcify,
// then switch the registry on in engine/registry.js and rebuild the site ZIP. Safe to run again.
//   node VRAMNEST/chain/scripts/go.js              mainnet (needs chain/.env from new-wallet.js, and ETH in that wallet)
//   GO_TEST=1 node VRAMNEST/chain/scripts/go.js    rehearsal on a local copy of mainnet (npx hardhat node --fork … --port 8586)
const { spawnSync } = require("child_process"), fs = require("fs"), path = require("path");
const C = path.join(__dirname, ".."), ROOT = path.join(C, ".."), T = process.env.GO_TEST === "1";
const env = { ...process.env, ...(T ? {} : { ENABLE_MAINNET: "1", USE_DOH: "1" }) };
const run = (cmd, a, cwd = C) => spawnSync(cmd, a, { cwd, env, stdio: "inherit" }).status === 0;
const hh = (s) => run(process.execPath, [require.resolve("hardhat/internal/cli/bootstrap", { paths: [C] }), "run", `scripts/${s}.js`, "--network", T ? "localfork" : "mainnet"]);
const stop = (m) => { console.error("\nBERHENTI: " + m); process.exit(1); };
if (!T && !fs.existsSync(path.join(C, ".env"))) stop("VRAMNEST/chain/.env belum ada. Jalankan dulu: node VRAMNEST/chain/scripts/new-wallet.js");
console.log("\n[1/5] Deploy VramnestRegistry"); if (!hh("deploy")) stop("deploy belum selesai (saldo ETH cukup?). Jalankan perintah yang sama lagi.");
console.log("\n[2/5] Catat Nest sebagai catatan pertama"); if (!hh("nest")) stop("Nest belum tercatat. Jalankan perintah yang sama lagi.");
console.log("\n[3/5] Baca ulang dari chain"); if (!hh("smoke")) stop("pemeriksaan gagal. Situs tidak diubah.");
if (T) { console.log("\nLATIHAN SELESAI"); process.exit(0); }
console.log("\n[4/5] Terbitkan kode di Sourcify"); if (!run(process.execPath, [path.join(__dirname, "verify-sourcify.js")])) console.log("Catatan: kode belum terbit di Sourcify. Kontrak tetap aman; jalankan go.js lagi nanti.");
console.log("\n[5/5] Nyalakan registry di engine dan situs");
const d = JSON.parse(fs.readFileSync(path.join(C, "deployments", "4663.json"))), f = path.join(ROOT, "engine", "registry.js"), s = fs.readFileSync(f, "utf8");
const n = s.replace(/export const REGISTRY = \{[^}]*\};/, `export const REGISTRY = { address: '${d.contracts.registry.address}', fromBlock: ${d.contracts.registry.block} };`);
if (!n.includes(d.contracts.registry.address)) stop("engine/registry.js tidak bisa diisi. Kontrak sudah aman.");
fs.writeFileSync(f, n);
run(process.execPath, ["tools/build.mjs"], ROOT) && run(process.execPath, ["tools/site-zip.mjs"], ROOT);
console.log(`\nSELESAI.\n  VramnestRegistry ${d.contracts.registry.address} (block ${d.contracts.registry.block})\n  Nest ${d.nest.file}\nUpload VRAMNEST/vramnest-site.zip ke Cloudflare Pages.`);
