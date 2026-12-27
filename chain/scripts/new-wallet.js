// Makes a fresh deploy wallet on this computer and writes chain/.env. Shows only the address, never the key.
//   node chain/scripts/new-wallet.js
// The registry has no owner, so this wallet only pays gas for the deploy and the first record (Nest).
const fs = require("fs"), path = require("path"), { ethers } = require("ethers"), f = path.join(__dirname, "..", ".env");
if (fs.existsSync(f)) { const k = fs.readFileSync(f, "utf8").match(/MAINNET_DEPLOYER_PRIVATE_KEY=(0x[0-9a-fA-F]{64})/); console.log("chain/.env sudah ada, tidak diubah." + (k ? `\nWallet deploy: ${new ethers.Wallet(k[1]).address}` : "")); process.exit(0); }
const w = ethers.Wallet.createRandom();
fs.writeFileSync(f, `MAINNET_RPC_URL=https://rpc.mainnet.chain.robinhood.com\nMAINNET_DEPLOYER_PRIVATE_KEY=${w.privateKey}\nUSE_DOH=1\n`, { flag: "wx", mode: 0o600 });
console.log(`Wallet deploy: ${w.address}\n\nKirim sedikit ETH di Robinhood Chain (chain 4663) ke alamat itu. Kuncinya tersimpan di VRAMNEST/chain/.env (tidak masuk git), jangan dibagikan.`);
