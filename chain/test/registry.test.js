const { expect } = require("chai");
const { ethers } = require("hardhat");
const { createHash } = require("crypto");

const sha = (s) => "0x" + createHash("sha256").update(s).digest("hex");
const CARD = JSON.stringify({ schema: "vramnest.card/1", base: { id: "nest" }, training: { steps: 80 } });
const FILE = sha("pretend gguf bytes"), PARENT = sha("nest base weights"), Z = ethers.ZeroHash;

describe("VramnestRegistry", () => {
  let reg, a, b;
  beforeEach(async () => {
    [a, b] = await ethers.getSigners();
    reg = await (await ethers.getContractFactory("VramnestRegistry")).deploy();
  });

  it("records a file with the SHA-256 of its card and logs the card text", async () => {
    await expect(reg.publish(FILE, PARENT, "nest-tuned-q8_0.gguf", CARD))
      .to.emit(reg, "Published").withArgs(FILE, a.address, PARENT, 0, sha(CARD), "nest-tuned-q8_0.gguf", CARD);
    const r = await reg.record(FILE, a.address);
    expect(r.card).to.equal(sha(CARD));
    expect(r.parent).to.equal(PARENT);
    expect(r.index).to.equal(0n);
    expect(r.time).to.be.greaterThan(0n);
    expect(await reg.total()).to.equal(1n);
    expect(await reg.publisherCount(FILE)).to.equal(1n);
  });

  it("the card hash matches what the browser and the command line compute (SHA-256 of the UTF-8 text)", async () => {
    const text = JSON.stringify({ note: "naïve café ✓" });
    await reg.publish(FILE, Z, "x", text);
    expect((await reg.record(FILE, a.address)).card).to.equal(sha(Buffer.from(text, "utf8")));
  });

  it("one record per publisher and file; others can vouch for the same file", async () => {
    await reg.publish(FILE, Z, "x", CARD);
    await expect(reg.publish(FILE, Z, "x", CARD)).to.be.revertedWithCustomError(reg, "AlreadyPublished");
    await expect(reg.connect(b).publish(FILE, Z, "y", "{}")).to.emit(reg, "Published");
    expect(await reg.publisherCount(FILE)).to.equal(2n);
    expect(await reg.publishers(FILE, 0, 10)).to.deep.equal([a.address, b.address]);
    expect((await reg.record(FILE, a.address)).card).to.equal(sha(CARD)); // the first record is untouched
    expect((await reg.record(FILE, b.address)).index).to.equal(1n);
  });

  it("rejects a zero file, a file that is its own parent, and names or cards out of range", async () => {
    await expect(reg.publish(Z, Z, "x", CARD)).to.be.revertedWithCustomError(reg, "ZeroFile");
    await expect(reg.publish(FILE, FILE, "x", CARD)).to.be.revertedWithCustomError(reg, "SelfParent");
    await expect(reg.publish(FILE, Z, "", CARD)).to.be.revertedWithCustomError(reg, "BadName");
    await expect(reg.publish(FILE, Z, "n".repeat(81), CARD)).to.be.revertedWithCustomError(reg, "BadName");
    await reg.publish(sha("80"), Z, "n".repeat(80), CARD);
    await expect(reg.publish(FILE, Z, "x", "{")).to.be.revertedWithCustomError(reg, "BadCard");
    await expect(reg.publish(FILE, Z, "x", "c".repeat(8193))).to.be.revertedWithCustomError(reg, "BadCard");
    await reg.publish(sha("8192"), Z, "x", "c".repeat(8192));
    expect(await reg.total()).to.equal(2n);
  });

  it("lists records in order, with paging that never reads past the end", async () => {
    for (let i = 0; i < 5; i++) await reg.publish(sha("f" + i), Z, "f" + i, CARD);
    const all = await reg.list(0, 100);
    expect(all.map((k) => k.file)).to.deep.equal([0, 1, 2, 3, 4].map((i) => sha("f" + i)));
    expect((await reg.list(3, 1)).map((k) => k.file)).to.deep.equal([sha("f3")]);
    expect(await reg.list(5, 3)).to.deep.equal([]);
    expect(await reg.list(9, 3)).to.deep.equal([]);
    expect(await reg.publishers(sha("f1"), 1, 5)).to.deep.equal([]);
    const none = await reg.record(sha("nothing"), a.address);
    expect(none.time).to.equal(0n);
  });

  it("has no owner and cannot receive ether", async () => {
    await expect(a.sendTransaction({ to: await reg.getAddress(), value: 1n })).to.be.reverted;
    await expect(a.sendTransaction({ to: await reg.getAddress(), data: "0x12345678" })).to.be.reverted;
    expect(reg.interface.fragments.filter((f) => f.type === "function").map((f) => f.name).sort())
      .to.deep.equal(["MAX_CARD", "MAX_NAME", "list", "publish", "publisherCount", "publishers", "record", "total"]);
  });

  it("gas for a typical record", async () => {
    const card = JSON.stringify({ schema: "vramnest.card/1", engine: "vramnest 0.1.0", file: { name: "nest-tuned-q8_0.gguf", bytes: 2948000, format: "gguf", weights: "Q8_0" }, base: { id: "nest", sha256: PARENT }, data: { sha256: sha("text"), tokens: 12000 }, training: { mode: "full", steps: 80, lr: 0.0003, seq: 64, batch: 8, seed: 1, loss_before: 5.48, loss_after: 3.1 } });
    const r = await (await reg.publish(FILE, PARENT, "nest-tuned-q8_0.gguf", card)).wait();
    console.log(`      publish with a ${card.length}-byte card: ${r.gasUsed} gas`);
    expect(r.gasUsed).to.be.lessThan(250000n);
  });
});
