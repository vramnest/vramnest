# Security

## Reporting a problem

Please report security problems privately through GitHub: https://github.com/vramnest/vramnest/security/advisories/new
(the repository's **Security** tab, then
**Report a vulnerability**). Do not open a public issue for them. You will get an answer within a few days.

Useful to include: the version (`vramnest --version`), what you ran, what happened, and what you expected.

## What Vramnest does and does not do

- It never sends your data, prompts or models anywhere. The only network calls are the ones you ask for:
  `vramnest pull` and the playground's model download, both from Hugging Face.
- `vramnest serve` listens on 127.0.0.1 by default. It refuses to listen on any other address unless you
  also give `--api-key`, and then every request must carry that key.
- Model files are read as safetensors and JSON only. Vramnest never loads pickle (`.bin`, `.pt`) files,
  so a downloaded model cannot run code on your computer through Vramnest.
- Chat templates run in a sandboxed Jinja interpreter written in JavaScript, not through `eval`.

## Not covered

There has been no outside audit yet. Treat models you download as untrusted input, as with any tool.
