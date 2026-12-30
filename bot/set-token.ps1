# Replaces the bot token and reconnects the webhook. Run: powershell -File .\set-token.ps1
# Both values are typed hidden and never written to disk.
$ErrorActionPreference = 'Continue'
Set-Location $PSScriptRoot
$env:CLOUDFLARE_ACCOUNT_ID = '0c3f0119ebce1135d7c079d245c7f393'
$url = 'https://vramnest-bot.fitriulandia.workers.dev'
function Read-Hidden($label) {
  $s = Read-Host $label -AsSecureString
  ([Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))).Trim()
}

while ($true) {
  $bot = Read-Hidden 'Paste the Telegram bot token from @BotFather (hidden), then Enter'
  if ($bot -notmatch '^\d{6,12}:[A-Za-z0-9_-]{30,}$') { Write-Host "That does not look like a bot token ($($bot.Length) characters; it should look like 123456789:AA... and be about 46 long). Try again." -ForegroundColor Yellow; continue }
  try { $me = Invoke-RestMethod "https://api.telegram.org/bot$bot/getMe"; Write-Host "Telegram accepts it: @$($me.result.username)" -ForegroundColor Green; break }
  catch { Write-Host 'Telegram rejects this token (old or revoked?). Copy the newest token from BotFather and try again.' -ForegroundColor Yellow }
}

if (-not $env:CLOUDFLARE_API_TOKEN) { $env:CLOUDFLARE_API_TOKEN = Read-Hidden 'Paste the Cloudflare API token (hidden), then Enter' }
$bot | npx wrangler secret put BOT_TOKEN
if ($LASTEXITCODE -ne 0) { Write-Host 'Saving failed: the Cloudflare token was not accepted. If you no longer have it, use Roll on the vramnest-bot token in the dashboard and run this again.' -ForegroundColor Yellow; exit 1 }

Start-Sleep -Seconds 8
$r = Invoke-RestMethod "$url/setup"
$r | ConvertTo-Json | Write-Host
if ($r.webhook -eq 'set') { Write-Host "`nDone. The bot is live. Send /links in the group to try it." -ForegroundColor Green }
else { Write-Host "`nThe webhook was not set: $($r.webhook)" -ForegroundColor Yellow }
