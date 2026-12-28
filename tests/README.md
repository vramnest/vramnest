# Checks

Every check compares Vramnest with the tool people already trust for that job. The JavaScript side runs
anywhere with Node 20+. The Python side made the records the JavaScript side reads, and runs the
cross-checks that need PyTorch or llama.cpp. Latest results: https://vramnest.fun/proof/

## Runs in CI (Node only)

From the repository root:

    npm run fetch-models   # tests/models/: tokenizer and config files, pinned revisions, SHA-256 checked
    npm test

| Test | Compares with | Record it reads |
| --- | --- | --- |
| `reference.test.js` | Transformers + PEFT on PyTorch: loss, every gradient (full and LoRA), greedy text, five model layouts | `ref/` |
| `tokenizer.test.js` | Hugging Face `tokenizers`: ids and decoded text, 12 hard texts on four real tokenizers | `tok_ref.json` |
| `chat.test.js` | Transformers `apply_chat_template`, 32 renders, plus the training masks | `chat_ref.json` |

Set `VRAMNEST_THREADS=4` to run `reference.test.js` on the threaded SIMD kernels.

## Local only (Python)

Make the environment once from the repository root (`requirements-dev.txt`), then run these from `tests/`.

| Script | What it does | Needs |
| --- | --- | --- |
| `reference.py` | Writes `ref/` (random small models, gradients, generations) | |
| `tokenizer_check.py` | Writes `tok_ref.json` | `models/` |
| `chat_check.py` | Writes `chat_ref.json` | `models/` |
| `export_make.mjs` then `export_check.py` | Loads every Vramnest export with PEFT, Transformers and gguf-py; checks Q8_0/Q4_0 byte for byte | `ref/` |
| `lcpp_layouts.py` | Runs llama.cpp's `convert_hf_to_gguf.py` on the five layouts and compares every key and tensor | `real/lcpp/` |
| `gguf_vs_llamacpp.py` | Same comparison on a real model, F16 and Q8_0 | `real/*.gguf` |
| `real_check.py` + `real.test.js` | SmolLM2-135M-Instruct end to end: same prompt tokens, same greedy text | `real/smol/` |
| `ollama_check.mjs` | Runs our F16, Q8_0 and Q4_0 files, the CLI-trained model and Nest in Ollama, greedy, against Transformers and the engine; writes `ollama_result.json` | Ollama running, `real/`, `cli/`, and `ollama/*.gguf` (see below) |
| `llamacpp_check.mjs` | Runs the same files and the two example models in `llama-completion` from an official llama.cpp release, greedy, against Transformers and the engine; writes `llamacpp_result.json` | `LLAMA_CPP_BIN` set to the release folder, `real/` and `ollama/*.gguf` |
| `lmstudio_check.mjs` | Imports the same files and the two example models into LM Studio, runs them greedily through its local server on the processor, against Transformers and the engine, then removes them; writes `lmstudio_result.json` | LM Studio installed and opened once, `lms server start`, `real/` and `ollama/*.gguf` |
| `cli_check.py` | Asks PEFT and Transformers' GGUF loader the question the CLI-trained adapter learned | `cli/run1/`, `cli/tuned-q8.gguf` |

`node tools/proof.mjs` (from the root) runs the JavaScript checks and gathers all results into
`site/data/proof.json` for the Proof page.

### Recreating the large local files

These are not in the repository because of their size or because they belong to others.

    # real/smol: SmolLM2-135M-Instruct
    node cli/vramnest.js pull HuggingFaceTB/SmolLM2-135M-Instruct
    #   then copy config.json, generation_config.json, model.safetensors, tokenizer.json and
    #   tokenizer_config.json from ~/.vramnest/models/HuggingFaceTB__SmolLM2-135M-Instruct into tests/real/smol

    # real/lcpp: llama.cpp's converter, source only (no binaries), the commit the results were made with
    git clone --filter=blob:none --sparse https://github.com/ggml-org/llama.cpp tests/real/lcpp
    git -C tests/real/lcpp checkout 525dba5653262812d0a607e9ef1d81a9c74a2fee
    git -C tests/real/lcpp sparse-checkout set conversion gguf-py

    # real/ref-*.gguf: llama.cpp's files
    python tests/real/lcpp/convert_hf_to_gguf.py tests/real/smol --outtype f16  --outfile tests/real/ref-f16.gguf
    python tests/real/lcpp/convert_hf_to_gguf.py tests/real/smol --outtype q8_0 --outfile tests/real/ref-q8_0.gguf

    # real/ours-*.gguf: Vramnest's files
    node cli/vramnest.js export tests/real/smol --gguf tests/real/ours-f16.gguf --weights f16
    node cli/vramnest.js export tests/real/smol --gguf tests/real/ours-q8.gguf  --weights q8

    # ollama/: Nest and a Q4_0 file for the Ollama check
    node cli/vramnest.js export nest --gguf tests/ollama/nest-f16.gguf --weights f16
    node cli/vramnest.js export tests/real/smol --gguf tests/ollama/smol-q4.gguf --weights q4

    # cli/: an adapter trained by the command line
    node cli/vramnest.js train tests/real/smol tests/cli/faq.jsonl --out tests/cli/run1 --steps 30
    node cli/vramnest.js export tests/real/smol --adapter tests/cli/run1 --gguf tests/cli/tuned-q8.gguf --weights q8

## Registry

    cd chain && npm ci && cd ..
    node tests/registry_check.mjs

Runs the contract tests, then reads Robinhood Chain mainnet: the deployed code is byte-identical to the local
build, Sourcify reports an exact match, and the Nest record and its card hash are there. It writes
`tests/registry_result.json`, which the Proof page shows.
