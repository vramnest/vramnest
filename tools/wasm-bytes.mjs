// Writes engine/wasm/bytes.js: both kernel builds as base64, so the engine loads them the same way in Node and the browser.
import fs from 'fs';
const b = f => fs.readFileSync(new URL('../engine/wasm/' + f, import.meta.url)).toString('base64');
fs.writeFileSync(new URL('../engine/wasm/bytes.js', import.meta.url), `// generated from kernels.ts by tools/wasm-bytes.mjs: the SIMD kernels, shared-memory and single-memory builds
export const SHARED = "${b('kernels.wasm')}";
export const SOLO = "${b('kernels-solo.wasm')}";
`);
