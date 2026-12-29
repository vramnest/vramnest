# Security

## Reporting a problem

Please report security problems privately through GitHub: https://github.com/vramnest/vramnest/security/advisories/new
(the repository's **Security** tab, then
**Report a vulnerability**). Do not open a public issue for them. You will get an answer within a few days.

Useful to include: the version (`vramnest --version`), what you ran, what happened, and what you expected.

## What Vramnest does and does not do

- It never sends your data, prompts or models anywhere. The only network calls are the ones you ask for:
  `vramnest pull` and the playground's model download, both from Hugging Face, and `vramnest verify` and the
  registry page, which read the public Robinhood Chain RPC. Recording a file in the registry is a transaction
  your own wallet signs; it carries the file's SHA-256 and its training card, never the training text.
- `vramnest serve` listens on 127.0.0.1 by default. It refuses to listen on any other address unless you
  also give `--api-key`, and then every request must carry that key.
- Model files are read as safetensors and JSON only. Vramnest never loads pickle (`.bin`, `.pt`) files,
  so a downloaded model cannot run code on your computer through Vramnest.
- Chat templates run in a sandboxed Jinja interpreter written in JavaScript, not through `eval`.

## Not covered

There has been no audit by a person or a firm. Free automated checks run on every push (`.github/workflows/security.yml`)
and their results are on the Proof page (`tests/audit_check.mjs`): Slither and Mythril on the contract, CodeQL on the
JavaScript, npm audit, the OpenSSF Scorecard, and `tests/hostile_card_check.mjs`, which records a card full of markup
and script on a local chain and opens the site's pages. They find known kinds of mistakes, not every bug.

The site sends a Content Security Policy: scripts only from vramnest.fun (and Cloudflare's analytics beacon), no
inline event handlers, so text from the chain cannot run as code even if a page fails to escape it.

Treat models you download as untrusted input, as with any tool.

### Fixed

- 2026-12-28: the home page's list of latest registry records did not escape the steps and losses of a card, so a
  card recorded by anyone could have put markup and script on the page (stored XSS). Found by our own hostile-card
  check; fixed before any such record existed (mainnet then had three records, all ours). The registry page and
  the chip board already escaped this text.

## The registry contract

VramnestRegistry (`chain/contracts/VramnestRegistry.sol`, Robinhood Chain mainnet
`0x5feC1715Da6D8CE468DB7E7d8d14b688C3b14fA8`, source verified on Sourcify) is deliberately small:

- No owner, no admin, no upgrade path, no pause. Nobody, including us, can change or delete a record.
- It holds no funds: no payable function, no receive or fallback, so sending it ether fails.
- Anyone can record any file. A record proves that an address published a card for a file at a block; it does
  not prove the card is true. The registry page and `vramnest verify` show who recorded a file, so you can
  decide whom to trust.
- Names are limited to 80 bytes and cards to 8,192 bytes; the card is stored as its SHA-256 and emitted in full in
  the event log.
- It has not been audited by a person or a firm. The tests are in `chain/test/`, `tests/registry_check.mjs`
  compares the deployed code with a local build, and Slither (every detector) and Mythril find nothing.
