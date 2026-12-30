# Vramnest Telegram bot

A Cloudflare Worker that looks after [t.me/vramnest](https://t.me/vramnest):

- **Welcome:** greets new members with the official links and a safety note, then removes the "joined" line.
- **Commands:** `/links`, `/ca`, `/try`, `/proof`, `/rules`, `/safety`. `/ca` only ever answers with the address set in `wrangler.jsonc`.
- **Short questions** ("what's the ca?", "is this legit?", "website?") get a fixed answer, at most once every 2 minutes per topic. Nothing is generated, so the bot never makes anything up.
- **Spam:** deletes messages from non-admins that carry an outside link, a hidden link, a channel forward or a scam phrase ("seed phrase", "DM me", "claim airdrop"). Admins, including anonymous admins, may post anything.
- **Scheduled posts:** `src/schedule.js`, sent by a cron every 15 minutes (UTC). A post that needs the ticker or the address is skipped until both are set.
- It leaves any group that is not `GROUP`.

## Set up

1. In Telegram, open [@BotFather](https://t.me/BotFather):
   - send `/newbot`, then pick a name and a username ending in `bot`;
   - send `/setprivacy`, choose the bot, then **Disable**, so it can read group messages.
   Keep the token to yourself.
2. Put the bot's username (without @) in `BOT_USERNAME` in `wrangler.jsonc`.
3. Add the bot to the group and make it an admin with **Delete messages** and **Ban users**.
4. From this folder:

   ```
   npx wrangler login
   npx wrangler deploy
   npx wrangler secret put BOT_TOKEN
   ```

   Paste the token when asked. Then give it a webhook secret nobody needs to see (PowerShell):

   ```
   ([guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')) | npx wrangler secret put WEBHOOK_SECRET
   ```

5. Open `https://vramnest-bot.<your-subdomain>.workers.dev/setup`. It should say `"webhook": "set"`.
6. Send `/links` in the group.

## At launch

The ticker, contract address and buy link come from one row in Supabase (table `public.launch`, set up with `launch.sql`; `launch-autofill.sql` adds a trigger). Fill only `ca` and save: the trigger fills `ticker` from the token contract (`symbol()`) and `buy` with the token's Pons page. The bot and vramnest.fun read the row within a minute, so no redeploy is needed. Fill it **before 16:00 UTC** for the scheduled launch post to go out. Values in `wrangler.jsonc` (`TICKER`, `CA`, `BUY`) are only a fallback.

Redeploy code changes with `powershell -File .\redeploy.ps1` (asks for a Cloudflare API token, hidden). `set-token.ps1` replaces the bot token.

## Test

`node test.mjs` runs the bot against fake updates and a fake Telegram API (no network, no token).
