# Publishing

How a Vramnest release reaches npm and Hugging Face. Each step needs the maintainer's own account; nothing
here holds a token.

## npm

The package on npm is the release file itself, so its bytes and its SHA-256 are the ones on GitHub Releases
and in `release/SHA256SUMS.txt`.

1. Make an account on https://www.npmjs.com and turn on two-factor authentication (Account → Two-Factor
   Authentication, "Authorization and writes").
2. Sign in from a terminal: `npm login`
3. Check what would go out, then publish the frozen file (keep the `./`: without it npm reads the path as a GitHub repository):

       npm publish ./release/vramnest-0.2.0.tgz --access public --dry-run
       npm publish ./release/vramnest-0.2.0.tgz --access public

4. Check: `npm view vramnest version dist.shasum` and, in an empty folder, `npm install -g vramnest` then
   `vramnest --version`.

0.2.0 was published on 2026-12-28 (UTC); its shasum on npm, `494c36a1e1d10ccf074b90b6a5345697c53a6fac`, is the release file's.

## Hugging Face

Two model repositories, built from this repository with `node tools/hf.mjs`:

| Folder | Repository | What is in it |
| --- | --- | --- |
| `hf/nest/` | `vramnest/nest` | Nest as safetensors + tokenizer (Transformers), F16 and Q8_0 GGUF, model card |
| `hf/nest-examples/` | `vramnest/nest-examples` | the two example models from the registry: GGUF, training cards, LoRA adapters, training text |

1. Make an account or organization named `vramnest` on https://huggingface.co.
2. Make a write token (Settings → Access Tokens) and sign in: `hf auth login`
   (`pip install -U huggingface_hub` gives the `hf` command).
3. Upload:

       node tools/hf.mjs
       hf upload vramnest/nest hf/nest . --repo-type model
       hf upload vramnest/nest-examples hf/nest-examples . --repo-type model

   Or on the website: New → Model, then Files → Add file → Upload files, and drop the folder's contents.
4. Check: the SHA-256 shown for each file on the website equals the one in the model card's table.

The model cards (`README.md` in each folder) are written by `tools/hf.mjs`; change them there.

Both were uploaded on 2026-12-28 (UTC) and checked file by file against `hf/` (SHA-256 of every large file).
