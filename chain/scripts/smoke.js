// Reads everything back from the chain with the same code the CLI and the site use.
const hre = require("hardhat"), fs = require("fs"), path = require("path");
const real = hre.network.name === "mainnet", FILE = path.join(__dirname, "..", "deployments", real ? "4663.json" : "rehearsal.json");
(async () => {
  const R = await import("../../engine/registry.js"), d = JSON.parse(fs.readFileSync(FILE)), url = hre.network.config.url;
  const c = R.client({ rpc: url, address: d.contracts.registry.address, fromBlock: d.contracts.registry.block });
  const code = await c.call("eth_getCode", [d.contracts.registry.address, "latest"]); if (code.length < 100) throw new Error("tidak ada kode kontrak");
  const recs = await c.find(d.nest.file); if (!recs.length) throw new Error("catatan Nest tidak ditemukan");
  if ((await R.sha256(recs[0].cardText)) !== recs[0].card || recs[0].card !== d.nest.card) throw new Error("hash kartu Nest tidak cocok");
  console.log(`OK: kontrak ada, ${await c.total()} catatan, Nest ditemukan di block ${recs[0].block} dengan kartu yang cocok.`);
})().catch((e) => { console.error("GAGAL:", e.message); process.exit(1); });
