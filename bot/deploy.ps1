# Deploys the Vramnest bot with a Cloudflare API token, then connects it to Telegram.
# Run from this folder: powershell -File .\deploy.ps1
# You paste two things when asked, both stay hidden: the Cloudflare API token, then the bot token from @BotFather.
$ErrorActionPreference = 'Continue'
Set-Location $PSScriptRoot
$env:CLOUDFLARE_ACCOUNT_ID = '0c3f0119ebce1135d7c079d245c7f393'
if (-not $env:CLOUDFLARE_API_TOKEN) {
  $s = Read-Host 'Paste the Cloudflare API token (hidden), then press Enter' -AsSecureString
  $env:CLOUDFLARE_API_TOKEN = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
  Remove-Variable s
}
npx wrangler whoami
if ($LASTEXITCODE -ne 0) { throw 'The Cloudflare token was not accepted.' }

Write-Host "`n== Deploying the bot ==" -ForegroundColor Cyan
$log = npx wrangler deploy 2>&1
$log | Out-String | Write-Host
$url = [regex]::Match(($log | Out-String), 'https://vramnest-bot\.[a-z0-9-]+\.workers\.dev').Value
if (-not $url) { throw 'Deploy did not print a workers.dev address.' }

Write-Host "`n== Bot token ==" -ForegroundColor Cyan
Write-Host 'Wrangler now asks for a secret value: paste the NEW token from @BotFather (after /revoke) and press Enter.'
npx wrangler secret put BOT_TOKEN
if ($LASTEXITCODE -ne 0) { throw 'Saving the bot token failed.' }

Write-Host "`n== Webhook secret (random, nobody needs to see it) ==" -ForegroundColor Cyan
([guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')) | npx wrangler secret put WEBHOOK_SECRET
if ($LASTEXITCODE -ne 0) { throw 'Saving the webhook secret failed.' }

Write-Host "`n== Connecting to Telegram ==" -ForegroundColor Cyan
Start-Sleep -Seconds 8
$r = Invoke-RestMethod "$url/setup"
$r | ConvertTo-Json | Write-Host
if ($r.webhook -eq 'set') { Write-Host "`nDone. The bot is live at $url. Send /links in the group to try it." -ForegroundColor Green }
else { Write-Host "`nThe webhook was not set: $($r.webhook)" -ForegroundColor Yellow }
