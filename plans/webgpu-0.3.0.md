# Vramnest 0.3.0: fast mode on the graphics card (WebGPU)

Status: in progress. Written 2026-12-29; steps 1–2 done the same day.

## Goal

An optional **fast mode** that runs training and writing on the graphics card through WebGPU, in the
playground and in the command line. The processor mode stays as it is: the default, the reference, and
the one the Proof page checks bit for bit against PyTorch and llama.cpp.

## What does not change

- The processor engine (`engine/model.js`, `heap.js`, the WebAssembly kernels) keeps its code and its
  synchronous API. Nothing that works today is rewritten.
- The package keeps zero runtime dependencies.
- Files out are the same formats (safetensors, PEFT adapter, GGUF), whichever mode trained them.

## Why a second model path, not a faster `mm`

Today the model calls `mm`, `mmBack` and `mmGrad` synchronously and does attention, norms and the loss
in JavaScript. A graphics card only pays off when the weights and activations stay on the card for a
whole step; copying in and out around each product would be slower than the processor. And WebGPU is
asynchronous. So fast mode is its own model, `GpuModel`, with the same methods as `Model`, returning
promises, and every operation of a step as a compute shader.

## Design

New files under `engine/gpu/`:

| File | What it holds |
| --- | --- |
| `device.js` | Finds an adapter, reads its limits, reports `{ vendor, architecture, f16, maxBuffer }`; works with `navigator.gpu` (browser, Deno) and with the `webgpu` package in Node if the person installed it |
| `kernels.wgsl.js` | The shaders: tiled `x·Wᵀ`, `dy·W`, `dyᵀ·x`; RMSNorm, RoPE, causal attention (GQA), SwiGLU and residual add, forward and backward; embedding gather and scatter-add; logits with cross-entropy in row chunks; gradient norm; AdamW |
| `model.js` | `GpuModel`: weights uploaded once, `await lossAndGrad(ids, tw)`, `await step(ids, cache)` with the KV cache on the card, LoRA and full fine-tuning, `await download()` to bring weights back for export |
| `train.js` | The AdamW step and clipping on the card, so a training step reads back only the loss and the norm |

Wiring:

- `backend: 'cpu' | 'gpu'` in the engine API. Default `'cpu'`.
- `Trainer.step` and `generate` accept a model whose methods return promises (`await` works on plain
  values too, so the processor path is unchanged).
- Playground: a **Fast mode (graphics card)** switch, shown only when an adapter is found, with the card's
  name. If the card runs out of memory or the driver resets, it says so and goes back to the processor.
- Command line: `--gpu`. In Node it needs `npm install -g webgpu` (Dawn, about 140 MB, kept optional so the
  package stays small); without it `--gpu` explains how to get it.
- Numbers in float32 first. float16 storage (half the memory) only after float32 passes everything.
- Large dispatches are split so a slow integrated card does not hit the driver's time limit.

## Honesty rules for fast mode

- A graphics card adds numbers in a different order, so results match the processor closely, not bit for
  bit. The site and docs say that plainly. "Same result every time" stays a claim of processor mode only.
- Training cards gain `backend` (`cpu` or `webgpu`) and the adapter name, so a record says how it was made.
- Speeds are published only as measured, with the exact card and processor, never as "up to".
- If fast mode is not faster on a given card, the playground says so instead of hiding it.

## Checks (all must pass before release)

1. Every shader against the processor kernel on random inputs: relative error under 1e-4 (float32).
2. Whole-model loss and every gradient against `Model` on SmolLM2-135M, Qwen2.5-0.5B and Nest.
3. 20 training steps: the loss curve within 1e-3 of the processor run.
4. Greedy writing: the same tokens as the processor for the reference prompts (allowed to differ only
   where two logits tie within 1e-5; such cases are listed, not hidden).
5. A model trained in fast mode, exported to GGUF, runs in llama.cpp and gives the expected answer.
6. CI: the shader checks run in headless Chrome on SwiftShader (a software card) on Linux, since GitHub's
   machines have no graphics card. Real-card speed and the full checks run here, on the AMD Radeon
   (Vega, integrated) in this laptop, and are recorded on the Proof page.
7. The Proof page gains "Fast mode on a graphics card": the checks above plus measured tokens per second,
   training and writing, against the processor on the same machine.

## Order of work

Changed on 2026-12-29 after step 1: training comes before writing, since that is where the card wins.

| Step | Delivers | Status |
| --- | --- | --- |
| 1 | `device.js` and the three matrix products, benchmarked against the WebAssembly kernels | **Done.** Right to 7e-7. 1.6–2.8× faster on 256-row products; not faster for one row (writing) |
| 2 | Training on the card: forward, backward, loss, AdamW, LoRA and full fine-tuning (`engine/gpu/ops.js`, `engine/gpu/model.js`) | **Done.** See "Results so far" |
| 3 | Playground switch for training, `--gpu` for `vramnest train`, error handling and fallback | **Done**, both checked on the card |
| 4 | Faster kernels where the profile says (output layer with few rows, attention), float16 storage | |
| 5 | Writing on the card, only if it beats the processor on a measured card | |
| 6 | CI shader checks, Proof group, docs page `/docs/gpu/`, roadmap and limits updated | |
| 7 | Release 0.3.0 (below) | |

## Results so far (AMD Radeon Vega, integrated; Ryzen 5 5600H, 8 threads)

Checks: `tests/gpu/train.html` (results in `tests/gpu/train_result.json`, `floor_result.json`).

- **Loss and every gradient** against `engine/model.js`: 11 of 11 pass. Llama, Qwen2 (biases), Qwen3
  (q/k norms) and Mistral layouts, full and LoRA, worst gradient error 2.1e-6; Nest with its real
  weights 5.5e-6; SmolLM2-135M (30 layers, real weights) 2.2e-4.
- **That last number is the processor's own spread.** On the same SmolLM2 run, plain JavaScript kernels
  (which add in float64) and the WebAssembly kernels differ by 2.2e-4, while the card differs from the
  JavaScript kernels by only 1.7e-5. So the limit is 1e-4 for small models and 1e-3 for deep ones.
- **20 optimizer steps** on Nest, same windows in the same order: the loss curves agree within 1.8e-5
  (full) and 1.7e-5 (LoRA) at every step; held-out loss equal to 5 decimals.
- **Speed of one optimizer step:** Nest full 3.5× (1,707 against 490 tokens/s), Nest LoRA 2.7×,
  SmolLM2-135M LoRA 2.2× (49 against 22 tokens/s). Matrix products reach about 100 GFLOP/s, a small part
  of what the card can do, so there is room left.

## Step 3 notes

- Playground: a **Run on: Graphics card / Processor** choice, shown only when a real card is found (a software
  adapter is not offered). Nest, 40 steps: 10 s on the card, 51 s on the processor, same held-out loss to two
  decimals and the same text after training.
- Fallback: the card trains on copies, so the processor's weights stay untouched until the end. Any failure
  (lost device, out of memory, a loss that is not a number) becomes `GpuFailed`, and training starts again on
  the processor. Checked by destroying the device after two steps (`tests/gpu/train.html?only=fail`).
- Command line, `webgpu` 0.6.2 (Dawn) installed apart from the project: Nest, 40 steps, full: 13 s on the card
  against 67 s on the processor, best held-out loss 4.52183 against 4.52183; LoRA: 15 s against 47 s, 4.87025
  against 4.87025. Without the package, `--gpu` says so and trains on the processor. Dawn refuses views of the
  shared WebAssembly memory that Chrome accepts, so uploads copy those in 16 MB pieces.
- Training cards made in fast mode carry `backend: "webgpu"` and the card's name; processor cards are unchanged.

## Release 0.3.0

- Published from GitHub Actions instead of this laptop: `npm publish --provenance` and build provenance
  attestations on the release files (Sigstore). This signs the release (OpenSSF Scorecard
  Signed-Releases, Packaging) and puts the project email, not a personal one, in the npm metadata.
- CHANGELOG, Proof, Hugging Face card and README updated; old releases stay frozen.

## Risks

- **Small models gain little.** For Nest (a few million weights) the processor may win: the overhead of
  starting shaders is larger than the work. Fast mode is aimed at 135M–1.5B models.
- **Integrated cards share system memory.** This laptop has 7.4 GB in all; Qwen2.5-0.5B with full
  fine-tuning in float32 needs about 8 GB with optimizer state, so on such cards fast mode is LoRA only.
- **Browser support.** WebGPU is in Chrome and Edge, in Safari 26, and in Firefox on Windows; elsewhere the
  switch does not appear.
- **Drivers differ.** Results can differ slightly between cards and driver versions; the checks are run
  per card, and the card's name is part of every published number.
