# Contributing

Thanks for helping. Vramnest stays small on purpose: plain JavaScript, no runtime dependencies, no build
step for the engine. Please keep it that way.

## Set up

    npm install            # dev tools only: the Jinja library source and AssemblyScript
    npm run fetch-models   # tokenizer files used by the tests
    npm test

Node 20 or newer. Python is only needed for the deeper checks in `tests/` (see tests/README.md):

    python -m venv .venv
    .venv/Scripts/pip install -r requirements-dev.txt    # Windows
    .venv/bin/pip install -r requirements-dev.txt        # macOS, Linux

## Rules for changes

- **New functionality comes with tests.** A pull request that adds a feature or fixes a bug adds a test in
  `tests/` (or `chain/test/` for the contract) that fails without the change. `npm test` runs them, and CI
  runs them on Linux, Windows and macOS for every push and pull request.
- **Every number has to be checked.** A change to the model, tokenizer, chat templates or exports needs
  its test to still pass. If you change what a reference script produces, re-run it and commit the new
  record (`tests/ref/`, `tok_ref.json`, `chat_ref.json`).
- **The kernels** live in `engine/wasm/kernels.ts`. After editing, run `npm run kernels`: it rebuilds both
  `.wasm` builds and `engine/wasm/bytes.js`. Commit all three with the source. CI checks they match.
- **The site** is built from `pages/` by `npm run site`. Edit `pages/*.html`, not the generated
  `site/**/index.html`, and commit both. CI fails if they are out of step.
- **Say what is not done.** Docs and the site state limits plainly. Do not describe planned work as finished.
- Keep pull requests to one change each, with a short note on how you checked it.

## Reporting bugs

Open an issue with the version (`vramnest --version`), your system, the command and its full output.
Security problems go through SECURITY.md, not public issues.
