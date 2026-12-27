// Deploys VramnestRegistry once. Safe to run again: an address already in the deployments file is reused.
//   rehearsal: npx hardhat run scripts/deploy.js --network localfork
//   mainnet:   node scripts/go.js
const hre = require("hardhat"), fs = require("fs"), path = require("path");
const real = hre.network.name === "mainnet", FILE = path.join(__dirname, "..", "deployments", real ? "4663.json" : "rehearsal.json");
(async () => {
  const [me] = await hre.ethers.getSigners(), p = hre.ethers.provider;
  if ((await p.getNetwork()).chainId !== 4663n) throw new Error("bukan Robinhood Chain (4663)");
  const d = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE)) : { chainId: 4663, contracts: {} };
  if (d.contracts.registry && (await p.getCode(d.contracts.registry.address)) !== "0x") { console.log("VramnestRegistry sudah ada:", d.contracts.registry.address); return; }
  console.log("Deployer:", me.address, "saldo", hre.ethers.formatEther(await p.getBalance(me.address)), "ETH");
  const c = await (await hre.ethers.getContractFactory("VramnestRegistry")).deploy(), tx = c.deploymentTransaction(), r = await tx.wait();
  d.contracts.registry = { name: "VramnestRegistry", address: await c.getAddress(), tx: tx.hash, block: r.blockNumber, deployer: me.address, gas: r.gasUsed.toString() };
  fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(d, null, 2));
  console.log("VramnestRegistry:", d.contracts.registry.address, "block", r.blockNumber, "gas", r.gasUsed.toString());
})().catch((e) => { console.error(e.message); process.exit(1); });
