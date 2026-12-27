# Training Nest

Nest is the small model that ships with Vramnest (`site/models/nest/`). It was trained from scratch with
`base.py` in PyTorch on a laptop processor, so the commands and the playground work before anyone downloads
a model.

| | |
| --- | --- |
| Layout | Llama: 5 layers, width 192, 6 heads (2 key/value), feed-forward 480, tied embeddings |
| Weights | 2,662,464 |
| Tokenizer | byte-level BPE, 4,096 tokens, trained on the same text |
| Data | TinyStories validation files, CDLA-Sharing-1.0 |
| Run | 5,170 steps of 16 x 192 tokens (15.9M tokens), AdamW, warmup then cosine, 120 minutes, 4 threads |
| Held-out loss | 7.03 after 20 steps, 2.19 at the end (perplexity 8.96) |

`base-log.json` is the log of that run.

## Run it again

1. Download the two text files from https://huggingface.co/datasets/roneneldan/TinyStories into
   `train/data/`: `TinyStories-valid.txt` and `TinyStoriesV2-GPT4-valid.txt`.
2. With the environment from `requirements-dev.txt`:

       python train/base.py 120     # minutes

It writes `train/data/ids.npy` (the tokenized text) on the first run, saves a checkpoint every 200 steps in
`train/base-ckpt.pt` so it can be stopped and resumed, and writes the model into `site/models/nest/` at
the end. The same seed gives the same data order; exact numbers vary a little with the machine.
