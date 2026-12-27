// A kernel thread: waits on its control row, runs the requested rows, clears the row when done.
const isNode = typeof self === 'undefined';
const port = isNode ? (await import('node:worker_threads')).parentPort : self;
const on = f => isNode ? port.on('message', f) : port.addEventListener('message', e => f(e.data));
on(async ({ module, memory, ctl, slot }) => {
  try {
    const x = (await WebAssembly.instantiate(module, { env: { memory, abort() {} } })).exports, c = new Int32Array(memory.buffer, ctl, 16 * 64), o = slot * 16, fn = [null, x.mm, x.mmBack, x.mmGrad];
    port.postMessage('ready'); let seen = Atomics.load(c, o);
    for (;;) { Atomics.wait(c, o, seen); seen = Atomics.load(c, o); const f = c[o + 1], n = f === 1 ? 8 : f === 2 ? 7 : 8, a = []; for (let q = 0; q < n; q++) a.push(c[o + 2 + q]); fn[f](...a); Atomics.store(c, o + 1, 0); Atomics.notify(c, o + 1); }
  } catch (e) { port.postMessage({ error: e.message }); }
});
