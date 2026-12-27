// The first record: Nest, the model that ships with Vramnest (site/models/nest/model.safetensors), with its card.
// Safe to run again: skipped when the deployer already recorded it.
const hre = require("hardhat"), fs = require("fs"), path = require("path"), { createHash } = require("crypto");
const real = hre.network.name === "mainnet", FILE = path.join(__dirname, "..", "deployments", real ? "4663.json" : "rehearsal.json"), ROOT = path.join(__dirname, "..", "..");
const sha = (b) => "0x" + createHash("sha256").update(b).digest("hex");
(async () => {
  const R = await import("../../engine/registry.js"), d = JSON.parse(fs.readFileSync(FILE)), [me] = await hre.ethers.getSigners();
  const reg = await hre.ethers.getContractAt("VramnestRegistry", d.contracts.registry.address);
  const weights = fs.readFileSync(path.join(ROOT, "site/models/nest/model.safetensors")), file = sha(weights), log = JSON.parse(fs.readFileSync(path.join(ROOT, "train/base-log.json")));
  const dataFiles = ["TinyStories-valid.txt", "TinyStoriesV2-GPT4-valid.txt"].map((f) => path.join(ROOT, "train/data", f));
  const data = dataFiles.every((f) => fs.existsSync(f)) ? { sha256: sha(dataFiles.map((f) => fs.readFileSync(f, "utf8")).join("\n")), tokens: log.tokens_seen, source: "TinyStories validation files (CDLA-Sharing-1.0)" } : undefined;
  const cardText = R.card({ engine: "vramnest 0.1.0 (trained with train/base.py, PyTorch)", file: { name: "model.safetensors", bytes: weights.length, format: "safetensors", weights: "F32" }, base: { id: "none: trained from scratch" }, data,
    training: { mode: "full", steps: log.steps, lr: 0.003, seq: 192, batch: 16, seed: 7, loss_before: log.log[0][1], loss_after: log.held_out }, note: "Nest, the 2,662,464-weight model built into Vramnest. https://vramnest.fun" });
  if ((await reg.record(file, me.address)).time !== 0n) { console.log("Nest sudah tercatat:", file); }
  else { const r = await (await reg.publish(file, hre.ethers.ZeroHash, "Nest · vramnest/nest model.safetensors", cardText)).wait(); console.log("Nest tercatat di block", r.blockNumber, "gas", r.gasUsed.toString(), "tx", r.hash); d.nest = { file, tx: r.hash, block: r.blockNumber }; }
  d.nest = { ...(d.nest || {}), file, card: sha(cardText) }; fs.writeFileSync(FILE, JSON.stringify(d, null, 2));
})().catch((e) => { console.error(e.message); process.exit(1); });
