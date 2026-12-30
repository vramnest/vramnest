// Scheduled group posts. Times are UTC and must sit on a quarter hour (:00, :15, :30, :45): the cron runs every 15 minutes.
// "needs" lists settings that must be filled in (wrangler.jsonc vars) or the post is skipped, so a placeholder never goes out.
// preview: the link whose preview card is shown large under the post.
export const SCHEDULE = [
  { at: '2026-12-30T07:30', preview: 'https://vramnest.fun/', text: `<b>Mark the time.</b>

Vramnest launches today at 16:00 UTC.

Train your own AI on the computer you already own. Free, open source, nothing uploaded.

The contract address comes only from @Vramnest on X and vramnest.fun/token, at 16:00 UTC.` },
  { at: '2026-12-30T10:00', text: `<b>Question for you</b> 👇

You get one AI, trained only on something you own: your notes, your codebase, your recipes, your game's lore.

What do you pick? Reply here.` },
  { at: '2026-12-30T14:00', preview: 'https://vramnest.fun/try/', text: `<b>2 hours.</b>

At 16:00 UTC the token for Vramnest goes live. The software is already out, free and open source:
• train in the browser or the terminal
• export GGUF for llama.cpp, Ollama and LM Studio
• record a model's fingerprint on Robinhood Chain

Try it now: vramnest.fun/try` },
  { at: '2026-12-30T15:00', text: `<b>1 hour to go.</b> Three rules before you buy anything:

1. The contract address comes from @Vramnest on X and vramnest.fun/token, at 16:00 UTC
2. Admins never DM first
3. Nobody from Vramnest will ever ask for a seed phrase or private key` },
  { at: '2026-12-30T15:45', text: `<b>15 minutes.</b>

Your AI, your files, your card.` },
  { at: '2026-12-30T16:00', needs: ['CA'], text: `<b>[TICKER] is live.</b>

Vramnest lets anyone train their own AI on the computer they already own. Free, open source, nothing uploaded.

<b>CA:</b> <code>[CA]</code>

Verify it: vramnest.fun/token
Try the app: vramnest.fun/try` },
];

// From 31 Dec: one post a day at this time, taking turns through the texts.
export const DAILY = [
  { at: '13:00', texts: [
    `<b>Train something today.</b> Paste your own text into the playground, hit train, and talk to the result. Nothing leaves your computer.\nvramnest.fun/try`,
    `<b>Don't trust us. Check.</b> Every claim on the site has the test behind it.\nvramnest.fun/proof`,
    `<b>Fast mode:</b> on a laptop with integrated graphics, training ran 3.4× to 4.3× faster on the card than on the processor. Measured on one laptop so far.\nvramnest.fun/docs/gpu`,
    `<b>Your model, on record.</b> Write a model's fingerprint to the Vramnest registry on Robinhood Chain, so anyone can check where a file came from.\nvramnest.fun/registry`,
    `<b>From the terminal:</b>\n<code>npm install -g vramnest</code>\n<code>vramnest train nest notes.txt</code>\nThe docs: vramnest.fun/docs`,
  ] },
];
