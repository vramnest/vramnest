# Uploads a new version of the bot code and settings. Secrets (bot token, webhook secret) stay as they are.
# Run: powershell -File .\redeploy.ps1 ; it asks for a Cloudflare API token (hidden).
$ErrorActionPreference = 'Continue'
Set-Location $PSScriptRoot
$env:CLOUDFLARE_ACCOUNT_ID = '0c3f0119ebce1135d7c079d245c7f393'
if (-not $env:CLOUDFLARE_API_TOKEN) {
  $s = Read-Host 'Paste the Cloudflare API token (hidden), then press Enter' -AsSecureString
  $env:CLOUDFLARE_API_TOKEN = ([Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))).Trim()
}
npx wrangler deploy
if ($LASTEXITCODE -eq 0) { Write-Host "`nDone. The new bot version is live." -ForegroundColor Green }
else { Write-Host "`nDeploy failed. If the token is no longer valid, use Roll on the vramnest-bot token in the Cloudflare dashboard and run this again." -ForegroundColor Yellow }
