# One-command local start for SNAPROOM on Windows (PowerShell).
# Needs: Node.js 20+ and Docker Desktop (running). Run from the project folder:
#   powershell -ExecutionPolicy Bypass -File .\start-local.ps1
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Say($m) { Write-Host "`n> $m" -ForegroundColor Red }

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Host 'Node.js is not installed. Get the LTS version from https://nodejs.org'; exit 1 }
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Write-Host 'Docker Desktop is not installed. Get it from https://www.docker.com/products/docker-desktop'; exit 1 }
docker info *> $null
if ($LASTEXITCODE -ne 0) { Write-Host "Docker Desktop is not running. Open it, wait until it says 'running', then run this again."; exit 1 }

if (-not (Test-Path node_modules)) { Say 'Installing libraries (first time only, 1-2 min)'; npm install }

Say 'Starting the database (first time downloads a few GB - 5-10 min)'
# Right after Docker (re)starts the database can still be booting; give it a few tries.
for ($attempt = 1; $attempt -le 5; $attempt++) {
  npx supabase start
  if ($LASTEXITCODE -eq 0) { break }
  if ($attempt -eq 5) { Write-Host 'The database did not start. Try: npx supabase stop   then run this script again.'; exit 1 }
  Write-Host "Database still warming up - retrying in 15 s ($attempt/5)..."; Start-Sleep -Seconds 15
}

Say 'Writing connection settings'
$envLines = npx supabase status -o env 2>$null
$vals = @{}
foreach ($l in $envLines) { if ($l -match '^(API_URL|ANON_KEY)="?([^"]*)"?$') { $vals[$Matches[1]] = $Matches[2] } }
$utf8 = New-Object System.Text.UTF8Encoding($false)
[IO.File]::WriteAllText((Join-Path $PWD '.env.local'), "VITE_SUPABASE_URL=$($vals['API_URL'])`nVITE_SUPABASE_ANON_KEY=$($vals['ANON_KEY'])`n", $utf8)
[IO.File]::WriteAllText((Join-Path $PWD 'supabase\functions\.env'), "SNAPROOM_FUNCTIONS_URL=$($vals['API_URL'])/functions/v1`n", $utf8)

Say 'Starting server functions (QR sharing, account deletion)'
$fn = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'npx supabase functions serve > supabase-functions.log 2>&1' -PassThru -WindowStyle Hidden

Say 'Starting SNAPROOM -> open http://localhost:5173   (emails: http://127.0.0.1:54324)   Ctrl+C to stop'
try { npm run dev }
finally {
  Stop-Process -Id $fn.Id -Force -ErrorAction SilentlyContinue
  Write-Host "`nStopped. The database keeps running in Docker; stop it with: npx supabase stop"
}
