// Read and write safetensors. Weights come back as Float32Array, whatever they were stored as.
export function f16ToF32(h) { const s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; if (e === 0) return s * f * 2 ** -24; if (e === 31) return f ? NaN : s * Infinity; return s * (1 + f / 1024) * 2 ** (e - 15); }
const F = new Float32Array(1), U = new Uint32Array(F.buffer);
export function f32ToF16(x) { // round to nearest even, like numpy
  F[0] = x; const u = U[0], s = (u >>> 16) & 0x8000; let e = (u >>> 23) & 255, m = u & 0x7fffff;
  if (e === 255) return s | 0x7c00 | (m ? 0x200 : 0);
  e = e - 127 + 15;
  if (e >= 31) return s | 0x7c00;
  if (e <= 0) { if (e < -10) return s; m |= 0x800000; const sh = 14 - e; let r = m >>> sh; const rem = m & ((1 << sh) - 1), half = 1 << (sh - 1); if (rem > half || (rem === half && (r & 1))) r++; return s | r; }
  let r = (e << 10) | (m >>> 13); const rem = m & 0x1fff; if (rem > 0x1000 || (rem === 0x1000 && (r & 1))) r++; return s | r;
}
const F16 = new Float32Array(65536); for (let i = 0; i < 65536; i++) F16[i] = f16ToF32(i);
export function parse(buf) {
  const u8 = ArrayBuffer.isView(buf) ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) : new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const n = Number(dv.getBigUint64(0, true)), head = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + n))), base = 8 + n, out = {};
  for (const [k, v] of Object.entries(head)) {
    if (k === '__metadata__') continue;
    const [a, b] = v.data_offsets, len = v.shape.reduce((x, y) => x * y, 1), src = u8.subarray(base + a, base + b);
    const d = new Float32Array(len);
    if (v.dtype === 'F32') d.set(new Float32Array(src.slice().buffer));
    else if (v.dtype === 'F16') { const h = new Uint16Array(src.slice().buffer); for (let i = 0; i < len; i++) d[i] = F16[h[i]]; }
    else if (v.dtype === 'BF16') { const h = new Uint16Array(src.slice().buffer), o = new Uint32Array(d.buffer); for (let i = 0; i < len; i++) o[i] = h[i] << 16; }
    else throw new Error(`${k}: dtype ${v.dtype} is not supported`);
    out[k] = { shape: v.shape, data: d };
  }
  return out;
}
// tensors: {name: {shape, data: Float32Array}}; dtype F32 or F16
export function write(tensors, { dtype = 'F32', meta } = {}) {
  const names = Object.keys(tensors).sort(), head = {}; let off = 0; const w = dtype === 'F16' ? 2 : 4;
  if (meta) head.__metadata__ = meta;
  for (const k of names) { const t = tensors[k], len = t.data.length * w; head[k] = { dtype, shape: t.shape, data_offsets: [off, off + len] }; off += len; }
  let hj = new TextEncoder().encode(JSON.stringify(head)); const pad = (8 - hj.length % 8) % 8;
  if (pad) { const h2 = new Uint8Array(hj.length + pad).fill(32); h2.set(hj); hj = h2; }
  const out = new Uint8Array(8 + hj.length + off), dv = new DataView(out.buffer); dv.setBigUint64(0, BigInt(hj.length), true); out.set(hj, 8);
  let p = 8 + hj.length;
  for (const k of names) { const d = tensors[k].data; if (dtype === 'F32') out.set(new Uint8Array(d.buffer, d.byteOffset, d.byteLength), p); else { const h = new Uint16Array(d.length); for (let i = 0; i < d.length; i++) h[i] = f32ToF16(d[i]); out.set(new Uint8Array(h.buffer), p); } p += d.length * w; }
  return out;
}
