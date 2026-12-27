# Changelog

## 0.2.0 · 2026-12-27

Model registry on Robinhood Chain.

**Training cards**
- Every export (GGUF, PEFT, merged) writes `<file>.card.json` next to the file: base model and its SHA-256, the SHA-256 of the training text (never the text), settings, held-out losses
- `vramnest train` records the data fingerprint, token count and all settings in `vramnest.json`

**Command line**
- `vramnest fingerprint <file>`: SHA-256 of a model file and of its card
- `vramnest verify <file>`: looks the file up in the registry and compares cards

**Registry**
- VramnestRegistry on Robinhood Chain mainnet: `0x5feC1715Da6D8CE468DB7E7d8d14b688C3b14fA8`, source verified on Sourcify (exact match). No owner, no fees, holds no funds. Not audited.
- Nest is the first record
- https://vramnest.fun/registry/ checks files in the browser (nothing uploaded) and records them with your wallet
- The playground's "GGUF + record" downloads the GGUF with its card and records it

## 0.1.0 · 2026-12-27

First public release.

**Engine**
- Llama, Mistral, Qwen2 and Qwen3 layouts in plain JavaScript, with WebAssembly SIMD kernels and worker threads
- LoRA (PEFT-compatible) and full fine-tuning, AdamW with warmup and cosine schedule, held-out loss
- Byte-level BPE tokenizer and the model's own Jinja chat template, as Transformers renders it
- Exports: GGUF (F32, F16, Q8_0, Q4_0), PEFT adapters, merged Hugging Face models
- Nest, a 2.7M-weight model trained from scratch for Vramnest, built in

**Command line**
- `pull`, `train`, `generate`, `chat`, `eval`, `export`, `serve` (OpenAI-style API with a chat page), `plan`, `tokens`

**Website** (https://vramnest.fun)
- In-browser playground: train Nest or SmolLM2 in a tab and download GGUF, PEFT or merged files
- Memory planner, docs, a course on how training works, and the Proof page with every check below

**Checked**
- Loss and every gradient against PyTorch on five layouts (worst relative error 3.4e-6)
- Tokenizers (48/48 texts) and chat templates (32/32) against Hugging Face
- GGUF files byte-identical to llama.cpp's own converter (17/17)
- Our GGUF files run in Ollama 0.40.26 (7/7): F16 text identical to Transformers
- CI on Linux and Windows with Node 20, 22 and 24

**Not done yet**
- No GPU (WebGPU is on the roadmap); tested on Windows; no outside audit
