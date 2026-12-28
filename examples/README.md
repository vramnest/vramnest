# Example models

Two small models made from Nest with the command line, each with its training card. They are here to show
what a record in the [model registry](https://vramnest.fun/registry/) means, and that you can check one
yourself: the same base, text and settings give **the same file, byte for byte**, on any machine and with any
number of threads.

| File | Learned from | SHA-256 |
| --- | --- | --- |
| `nest-recipes-q8.gguf` | `site/data/samples/recipes.txt` | `0x86a3b581dcc9d32bb5255128dc502a4ccdd0769e8825fbf5fd97820f639db7da` |
| `nest-lighthouse-q8.gguf` | `site/data/samples/lighthouse.txt` | `0xcc85e55db47de9107815e591b5c6aac411dcbfe31478d5d8090376980d5b9812` |

Both are recorded in the registry with these cards:
[recipes](https://robinhoodchain.blockscout.com/tx/0xedf4a967852d292bddd84e6f6947679ae0ea309f4138c91806283228300e8039) (block 147,745,942) and
[lighthouse](https://robinhoodchain.blockscout.com/tx/0x7798fed6ff01a475065dd1c71a9ce8a0564e521c1f29ab0883a156e1f201edd0) (block 147,745,961).

Both files, their cards and adapters are also on Hugging Face: [vramnest/nest-examples](https://huggingface.co/vramnest/nest-examples).

## Make them again

    vramnest train nest site/data/samples/recipes.txt --out run-recipes --steps 120 --seq 64 --batch 4 --rank 16 --seed 1
    vramnest export nest --adapter run-recipes --gguf nest-recipes-q8.gguf --weights q8
    vramnest fingerprint nest-recipes-q8.gguf

(and the same with `lighthouse`). The fingerprint printed at the end is the one in the table, and the card
written next to the file is identical to the one here. Then `vramnest verify nest-recipes-q8.gguf` shows the
record on Robinhood Chain.

The `run-*` folders hold the LoRA adapters and `vramnest.json` from those runs. Run the GGUF files in Ollama
with a Modelfile that says `FROM ./nest-recipes-q8.gguf`. Nest is a 2.7M-weight model: it learns the style of
a page, not facts.
