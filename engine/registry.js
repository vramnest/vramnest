// The Vramnest model registry on Robinhood Chain: training cards, SHA-256 fingerprints, and a small
// JSON-RPC client for VramnestRegistry (chain/contracts/VramnestRegistry.sol). Same code in Node and in the browser.
export const CHAIN = { id: 4663, name: 'Robinhood Chain', rpc: 'https://rpc.mainnet.chain.robinhood.com', explorer: 'https://robinhoodchain.blockscout.com', currency: 'ETH' };
// Filled in after the mainnet deploy (chain/deployments/4663.json). Null means the registry is not live yet.
export const REGISTRY = { address: '0x5feC1715Da6D8CE468DB7E7d8d14b688C3b14fA8', fromBlock: 147718496 };
export const SCHEMA = 'vramnest.card/1';
const SEL = { publish: 'b0cfbfc3', record: '3d840e29', publisherCount: '1d10f188', publishers: '534f58a8', total: '2ddbd13a', list: '50fd7367' };
export const TOPIC = '0x7b5ea5f1f834af48df7d291250ae65051c3c1d3a03c8f972a2ac31e47ccd92d6';
export const ERRORS = { '9ac89bcd': 'This wallet already recorded this file.', ab4a5c25: 'The card must be 2 to 8,192 bytes.', '153736cd': 'The name must be 1 to 80 bytes.', '7a812dca': 'A file cannot be its own parent.', '194df26e': 'The file hash is empty.' };

const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
const unhex = h => { h = h.replace(/^0x/, ''); const b = new Uint8Array(h.length / 2); for (let i = 0; i < b.length; i++) b[i] = parseInt(h.substr(i * 2, 2), 16); return b; };
const utf8 = s => new TextEncoder().encode(s);

/** SHA-256 of bytes (Uint8Array, ArrayBuffer or string), as 0x + 64 hex digits. */
export async function sha256(data) {
  const b = typeof data === 'string' ? utf8(data) : data instanceof ArrayBuffer ? new Uint8Array(data) : data;
  return '0x' + hex(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', b)));
}

/** JSON with keys sorted at every level and no spaces: the same card always gives the same bytes and hash. */
export function canonical(v) {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).filter(k => v[k] !== undefined && v[k] !== null).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
  if (typeof v === 'number' && !Number.isFinite(v)) throw new Error('A card cannot hold ' + v);
  return JSON.stringify(v);
}
const round = (x, d = 4) => x == null ? undefined : Math.round(x * 10 ** d) / 10 ** d;

/**
 * A training card. Only fingerprints and settings: the training text itself never goes in, only its SHA-256.
 * file: {name, bytes, format: 'gguf'|'peft'|'safetensors', weights?}, base: {id, sha256?}, data?: {sha256, tokens?, pieces?},
 * training?: {mode, steps, lr, seq, batch, seed, rank?, loss_before, loss_after, loss_best?}, engine: 'vramnest x.y.z'
 */
export function card({ file, base, data, training, engine, note }) {
  const t = training && { ...training, loss_before: round(training.loss_before), loss_after: round(training.loss_after), loss_best: round(training.loss_best), lr: training.lr };
  return canonical({ schema: SCHEMA, engine, file, base, data, training: t, note });
}

// ---- ABI, only what VramnestRegistry needs -------------------------------------------------------------
const word = n => BigInt(n).toString(16).padStart(64, '0');
const b32 = h => { const s = h.replace(/^0x/, '').toLowerCase(); if (!/^[0-9a-f]{64}$/.test(s)) throw new Error('Not a 32-byte hash: ' + h); return s; };
const addr = a => { const s = a.replace(/^0x/, '').toLowerCase(); if (!/^[0-9a-f]{40}$/.test(s)) throw new Error('Not an address: ' + a); return s.padStart(64, '0'); };
const dyn = s => { const b = utf8(s), pad = Math.ceil(b.length / 32) * 32, out = new Uint8Array(pad); out.set(b); return word(b.length) + hex(out); };
/** Calldata for publish(file, parent, name, cardText). */
export function encodePublish(file, parent, name, cardText) {
  const nb = utf8(name).length, cb = utf8(cardText).length;
  if (nb < 1 || nb > 80) throw new Error('The name must be 1 to 80 bytes.'); if (cb < 2 || cb > 8192) throw new Error('The card must be 2 to 8,192 bytes.');
  const n = dyn(name), head = 4 * 32;
  return '0x' + SEL.publish + b32(file) + b32(parent || '0x' + '0'.repeat(64)) + word(head) + word(head + n.length / 2) + n + dyn(cardText);
}
const readWord = (h, i) => h.slice(i * 64, i * 64 + 64);
const readString = (h, at) => { const len = parseInt(readWord(h.slice(at * 2), 0), 16); return new TextDecoder().decode(unhex(h.slice(at * 2 + 64, at * 2 + 64 + len * 2))); };
/** A Published log → {file, publisher, parent, index, card, name, cardText, block, tx}. */
export function decodePublished(log) {
  const d = log.data.replace(/^0x/, '');
  return { file: log.topics[1], publisher: '0x' + log.topics[2].slice(26), parent: log.topics[3], index: Number(BigInt('0x' + readWord(d, 0))), card: '0x' + readWord(d, 1),
    name: readString(d, parseInt(readWord(d, 2), 16)), cardText: readString(d, parseInt(readWord(d, 3), 16)), block: parseInt(log.blockNumber, 16), tx: log.transactionHash };
}
/** Reads a revert reason from VramnestRegistry's custom errors. */
export function explain(e) { const m = String(e?.data?.data || e?.data || e?.message || e).match(/0x([0-9a-f]{8})/i); return (m && ERRORS[m[1].toLowerCase()]) || e?.shortMessage || e?.message || String(e); }

// ---- reading the chain ---------------------------------------------------------------------------------
export function client({ rpc = CHAIN.rpc, address = REGISTRY.address, fromBlock = REGISTRY.fromBlock, fetch: f = globalThis.fetch } = {}) {
  if (!address) throw new Error('The Vramnest registry is not on mainnet yet.');
  let id = 0;
  const call = async (method, params) => { const r = await f(rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) }); const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result; };
  const view = data => call('eth_call', [{ to: address, data: '0x' + data }, 'latest']).then(h => h.replace(/^0x/, ''));
  // The public RPC answers at most 10,000,000 blocks per log query (about a month), so long ranges go in parallel pieces
  const logs = async topics => { const latest = parseInt(await call('eth_blockNumber', []), 16), STEP = 9_900_000, q = [];
    for (let a = fromBlock; a <= latest; a += STEP) q.push(call('eth_getLogs', [{ address, topics, fromBlock: '0x' + a.toString(16), toBlock: '0x' + Math.min(latest, a + STEP - 1).toString(16) }]));
    return (await Promise.all(q)).flat().map(decodePublished); };
  return {
    call, address,
    total: async () => Number(BigInt('0x' + await view(SEL.total))),
    record: async (file, publisher) => { const h = await view(SEL.record + b32(file) + addr(publisher)); return { time: Number(BigInt('0x' + readWord(h, 0))), index: Number(BigInt('0x' + readWord(h, 1))), card: '0x' + readWord(h, 2), parent: '0x' + readWord(h, 3) }; },
    publisherCount: async file => Number(BigInt('0x' + await view(SEL.publisherCount + b32(file)))),
    /** Every record of one file, with its card text, oldest first. */
    find: file => logs([TOPIC, '0x' + b32(file)]),
    /** Every record, oldest first. */
    all: () => logs([TOPIC]),
    /** Every record by one publisher. */
    by: publisher => logs([TOPIC, null, '0x' + addr(publisher)]),
  };
}
