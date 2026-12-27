// The model registry, checked from outside: the contract tests, then mainnet itself (code, Sourcify, the Nest record).
// node tests/registry_check.mjs   (needs chain/node_modules: cd chain && npm ci). Writes tests/registry_result.json.
import fs from 'fs'; import { execSync } from 'child_process'; import { createHash } from 'crypto';
import { client, REGISTRY, CHAIN, sha256 } from '../engine/registry.js';
const rows = [], add = (pass, text) => { rows.push({ pass, text }); console.log(pass ? 'PASS' : 'FAIL', text); };
const t = execSync('npx hardhat test', { cwd: 'chain', encoding: 'utf8', shell: true }), passing = +(t.match(/(\d+) passing/) || [])[1] || 0, failing = +(t.match(/(\d+) failing/) || [])[1] || 0;
add(passing > 0 && !failing, `${passing} contract tests pass on a local chain, including the engine's own encoder and reader against the contract`);
const c = client(), code = await c.call('eth_getCode', [REGISTRY.address, 'latest']);
add(code.length > 100, `VramnestRegistry is deployed on Robinhood Chain mainnet (chain ${CHAIN.id}) at ${REGISTRY.address}, block ${REGISTRY.fromBlock}`);
const s = await (await fetch(`https://sourcify.dev/server/v2/contract/${CHAIN.id}/${REGISTRY.address}`)).json();
add(s.match === 'exact_match', `Sourcify: ${s.match} (the deployed bytecode is built from chain/contracts/VramnestRegistry.sol in this repository, metadata included)`);
const art = JSON.parse(fs.readFileSync('chain/artifacts/contracts/VramnestRegistry.sol/VramnestRegistry.json', 'utf8'));
add(art.deployedBytecode.toLowerCase() === code.toLowerCase(), `Runtime code on chain is byte-identical to the local build (${(code.length - 2) / 2} bytes)`);
const nest = '0x' + createHash('sha256').update(fs.readFileSync('site/models/nest/model.safetensors')).digest('hex'), recs = await c.find(nest);
const r = recs[0], cardOk = r && (await sha256(r.cardText)) === r.card;
add(!!r && cardOk, r ? `Nest (site/models/nest/model.safetensors, ${nest.slice(0, 10)}…) is recorded in block ${r.block}; the card on chain hashes to the stored card hash` : 'Nest is not recorded');
const total = Number(await c.total()); add(total >= 1, `${total} record${total === 1 ? '' : 's'} in the registry when this was run`);
fs.writeFileSync('tests/registry_result.json', JSON.stringify({ date: new Date().toISOString().slice(0, 10), address: REGISTRY.address, rows }, null, 1));
