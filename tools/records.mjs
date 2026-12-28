// node tools/records.mjs → site/data/records.json: a dated copy of the registry's records. The board shows it, with its date,
// when a visitor's browser cannot reach Robinhood Chain (some internet providers block the address).
import fs from 'fs'; import { client } from '../engine/registry.js';
const C = client(), [records, wei] = await Promise.all([C.all(), C.call('eth_getBalance', [C.address, 'latest'])]);
if (records.length !== await C.total()) throw new Error('the log and the counter of the contract disagree');
fs.writeFileSync('site/data/records.json', JSON.stringify({ read: new Date().toISOString().slice(0, 10), wei, records }, null, 1) + '\n'); console.log(records.length, 'records,', BigInt(wei).toString(), 'wei');
