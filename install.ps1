param(
  [switch]$Update,
  [switch]$Uninstall,
  [string]$DeezerPath = ""
)

$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Host "Node.js не найден. Установите Node.js 22+:" -ForegroundColor Red
  Write-Host "  winget install OpenJS.NodeJS.LTS" -ForegroundColor Yellow
  exit 1
}

$major = [int]((& node -v) -replace '^v(\d+).*$', '$1')
if ($major -lt 22) {
  Write-Host "Требуется Node.js 22+, текущая версия: $(& node -v)" -ForegroundColor Red
  exit 1
}

$cmd = if ($Uninstall) { "uninstall" } elseif ($Update) { "update" } else { "install" }
$nodeArgs = @("mod/patcher.mjs", $cmd)
if ($DeezerPath) {
  $nodeArgs += @("--deezer", $DeezerPath)
}

Write-Host "==> CleanDeezer ($cmd)..." -ForegroundColor Cyan
& node @nodeArgs
if ($LASTEXITCODE -ne 0) {
  exit $LASTEXITCODE
}

if (-not $Uninstall) {
  Write-Host "`nГотово! Запустите Deezer. Настройки мода: клик по аватару -> Настройки мода (или Alt+M)." -ForegroundColor Green
}
