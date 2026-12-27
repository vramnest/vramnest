// Records the two example models (examples/*.gguf with their cards) from the wallet in chain/.env.
// Safe to run again: a file this wallet already recorded is skipped.   node VRAMNEST/chain/scripts/examples.js
const { spawnSync } = require("child_process"), path = require("path");
if (!process.env.HARDHAT_NETWORK) process.exit(spawnSync(process.execPath, [require.resolve("hardhat/internal/cli/bootstrap", { paths: [path.join(__dirname, "..")] }), "run", __filename, "--network", "mainnet"], { cwd: path.join(__dirname, ".."), env: { ...process.env, ENABLE_MAINNET: "1", USE_DOH: "1" }, stdio: "inherit" }).status);
const hre = require("hardhat"), fs = require("fs"), { createHash } = require("crypto"), ROOT = path.join(__dirname, "..", "..");
(async () => {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployments", "4663.json"))), [me] = await hre.ethers.getSigners();
  const reg = await hre.ethers.getContractAt("VramnestRegistry", d.contracts.registry.address);
  for (const s of ["recipes", "lighthouse"]) {
    const f = path.join(ROOT, "examples", `nest-${s}-q8.gguf`), file = "0x" + createHash("sha256").update(fs.readFileSync(f)).digest("hex");
    const cardText = fs.readFileSync(f + ".card.json", "utf8"), parent = JSON.parse(cardText).base.sha256;
    if ((await reg.record(file, me.address)).time !== 0n) { console.log(`${s}: sudah tercatat`); continue; }
    const r = await (await reg.publish(file, parent, `Example · nest-${s}-q8.gguf`, cardText)).wait();
    console.log(`${s}: tercatat di block ${r.blockNumber}, tx ${r.hash}`);
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
