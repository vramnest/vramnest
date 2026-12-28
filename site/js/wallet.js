// Browser wallets (EIP-6963, with window.ethereum as fallback) and recording a file in VramnestRegistry.
// The wallet signs; this page never sees a key. Reads go straight to the Robinhood Chain RPC.
import { CHAIN, REGISTRY, encodePublish, explain } from '/lib/engine/registry.js';

// For rehearsals only: ?rpc=http://127.0.0.1:8586&address=0x… points the page at a local chain.
const q = new URLSearchParams(location.search), local = /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(q.get('rpc') || '');
export const NET = { ...CHAIN, rpc: local ? q.get('rpc') : CHAIN.rpc, address: local && /^0x[0-9a-fA-F]{40}$/.test(q.get('address') || '') ? q.get('address') : REGISTRY.address, fromBlock: local ? +(q.get('from') || 0) : REGISTRY.fromBlock, local };

const found = new Map();
addEventListener('eip6963:announceProvider', e => { const d = e.detail; if (d?.info?.uuid && d.provider) found.set(d.info.uuid, d); });
dispatchEvent(new Event('eip6963:requestProvider'));
/** Wallets in this browser: [{name, icon, provider}] */
export function wallets() {
  const list = [...found.values()].map(d => ({ name: d.info.name, icon: d.info.icon, provider: d.provider }));
  if (!list.length && window.ethereum) list.push({ name: 'Browser wallet', icon: null, provider: window.ethereum });
  return list;
}

let rpcId = 0;
export async function rpc(method, params = []) {
  const r = await fetch(NET.rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }) });
  const j = await r.json(); if (j.error) { const e = new Error(j.error.message); e.data = j.error.data; throw e; } return j.result;
}

/** Asks the wallet for an account on Robinhood Chain; adds the chain to the wallet if it does not know it. */
export async function connect(p) {
  const [account] = await p.request({ method: 'eth_requestAccounts' });
  if (!account) throw new Error('The wallet gave no account.');
  const want = '0x' + Number(NET.local ? await rpc('eth_chainId').then(h => parseInt(h, 16)) : NET.id).toString(16);
  if ((await p.request({ method: 'eth_chainId' })).toLowerCase() !== want) {
    try { await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: want }] }); }
    catch (e) {
      if (e.code !== 4902 && !/unrecognized|not added|unknown chain/i.test(e.message || '')) throw e;
      await p.request({ method: 'wallet_addEthereumChain', params: [{ chainId: want, chainName: NET.name, nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: [NET.rpc], blockExplorerUrls: [NET.explorer] }] });
    }
  }
  return account;
}

/**
 * Records {file, parent, name, cardText} for `from`. Checks first with a dry run (so a known refusal, such as a
 * file this wallet already recorded, is explained before the wallet opens), then waits for the receipt.
 * onState(text) reports progress. Returns {hash, block}.
 */
export async function record(p, from, { file, parent, name, cardText }, onState = () => {}) {
  if (!NET.address) throw new Error('The registry is not on mainnet yet.');
  const tx = { from, to: NET.address, data: encodePublish(file, parent, name, cardText) };
  onState('Checking…');
  try { await rpc('eth_call', [tx, 'latest']); } catch (e) { throw new Error(explain(e)); }
  onState('Confirm in your wallet…');
  let hash; try { hash = await p.request({ method: 'eth_sendTransaction', params: [tx] }); } catch (e) { throw new Error(e.code === 4001 ? 'You declined in the wallet. Nothing was recorded.' : explain(e)); }
  onState('Waiting for the block…');
  for (let i = 0; i < 120; i++) {
    const r = await rpc('eth_getTransactionReceipt', [hash]).catch(() => null);
    if (r) { if (r.status !== '0x1') throw new Error('The transaction failed on chain. Nothing was recorded.'); return { hash, block: parseInt(r.blockNumber, 16) }; }
    await new Promise(o => setTimeout(o, 1000));
  }
  return { hash, block: null };
}

export const short = h => { h = h == null ? '' : String(h); return h ? h.slice(0, 8) + '…' + h.slice(-6) : ''; };
export const txUrl = h => NET.local ? null : `${NET.explorer}/tx/${h}`;
export const addrUrl = a => NET.local ? null : `${NET.explorer}/address/${a}`;
