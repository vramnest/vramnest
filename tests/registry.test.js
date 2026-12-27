// Training cards and registry encoding, without a chain: same input, same bytes, every time.
import assert from 'assert'; import { createHash } from 'crypto';
import { card, canonical, sha256, encodePublish, decodePublished, explain, TOPIC, SCHEMA } from '../engine/registry.js';
const h = s => '0x' + createHash('sha256').update(s).digest('hex');
let n = 0; const ok = (name, f) => { f(); n++; console.log('PASS', name); };
ok('canonical sorts keys and drops nulls', () => assert.equal(canonical({ b: 1, a: { d: null, c: [2, { z: 1, y: undefined }] } }), '{"a":{"c":[2,{"z":1}]},"b":1}'));
const c = card({ engine: 'vramnest 0.1.0', file: { name: 'a.gguf', bytes: 10, format: 'gguf' }, base: { id: 'vramnest/nest' }, training: { loss_before: 5.4837358, loss_after: 3.12345678, steps: 6 } });
ok('card carries the schema and rounds losses', () => { const j = JSON.parse(c); assert.equal(j.schema, SCHEMA); assert.equal(j.training.loss_after, 3.1235); assert.equal(c, canonical(j)); });
assert.equal(await sha256(c), h(c)); console.log('PASS sha256 matches node crypto'); n++; assert.equal(await sha256(new Uint8Array([1, 2, 3])), h(Buffer.from([1, 2, 3])));
const file = h('file'), parent = h('parent'), data = encodePublish(file, parent, 'mine.gguf', c);
ok('publish calldata layout', () => { assert.equal(data.slice(0, 10), '0xb0cfbfc3'); assert.equal(data.slice(10, 74), file.slice(2)); assert.equal(data.slice(74, 138), parent.slice(2)); assert.equal((data.length - 2) % 64, 8); });
ok('encodePublish refuses bad input', () => { assert.throws(() => encodePublish('0x12', parent, 'x', c)); assert.throws(() => encodePublish(file, null, 'x'.repeat(81), c)); });
ok('explain names contract errors', () => { assert.match(explain({ data: '0x9ac89bcd' }), /already/i); assert.match(explain({ message: 'boom' }), /boom/); });
ok('event topic', () => assert.equal(TOPIC, '0x7b5ea5f1f834af48df7d291250ae65051c3c1d3a03c8f972a2ac31e47ccd92d6'));
import fs from 'fs';
ok('playground card version equals package.json', () => { const v = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url))).version; assert.ok(fs.readFileSync(new URL('../site/js/try-worker.js', import.meta.url), 'utf8').includes(`const VERSION = '${v}'`)); });
console.log(`${n}/${n} registry checks`);
