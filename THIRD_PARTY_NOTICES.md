# Third-party notices

Vramnest's own code is MIT licensed (see LICENSE). These parts come from others and keep their licences.

| Part | Where | Source | Licence |
| --- | --- | --- | --- |
| @huggingface/jinja 0.5.13 (bundled build) | `engine/lib/jinja.js` | https://github.com/huggingface/huggingface.js | MIT, `engine/lib/jinja.LICENSE` |
| three.js r169 | `site/lib/three.module.min.js` | https://github.com/mrdoob/three.js | MIT, notice in the file header |
| three.js addons: RoomEnvironment, RoundedBoxGeometry | `site/lib/jsm/` | https://github.com/mrdoob/three.js | MIT |
| Instrument Sans | `site/fonts/instr.woff2` | https://github.com/Instrument/instrument-sans | SIL Open Font License 1.1, `site/fonts/OFL.txt` |

## Data and models

- **Nest** (`site/models/nest/`) was trained from scratch for this project on the TinyStories validation
  files (https://huggingface.co/datasets/roneneldan/TinyStories, CDLA-Sharing-1.0). No other model's
  weights were used.
- **Test files** in `tests/models/` (tokenizers and configs from Meta Llama 3.2, Qwen2.5, Qwen3 and
  SmolLM2) are not stored in this repository. `tools/fetch-models.mjs` downloads them from Hugging Face at
  pinned revisions; they stay under their authors' licences.
- The model list on the site (`site/data/models.json`) holds public configuration numbers only.
