$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

$Branch = "mohammedia"
$ZipUrl = "https://github.com/shadowofleaf96/GoFleet-Enhancer/archive/refs/heads/$Branch.zip"

Write-Host "=== GoFleet Enhancer Auto-Updater ===" -ForegroundColor Cyan

if (Test-Path (Join-Path $Root ".git")) {
  Write-Host "Mise a jour via Git ($Branch)..." -ForegroundColor Yellow
  git fetch origin $Branch
  if ($LASTEXITCODE -ne 0) { throw "git fetch failed" }
  git pull --ff-only origin $Branch
  if ($LASTEXITCODE -ne 0) { throw "git pull failed" }
  Write-Host "Mise a jour terminee (env.json preserve)!" -ForegroundColor Green
  Write-Host "Ouvrez chrome://extensions et cliquez sur Recharger (ou cliquez sur Recharger dans le popup GoFleet)." -ForegroundColor Cyan
  exit 0
}

Write-Host "Telechargement de la derniere version depuis GitHub ($Branch)..." -ForegroundColor Yellow
$TmpDir = Join-Path $env:TEMP ("gofleet_update_" + [Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $TmpDir | Out-Null

try {
  $ZipPath = Join-Path $TmpDir "gofleet.zip"
  Invoke-WebRequest -Uri $ZipUrl -OutFile $ZipPath -UseBasicParsing

  $ExtractDir = Join-Path $TmpDir "extracted"
  Expand-Archive -Path $ZipPath -DestinationPath $ExtractDir -Force

  $InnerDir = Get-ChildItem -Path $ExtractDir -Directory | Select-Object -First 1
  if (-not $InnerDir) { throw "Archive vide" }

  # Preserve local secrets / env files
  $EnvBackup = Join-Path $TmpDir "env.json.bak"
  $HasEnv = Test-Path (Join-Path $Root "env.json")
  if ($HasEnv) {
    Copy-Item (Join-Path $Root "env.json") $EnvBackup -Force
  }

  Get-ChildItem -Path $InnerDir.FullName -Force | ForEach-Object {
    if ($_.Name -in @("env.json", ".env", ".git")) { return }
    $Dest = Join-Path $Root $_.Name
    Copy-Item -Path $_.FullName -Destination $Dest -Recurse -Force
  }

  if ($HasEnv -and (Test-Path $EnvBackup)) {
    Copy-Item $EnvBackup (Join-Path $Root "env.json") -Force
  }

  Write-Host "Mise a jour terminee avec succes (env.json preserve)!" -ForegroundColor Green
  Write-Host "Cliquez maintenant sur Recharger dans le popup GoFleet ou sur chrome://extensions." -ForegroundColor Cyan
} finally {
  if (Test-Path $TmpDir) {
    Remove-Item -Path $TmpDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
