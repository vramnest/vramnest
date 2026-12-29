<p align="center">
  <a href="https://vramnest.fun"><img src="site/img/logo-192.png" width="96" height="96" alt="Vramnest logo"></a>
</p>

<h1 align="center">Vramnest</h1>

<p align="center">
  Train and run open language models on your own computer.<br>
  <a href="https://vramnest.fun"><b>vramnest.fun</b></a> ·
  <a href="https://vramnest.fun/try/">Playground</a> ·
  <a href="https://vramnest.fun/docs/">Docs</a> ·
  <a href="https://vramnest.fun/proof/">Proof</a> ·
  <a href="https://x.com/Vramnest">X</a>
</p>

<p align="center">
  <a href="https://github.com/vramnest/vramnest/actions/workflows/ci.yml"><img src="https://github.com/vramnest/vramnest/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="https://www.bestpractices.dev/projects/18990"><img src="https://www.bestpractices.dev/projects/18990/badge" alt="OpenSSF Best Practices"></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/vramnest/vramnest"><img src="https://api.scorecard.dev/projects/github.com/vramnest/vramnest/badge" alt="OpenSSF Scorecard"></a>
  <a href="https://www.npmjs.com/package/vramnest"><img src="https://img.shields.io/npm/v/vramnest?color=4f7dff" alt="npm"></a>
  <a href="https://github.com/vramnest/vramnest/releases/latest"><img src="https://img.shields.io/github/v/release/vramnest/vramnest?label=release&color=4f7dff" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/vramnest/vramnest?color=4f7dff" alt="MIT licence"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A520-4f7dff" alt="Node 20 or newer">
</p>

<p align="center">
  <a href="https://vramnest.fun"><img src=".github/assets/home.png" width="860" alt="The Vramnest home page: a 3D graphics card whose memory chips light up for the model you pick, next to the memory planner"></a>
</p>

- Fine-tune Llama, Mistral, Qwen2 and Qwen3 models with LoRA or in full, or train a small model from scratch
- Export GGUF (F32, F16, Q8_0, Q4_0) for llama.cpp, Ollama and LM Studio, PEFT adapters, or merged Hugging Face models
- Serve an OpenAI-style API with a chat page
- Every export comes with a training card; record a file's fingerprint in the [model registry](https://vramnest.fun/registry/) on Robinhood Chain so anyone can check where it came from
- Plain JavaScript with WebAssembly SIMD kernels. It runs in Node 20+ and in the browser, with no Python, CUDA or build step

It ships with **Nest**, a 2.7M-weight Llama-layout model trained from scratch for this project, so every
command works offline before you download anything.

<p align="center">
  <img src=".github/assets/train.gif" width="860" alt="The playground on vramnest.fun: Nest learns a page of recipes in the browser, the training and held-out loss fall, and the same prompt is answered before and after training">
  <br><sub>Training Nest on a page of recipes in the browser at <a href="https://vramnest.fun/try/">vramnest.fun/try</a> (sped up, 80 steps take about a minute and a half on a laptop processor).</sub>
</p>

## Model registry

`vramnest export` writes `<file>.card.json` next to every file: the base model and its SHA-256, the SHA-256 of
the training text (never the text), the settings and the losses. `VramnestRegistry` on Robinhood Chain mainnet
records a file's SHA-256 with its card:

- Contract: [`0x5feC1715Da6D8CE468DB7E7d8d14b688C3b14fA8`](https://robinhoodchain.blockscout.com/address/0x5feC1715Da6D8CE468DB7E7d8d14b688C3b14fA8), source verified on [Sourcify](https://repo.sourcify.dev/4663/0x5feC1715Da6D8CE468DB7E7d8d14b688C3b14fA8) (exact match)
- No owner, no fees, holds no funds. Not audited. Source and tests in [chain/](chain/)
- `vramnest fingerprint mine.gguf` and `vramnest verify mine.gguf`, or check a file in the browser at https://vramnest.fun/registry/

## Install

From [npm](https://www.npmjs.com/package/vramnest) (the package is the release file itself, byte for byte):

    npm install -g vramnest
    vramnest generate nest --prompt "Once upon a time"

Nest and the example models are also on Hugging Face: [vramnest/nest](https://huggingface.co/vramnest/nest) and
[vramnest/nest-examples](https://huggingface.co/vramnest/nest-examples) (`ollama run hf.co/vramnest/nest:Q8_0`).

Or from this repository:

    git clone https://github.com/vramnest/vramnest && cd vramnest
    npm install
    node cli/vramnest.js generate nest --prompt "Once upon a time"

## Use

    vramnest pull HuggingFaceTB/SmolLM2-135M-Instruct
    vramnest train HuggingFaceTB/SmolLM2-135M-Instruct faq.jsonl --out my-run --steps 60
    vramnest chat HuggingFaceTB/SmolLM2-135M-Instruct --adapter my-run
    vramnest export HuggingFaceTB/SmolLM2-135M-Instruct --adapter my-run --gguf mine.gguf --weights q8
    vramnest serve HuggingFaceTB/SmolLM2-135M-Instruct --adapter my-run
    vramnest plan Qwen/Qwen2.5-7B-Instruct --mode lora --bits 4 --card 8

`vramnest help` lists every option. Full docs: https://vramnest.fun/docs/

Training data can be `.txt`, `.md`, `.jsonl` (`{"text": ...}`, `{"prompt", "completion"}` or
`{"messages": [...]}` with the model's own chat template) or the `tweets.js` file from an X archive.

## Use it as a library

```js
import * as heap from 'vramnest/engine/heap.js';
import { load } from 'vramnest/cli/load.js';
await heap.init({ threads: 4 });
const m = await load('nest');
```

See https://vramnest.fun/docs/library/ for training, generation and export from your own code.

## Layout

| Folder | What is in it |
| --- | --- |
| `engine/` | The engine: model, backward pass, LoRA, AdamW, tokenizer, chat templates, GGUF and safetensors writers, WebAssembly kernels (`engine/wasm/kernels.ts`) |
| `cli/` | The `vramnest` command and the local API server |
| `site/` | The website and the in-browser playground. Pages are built from `pages/` by `tools/pages.mjs` |
| `tests/` | Checks against PyTorch, Hugging Face and llama.cpp. See [tests/README.md](tests/README.md) |
| `train/` | The script that trained Nest. See [train/README.md](train/README.md) |
| `tools/` | Site, proof, download and package builders; `site-zip.mjs` packs dist/ for upload; `icons.py` makes every logo file from `chipnest-1024.png` |

## Tests

    npm install
    npm run fetch-models   # tokenizer files from Hugging Face, pinned and checked by SHA-256
    npm test

`npm test` compares the engine with recorded PyTorch and Hugging Face results: 30 gradient and generation
checks, 48 tokenizer texts, 32 chat-template renders. The deeper checks (byte-for-byte GGUF against
llama.cpp's converter, PEFT and Transformers loading our exports, a real model end to end, our GGUF files
running in Ollama, the registry contract on mainnet) need Python, Ollama or the chain folder and are described in [tests/README.md](tests/README.md). Latest results: https://vramnest.fun/proof/

## What is not done yet

Said plainly, so nobody has to find out the hard way:

- No GPU: training and generation run on the processor. WebGPU is on the roadmap.
- GGUF files are checked byte for byte against llama.cpp's converter, run in Ollama (F16, Q8_0, Q4_0, a
  CLI-trained model and Nest), in llama.cpp's own `llama-completion` and in LM Studio (the same files plus the
  two example models), on Windows.
- Tested by hand on Windows. CI runs the JavaScript checks on Linux and Windows (Node 20, 22, 24); a weekly workflow tries
  macOS, where GitHub has not yet given the repository a runner; the Python and Ollama checks run locally.
- No outside audit.

Roadmap: https://vramnest.fun/roadmap/

## Licence

MIT, see [LICENSE](LICENSE). Bundled third-party code and fonts keep their own licences:
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
