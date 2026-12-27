// What the mainnet deploy costs: gas for the contract and the Nest record at today's gas price.
//   ENABLE_MAINNET=1 USE_DOH=1 npx hardhat run scripts/estimate.js --network mainnet   (no key needed)
const hre = require("hardhat");
(async () => {
  const p = hre.ethers.provider, f = await hre.ethers.getContractFactory("VramnestRegistry"), fee = await p.getFeeData();
  const dep = await p.estimateGas({ data: (await f.getDeployTransaction()).data }), rec = 260000n, total = (dep + rec) * fee.gasPrice;
  console.log(`gas price ${hre.ethers.formatUnits(fee.gasPrice, "gwei")} gwei · deploy ${dep} gas + Nest record ~${rec} gas = ${hre.ethers.formatEther(total)} ETH`);
})().catch((e) => { console.error(e.message); process.exit(1); });
