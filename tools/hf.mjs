// Builds the two Hugging Face model repositories from files in this repository, ready to upload:
//   hf/nest/           Nest: safetensors + tokenizer (Transformers), F16 and Q8_0 GGUF, model card
//   hf/nest-examples/  the two example models from the registry: GGUF, training cards, LoRA adapters, model card
// Usage: node tools/hf.mjs        Then upload as docs/publishing.md says. hf/ is not committed.
import fs from 'fs'; import path from 'path'; import crypto from 'crypto'; import { execFileSync } from 'child_process'; import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const P = (...a) => path.join(root, ...a), out = P('hf');
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const cp = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); };
const pkg = JSON.parse(fs.readFileSync(P('package.json'))), log = JSON.parse(fs.readFileSync(P('train', 'base-log.json')));
const reg = JSON.parse(fs.readFileSync(P('chain', 'deployments', '4663.json'))), ADDR = reg.registry || reg.address;
const cli = (...a) => execFileSync(process.execPath, [P('cli', 'vramnest.js'), ...a, '--threads', '4'], { cwd: root, stdio: 'pipe' });
fs.rmSync(out, { recursive: true, force: true });

// ---- Nest
const N = path.join(out, 'nest');
for (const f of ['config.json', 'generation_config.json', 'model.safetensors', 'tokenizer.json']) cp(P('site', 'models', 'nest', f), path.join(N, f));
cli('export', 'nest', '--gguf', path.join(N, 'nest-f16.gguf'), '--weights', 'f16');
cli('export', 'nest', '--gguf', path.join(N, 'nest-q8_0.gguf'), '--weights', 'q8');
for (const f of fs.readdirSync(N)) if (f.endsWith('.card.json') || f === 'Modelfile') fs.rmSync(path.join(N, f)); // a card describes training runs; the base has none
const last = log.at ? log.at(-1) : (log.steps || log.log || []).at?.(-1);
const files = fs.readdirSync(N).filter(f => !f.endsWith('.md')).sort();
fs.writeFileSync(path.join(N, 'README.md'), `---
license: mit
language: en
library_name: transformers
pipeline_tag: text-generation
tags: [llama, gguf, tiny, vramnest]
datasets: [roneneldan/TinyStories]
---

# Nest

A 2.7M-weight Llama-layout model trained from scratch for [Vramnest](https://vramnest.fun), the open-source
trainer that fine-tunes language models on your own computer. Nest is what the Vramnest command line and the
[in-browser playground](https://vramnest.fun/try/) train when no other model is chosen, so everything works
before anyone downloads a large model.

It writes short children's stories in simple English. It knows no facts and is not an assistant: it is small
on purpose, so that a fine-tune on a laptop takes about a minute.

| | |
| --- | --- |
| Layout | Llama: 5 layers, width 192, 6 heads (2 key/value), feed-forward 480, tied embeddings |
| Weights | 2,662,464 |
| Tokenizer | byte-level BPE, 4,096 tokens, trained on the same text |
| Context | 512 tokens |
| Data | TinyStories validation files (CDLA-Sharing-1.0) |
| Training | 5,170 steps of 16 × 192 tokens (15.9M tokens), AdamW, on a laptop processor, 120 minutes |
| Held-out loss | 2.19 at the end (perplexity 8.96) |

The training script and its log are in the repository: [train/](https://github.com/vramnest/vramnest/tree/main/train).

## Use it

Transformers:

\`\`\`python
from transformers import AutoModelForCausalLM, AutoTokenizer
tok = AutoTokenizer.from_pretrained("vramnest/nest")
model = AutoModelForCausalLM.from_pretrained("vramnest/nest")
ids = tok("Once upon a time, there was a little dog named", return_tensors="pt").input_ids
print(tok.decode(model.generate(ids, max_new_tokens=40, do_sample=False)[0]))
\`\`\`

llama.cpp or Ollama, with one of the GGUF files:

    llama-completion -m nest-q8_0.gguf -p "Once upon a time" -n 60
    ollama run hf.co/vramnest/nest:Q8_0

Vramnest (Nest is built in, no download):

    npm install -g https://vramnest.fun/download/vramnest-${pkg.version}.tgz
    vramnest train nest my-notes.txt --out run1
    vramnest generate nest --adapter run1 --prompt "Once upon a time"

## Checked

Greedy text from Nest is identical in the Vramnest engine, in Ollama and in llama.cpp's own
\`llama-completion\`; the GGUF files are byte-identical to the ones llama.cpp's converter writes from these
safetensors. The results are on the [Proof page](https://vramnest.fun/proof/).

Nest is the first record in the Vramnest [model registry](https://vramnest.fun/registry/) on Robinhood Chain
(contract \`${ADDR}\`).

## Files

| File | SHA-256 |
| --- | --- |
${files.map(f => `| \`${f}\` | \`${sha(path.join(N, f))}\` |`).join('\n')}

## Limits

Trained on 15.9M tokens of children's stories. It repeats itself, makes up names and has no knowledge of the
world. Use it to learn how fine-tuning works, not for anything that needs to be right.
`);

// ---- The two example models
const E = path.join(out, 'nest-examples'), rows = [];
const tx = { recipes: '0xedf4a967852d292bddd84e6f6947679ae0ea309f4138c91806283228300e8039', lighthouse: '0x7798fed6ff01a475065dd1c71a9ce8a0564e521c1f29ab0883a156e1f201edd0' };
for (const s of ['recipes', 'lighthouse']) {
  for (const f of [`nest-${s}-q8.gguf`, `nest-${s}-q8.gguf.card.json`]) cp(P('examples', f), path.join(E, f));
  for (const f of ['adapter_config.json', 'adapter_model.safetensors', 'vramnest.json']) cp(P('examples', `run-${s}`, f), path.join(E, `adapter-${s}`, f));
  cp(P('site', 'data', 'samples', `${s}.txt`), path.join(E, 'data', `${s}.txt`));
  rows.push(`| \`nest-${s}-q8.gguf\` | \`data/${s}.txt\` | \`0x${sha(path.join(E, `nest-${s}-q8.gguf`))}\` | [record](https://robinhoodchain.blockscout.com/tx/${tx[s]}) |`);
}
fs.writeFileSync(path.join(E, 'README.md'), `---
license: mit
language: en
base_model: vramnest/nest
library_name: gguf
pipeline_tag: text-generation
tags: [gguf, lora, vramnest, reproducible]
---

# Nest examples

Two small fine-tunes of [Nest](https://huggingface.co/vramnest/nest), made with the
[Vramnest](https://vramnest.fun) command line. They exist to show two things:

1. **The same inputs give the same file.** Train them again with the commands below and you get these GGUF
   files byte for byte, on any machine and with any number of threads. CI checks this on Linux and Windows.
2. **What a registry record means.** Each file is recorded in the Vramnest
   [model registry](https://vramnest.fun/registry/) on Robinhood Chain with its training card: which base,
   the SHA-256 of the training text, the settings and the held-out losses.

| File | Learned from | SHA-256 | On chain |
| --- | --- | --- | --- |
${rows.join('\n')}

Each \`.gguf\` has its training card next to it (\`.card.json\`), the LoRA adapter it was merged from in
\`adapter-*/\` (PEFT format) and the training text in \`data/\`.

## Make them again

    npm install -g https://vramnest.fun/download/vramnest-${pkg.version}.tgz
    vramnest train nest data/recipes.txt --out run-recipes --steps 120 --seq 64 --batch 4 --rank 16 --seed 1
    vramnest export nest --adapter run-recipes --gguf nest-recipes-q8.gguf --weights q8
    vramnest fingerprint nest-recipes-q8.gguf
    vramnest verify nest-recipes-q8.gguf

## Run them

    llama-completion -m nest-lighthouse-q8.gguf -p "Monday. Wind from the" -n 40

Ollama: download a file, write a \`Modelfile\` with the line \`FROM ./nest-lighthouse-q8.gguf\`, then

    ollama create lighthouse -f Modelfile && ollama run lighthouse

## Limits

Nest has 2.7M weights and each example saw about 740 tokens of text. They pick up the style of a page and
repeat themselves; they are a demonstration, not useful writers.
`);

const size = d => fs.readdirSync(d, { recursive: true }).map(f => path.join(d, f)).filter(f => fs.statSync(f).isFile()).reduce((a, f) => a + fs.statSync(f).size, 0);
for (const d of ['nest', 'nest-examples']) console.log(`hf/${d}: ${fs.readdirSync(path.join(out, d), { recursive: true }).length} entries, ${(size(path.join(out, d)) / 1e6).toFixed(1)} MB`);
