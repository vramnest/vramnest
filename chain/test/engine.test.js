// The engine's registry code (engine/registry.js, used by the CLI and the site) against the real contract:
// its calldata is what ethers would encode, its log decoder reads what the contract emits, its client reads views.
const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const { createHash } = require("crypto");
const sha = (s) => "0x" + createHash("sha256").update(s).digest("hex");

describe("engine/registry.js against VramnestRegistry", () => {
  let R, reg, a, b, fetch;
  before(async () => {
    R = await import("../../engine/registry.js");
    // the client speaks JSON-RPC over fetch; here fetch goes to Hardhat's in-process chain
    fetch = async (_url, { body }) => { const q = JSON.parse(body); try { return { json: async () => ({ jsonrpc: "2.0", id: q.id, result: await network.provider.request({ method: q.method, params: q.params }) }) }; } catch (e) { return { json: async () => ({ jsonrpc: "2.0", id: q.id, error: { message: e.message } }) }; } };
  });
  beforeEach(async () => { [a, b] = await ethers.getSigners(); reg = await (await ethers.getContractFactory("VramnestRegistry")).deploy(); });

  it("canonical cards: sorted keys, no spaces, nulls dropped, same hash as Node's crypto", async () => {
    const c = R.card({ engine: "vramnest 0.1.0", file: { name: "m.gguf", bytes: 10, format: "gguf", weights: "Q8_0" }, base: { id: "nest", sha256: sha("b") }, training: { mode: "full", steps: 3, loss_before: 5.123456, loss_after: 3.1, seed: 1 }, data: null });
    expect(c).to.equal(`{"base":{"id":"nest","sha256":"${sha("b")}"},"engine":"vramnest 0.1.0","file":{"bytes":10,"format":"gguf","name":"m.gguf","weights":"Q8_0"},"schema":"vramnest.card/1","training":{"loss_after":3.1,"loss_before":5.1235,"mode":"full","seed":1,"steps":3}}`);
    expect(await R.sha256(c)).to.equal(sha(c));
    expect(await R.sha256(new Uint8Array([1, 2, 3]))).to.equal(sha(Buffer.from([1, 2, 3])));
  });

  it("encodePublish gives the same calldata as ethers, also with non-ASCII text", async () => {
    for (const [name, text] of [["nest-tuned-q8_0.gguf", '{"a":1}'], ["ñ✓".repeat(10), JSON.stringify({ t: "x".repeat(100), u: "café" })], ["x".repeat(32), "{}"]]) {
      const want = reg.interface.encodeFunctionData("publish", [sha("f"), sha("p"), name, text]);
      expect(R.encodePublish(sha("f"), sha("p"), name, text)).to.equal(want);
    }
    expect(R.encodePublish(sha("f"), null, "n", "{}")).to.equal(reg.interface.encodeFunctionData("publish", [sha("f"), ethers.ZeroHash, "n", "{}"]));
  });

  it("a transaction built from encodePublish records the file, and the client reads it back with its card", async () => {
    const text = R.card({ engine: "vramnest 0.1.0", file: { name: "m.gguf", bytes: 5, format: "gguf" }, base: { id: "nest" } });
    await (await a.sendTransaction({ to: await reg.getAddress(), data: R.encodePublish(sha("file"), sha("base"), "m.gguf", text) })).wait();
    await (await b.sendTransaction({ to: await reg.getAddress(), data: R.encodePublish(sha("file"), null, "same file, second voucher", "{}") })).wait();
    const c = R.client({ address: await reg.getAddress(), fromBlock: 0, fetch });
    expect(await c.total()).to.equal(2);
    expect(await c.publisherCount(sha("file"))).to.equal(2);
    const rec = await c.record(sha("file"), a.address);
    expect(rec.card).to.equal(sha(text)); expect(rec.parent).to.equal(sha("base")); expect(rec.index).to.equal(0); expect(rec.time).to.be.greaterThan(0);
    const found = await c.find(sha("file"));
    expect(found.map((r) => [r.publisher, r.name, r.index])).to.deep.equal([[a.address.toLowerCase(), "m.gguf", 0], [b.address.toLowerCase(), "same file, second voucher", 1]]);
    expect(found[0].cardText).to.equal(text);
    expect(await R.sha256(found[0].cardText)).to.equal(found[0].card);
    expect((await c.by(b.address)).length).to.equal(1);
    expect((await c.all()).length).to.equal(2);
    expect((await c.record(sha("nope"), a.address)).time).to.equal(0);
  });

  it("explains the contract's errors in words", async () => {
    await (await a.sendTransaction({ to: await reg.getAddress(), data: R.encodePublish(sha("f"), null, "n", "{}") })).wait();
    let err; try { await a.sendTransaction({ to: await reg.getAddress(), data: R.encodePublish(sha("f"), null, "n", "{}") }); } catch (e) { err = e; }
    expect(R.explain(err)).to.equal("This wallet already recorded this file.");
  });

  it("the TOPIC constant is the contract's Published event", async () => {
    expect(R.TOPIC).to.equal(reg.interface.getEvent("Published").topicHash);
  });
});
